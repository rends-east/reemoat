import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import type pg from "pg";
import {
  parseMachineMessage,
  TEAM_CLOSE_MALFORMED,
  TEAM_CLOSE_REMOVED,
  TEAM_CLOSE_SUPERSEDED,
  TEAM_MAX_MESSAGE_BYTES,
  type TeamKeptCopy,
  type TeamMachineMessage,
  type TeamModelChoice,
  type TeamSelfUpdate,
  type TeamServerMessage,
} from "@reemoat/protocol";
import { createWebSocketStream, WebSocket, WebSocketServer } from "ws";
import { bearerToken } from "../../../src/http.js";
import { personActor } from "./actor.js";
import { dropMachine } from "./agentruns.js";
import { readAgent } from "./agents.js";
import { said, unsaid } from "./chatqueue.js";
import { dropAcceptances, settleApprovals } from "./consent.js";
import { lockWorkspaces, type Feed, type Unit } from "./feed.js";
import { closeOff } from "./machineaccess.js";
import { serving } from "./hold.js";
import type { Identity, MachineIdentity } from "./identity.js";
import { commandDone, commandTaken, toldDeclared, toldLaunches } from "./launches.js";
import { askedPlaces, folderNotice } from "./places.js";
import { toldPlans } from "./plans.js";
import { clean, newId, notFound, Refusal } from "./refusal.js";
import type { Vault } from "./secrets.js";
import type { Git } from "./gitconnections.js";
import { takeBack } from "./retry.js";
import { appendEvents, claimRuns, finishRun, recoverRuns, settleRuns, startRun, waitRun, type Ack } from "./runs.js";

const HELLO_WAIT_MS = 10_000;
const DIAL_WAIT_MS = 10_000;
const RECHECK_MS = 60_000;
const KEPT_WAIT_MS = 30_000;
const MODELS_WAIT_MS = 20_000;
const MODELS_HELD_MS = 60_000;
const STREAM_MESSAGE_BYTES = 16 * 1024 * 1024;

interface Link {
  socket: WebSocket;
  machine: MachineIdentity;
  key: string;
  ready: boolean;
  peerSecret: string | null;
  version: string;
  update: TeamSelfUpdate | null;
  models: boolean;
}

interface Dial {
  machineId: string;
  take(stream: Duplex): void;
  fail(error: Refusal): void;
}

export interface HubOptions {
  pool: pg.Pool;
  feed: Feed;
  identity: Identity;
  lostAfterMs: number;
  vault: Vault;
  onWarning: (message: string) => void;
  version?: string;
}

const offline = (): Refusal => new Refusal(503, "machine_offline", "the machine is not connected");

export class Hub {
  onGone: (machineId: string) => void = () => {};
  private readonly links = new Map<string, Link>();
  private readonly goneAt = new Map<string, number>();
  private readonly dials = new Map<string, Dial>();
  private readonly queues = new Map<string, Promise<void>>();
  private readonly asked = new Map<string, { machineId: string; take(answer: Extract<TeamMachineMessage, { type: "kept" }>): void; fail(error: Refusal): void }>();
  private readonly modelAsks = new Map<string, { machineId: string; take(models: TeamModelChoice[] | null): void; fail(error: Refusal): void }>();
  private readonly modelsHeld = new Map<string, { machineId: string; at: number; models: Promise<TeamModelChoice[]> }>();
  private readonly startedAt = Date.now();
  private readonly linkServer = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: TEAM_MAX_MESSAGE_BYTES });
  private readonly streamServer = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: STREAM_MESSAGE_BYTES });
  private sweeper: NodeJS.Timeout | null = null;
  private sweeping = false;
  private closed = false;

  git: Git | null = null;

  private constructor(private readonly options: HubOptions) {}

  static start(options: HubOptions): Hub {
    const hub = new Hub(options);
    serving(options.feed, options.lostAfterMs);
    hub.sweeper = setInterval(() => void hub.sweep(), Math.min(1_000, Math.ceil(options.lostAfterMs / 4)));
    return hub;
  }

  release(machineId: string): { version: string; update: TeamSelfUpdate | null } | null {
    const link = this.links.get(machineId);
    return link?.ready === true ? { version: link.version, update: link.update } : null;
  }

  online(machineId: string): boolean {
    return this.links.get(machineId)?.ready === true;
  }

  peer(machineId: string): { ownerId: string; secret: string | null } | null {
    const link = this.links.get(machineId);
    return link?.ready === true ? { ownerId: link.machine.ownerId, secret: link.peerSecret } : null;
  }

  private readonly tell = {
    notify: (machineId: string): void => this.notify(machineId),
    cancel: (machineId: string, runId: string): void => this.cancel(machineId, runId),
    say: (machineId: string, message: Extract<TeamServerMessage, { type: "say" }>): void => this.say(machineId, message),
    agentChanged: (agentId: string): void => this.agentChanged(agentId),
  };

  agentChanged(agentId: string): void {
    this.sayAgent(agentId).catch((error: unknown) => this.options.onWarning(`agent ${agentId}: ${String(error)}`));
  }

  private async sayAgent(agentId: string): Promise<void> {
    const { pool, feed, vault } = this.options;
    if (this.closed) return;
    const found = (await pool.query("SELECT workspace_id, owner_id FROM agents WHERE id = $1 AND NOT builder", [agentId])).rows[0];
    if (found === undefined) return;
    const context = { store: null, feed, pool, vault, online: (machineId: string) => this.online(machineId), tell: this.tell };
    const agent = (await readAgent(context, found.workspace_id, personActor(found.owner_id), agentId).catch((error: unknown) => {
      if (error instanceof Refusal) return null;
      throw error;
    })) as Record<string, unknown> | null;
    if (agent === null || !("cwd" in agent)) return;
    const { args: _args, may: _may, ...data } = agent;
    await feed.write(async (unit) => {
      await lockWorkspaces(unit.db, [found.workspace_id]);
      await unit.emit(found.workspace_id, "agent.created", data);
    });
  }

  notify(machineId: string): void {
    this.send(machineId, { type: "work" });
  }

  say(machineId: string, message: Extract<TeamServerMessage, { type: "say" }>): void {
    this.send(machineId, message);
  }

  cancel(machineId: string, runId: string): void {
    this.send(machineId, { type: "cancel", run: runId });
  }

  private send(machineId: string, message: TeamServerMessage): void {
    const link = this.links.get(machineId);
    if (link?.ready === true && link.socket.readyState === WebSocket.OPEN) link.socket.send(JSON.stringify(message));
  }

  async kept(machineId: string, remove?: string): Promise<TeamKeptCopy[]> {
    if (!this.online(machineId)) throw offline();
    const id = newId("c");
    const answer = await new Promise<Extract<TeamMachineMessage, { type: "kept" }>>((resolve, reject) => {
      const timer = setTimeout(() => ask.fail(new Refusal(504, "machine_silent", "the machine did not answer")), KEPT_WAIT_MS);
      const settle = (): void => {
        clearTimeout(timer);
        this.asked.delete(id);
      };
      const ask = {
        machineId,
        take: (found: Extract<TeamMachineMessage, { type: "kept" }>) => {
          settle();
          resolve(found);
        },
        fail: (error: Refusal) => {
          settle();
          reject(error);
        },
      };
      this.asked.set(id, ask);
      this.send(machineId, { type: "kept_ask", id, ...(remove === undefined ? {} : { remove }) });
    });
    if (answer.refused === "not_found") throw notFound();
    if (answer.refused === "in_use") throw new Refusal(409, "folder_in_use", "a run or an open session holds that folder");
    if (answer.refused === "failed") throw new Refusal(502, "machine_failed", "the machine could not do that");
    return answer.copies;
  }

  models(machineId: string, harness: string): Promise<TeamModelChoice[]> {
    const link = this.links.get(machineId);
    if (link?.ready !== true) return Promise.reject(offline());
    if (!link.models) return Promise.reject(new Refusal(409, "machine_outdated", "update the machine's daemon to list its models"));
    const key = JSON.stringify([machineId, harness]);
    const held = this.modelsHeld.get(key);
    if (held !== undefined && Date.now() - held.at < MODELS_HELD_MS) return held.models;
    const models = this.askModels(machineId, harness);
    this.modelsHeld.set(key, { machineId, at: Date.now(), models });
    models.catch(() => {
      if (this.modelsHeld.get(key)?.models === models) this.modelsHeld.delete(key);
    });
    return models;
  }

  private askModels(machineId: string, harness: string): Promise<TeamModelChoice[]> {
    const id = newId("c");
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => ask.fail(new Refusal(504, "machine_silent", "the machine did not answer")), MODELS_WAIT_MS);
      const settle = (): void => {
        clearTimeout(timer);
        this.modelAsks.delete(id);
      };
      const ask = {
        machineId,
        take: (models: TeamModelChoice[] | null) => {
          settle();
          if (models === null) reject(new Refusal(502, "machine_failed", "the machine could not list its models"));
          else resolve(models.map((one) => ({ id: clean(one.id), name: clean(one.name) })));
        },
        fail: (error: Refusal) => {
          settle();
          reject(error);
        },
      };
      this.modelAsks.set(id, ask);
      this.send(machineId, { type: "models_ask", id, harness });
    });
  }

  stream(machineId: string): Promise<Duplex> {
    if (!this.online(machineId)) return Promise.reject(offline());
    const id = newId("c");
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => dial.fail(new Refusal(504, "machine_silent", "the machine did not answer")), DIAL_WAIT_MS);
      const settle = (): void => {
        clearTimeout(timer);
        this.dials.delete(id);
      };
      const dial: Dial = {
        machineId,
        take: (stream) => {
          settle();
          resolve(stream);
        },
        fail: (error) => {
          settle();
          reject(error);
        },
      };
      this.dials.set(id, dial);
      this.send(machineId, { type: "stream", id });
    });
  }

  async acceptLink(request: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    const key = bearerToken(request.headers.authorization) ?? "";
    const machine = await this.options.identity.machine(key);
    if (this.closed) return void socket.destroy();
    this.linkServer.handleUpgrade(request, socket, head, (ws) => this.attach(ws, machine, key));
  }

  async acceptStream(request: IncomingMessage, socket: Duplex, head: Buffer, id: string): Promise<void> {
    const machine = await this.options.identity.machine(bearerToken(request.headers.authorization));
    const dial = this.dials.get(id);
    if (dial === undefined || dial.machineId !== machine.id) throw new Refusal(404, "not_found", "no such stream");
    this.streamServer.handleUpgrade(request, socket, head, (ws) => {
      const stream = createWebSocketStream(ws);
      stream.on("error", () => {});
      dial.take(stream);
    });
  }

  private attach(socket: WebSocket, machine: MachineIdentity, key: string): void {
    const link: Link = { socket, machine, key, ready: false, peerSecret: null, version: "", update: null, models: false };
    let greeted = false;
    let answered = true;
    let checked = Date.now();
    const hello = setTimeout(() => socket.close(TEAM_CLOSE_MALFORMED, "no hello"), HELLO_WAIT_MS);
    const ping = setInterval(
      () => {
        if (!answered) return socket.terminate();
        answered = false;
        socket.ping();
        if (Date.now() - checked < RECHECK_MS) return;
        checked = Date.now();
        this.options.identity.machine(key).then(
          (now) => (link.machine = now),
          (error: unknown) => {
            if (error instanceof Refusal && error.status !== 503) socket.terminate();
          },
        );
      },
      Math.min(15_000, Math.max(1_000, Math.ceil(this.options.lostAfterMs / 3))),
    );
    socket.on("pong", () => (answered = true));
    socket.on("error", (error) => this.options.onWarning(`link ${machine.id}: ${error.message}`));
    socket.on("close", () => {
      clearTimeout(hello);
      clearInterval(ping);
      this.detach(link);
    });
    socket.on("message", (data: Buffer, binary: boolean) => {
      if (socket.readyState !== WebSocket.OPEN) return;
      const parsed = binary ? ({ ok: false, reason: "malformed" } as const) : parseMachineMessage(data.toString("utf8"));
      const message = parsed.ok ? parsed.message : null;
      const misplaced = greeted ? (!parsed.ok && parsed.reason === "malformed") || message?.type === "hello" : message?.type !== "hello";
      if (misplaced) return socket.close(TEAM_CLOSE_MALFORMED, "malformed message");
      if (message === null) return;
      greeted = true;
      clearTimeout(hello);
      if (message.type === "kept") {
        const ask = this.asked.get(message.id);
        if (ask?.machineId === machine.id && this.links.get(machine.id) === link) ask.take(message);
        return;
      }
      if (message.type === "models") {
        const ask = this.modelAsks.get(message.id);
        if (ask?.machineId === machine.id && this.links.get(machine.id) === link) ask.take(message.models);
        return;
      }
      this.queue(machine.id, async () => {
        if (message.type === "hello") return this.welcome(link, message);
        if (this.links.get(machine.id) !== link) return;
        await this.handle(link, message);
      }).catch((error: unknown) => {
        this.options.onWarning(`link ${machine.id}: ${String(error)}`);
        socket.close(1011, "failed");
      });
    });
  }

  remove(machineId: string, userId: string): Promise<void> {
    return this.queue(machineId, async () => {
      const { pool, feed } = this.options;
      const held = await pool.query("SELECT 1 FROM machines WHERE id = $1 AND owner_id = $2 AND removed_at IS NULL", [machineId, userId]);
      if (held.rowCount === 0) throw notFound();
      const link = this.links.get(machineId);
      if (link !== undefined) {
        this.detach(link);
        link.socket.terminate();
      }
      await dropMachine(feed, machineId, userId, this.tell);
    });
  }

  private queue(machineId: string, work: () => Promise<void>): Promise<void> {
    const next = (this.queues.get(machineId) ?? Promise.resolve()).then(() => (this.closed ? undefined : work()));
    const settled = next.catch(() => {});
    this.queues.set(machineId, settled);
    void settled.then(() => {
      if (this.queues.get(machineId) === settled) this.queues.delete(machineId);
    });
    return next;
  }

  private async welcome(link: Link, hello: Extract<TeamMachineMessage, { type: "hello" }>): Promise<void> {
    const { pool, feed } = this.options;
    const { machine, socket } = link;
    if (socket.readyState !== WebSocket.OPEN) return;
    const keyHash = createHash("sha256").update(link.key).digest("base64");
    const gone = (await pool.query("SELECT key_hash FROM machines WHERE id = $1 AND removed_at IS NOT NULL", [machine.id])).rows[0];
    if (gone?.key_hash === "") await pool.query("UPDATE machines SET key_hash = $2 WHERE id = $1", [machine.id, keyHash]);
    if (gone?.key_hash === "" || gone?.key_hash === keyHash) return socket.close(TEAM_CLOSE_REMOVED, "this machine was removed");
    const harnesses = hello.harnesses.map((one) => ({ id: clean(one.id), name: clean(one.name) }));
    const enrolled = (db: pg.Pool | pg.PoolClient): Promise<unknown> => db.query(
      "INSERT INTO machines (id, name, owner_id, harnesses, seen_at, chats, docs, settings, automations, extensions, processes, launches, places) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) " +
        "ON CONFLICT (id) DO UPDATE SET name = $2, owner_id = $3, harnesses = $4, seen_at = $5, chats = $6, docs = $7, settings = $8, automations = $9, extensions = $10, processes = $11, launches = $12, places = $13, removed_at = NULL, lost_at = NULL",
      [machine.id, clean(machine.name), machine.ownerId, JSON.stringify(harnesses), Date.now(), hello.chats === true, hello.docs === true, hello.settings === true, hello.automations === true, hello.extensions === true, hello.processes === true, hello.launches === true, hello.places === true],
    );
    const prior = (await pool.query("SELECT owner_id FROM machines WHERE id = $1", [machine.id])).rows[0]?.owner_id as string | undefined;
    if (prior === undefined || prior === machine.ownerId) await enrolled(pool);
    else await feed.write((unit) => this.handOver(unit, machine, prior, enrolled));
    await pool.query("UPDATE machines SET says = $2, builder = $3, key_hash = $4 WHERE id = $1", [machine.id, hello.says === true, hello.builder === true, keyHash]);
    await unsaid(feed, machine.id);
    if (socket.readyState !== WebSocket.OPEN) return;
    const older = this.links.get(machine.id);
    this.links.set(machine.id, link);
    older?.socket.close(TEAM_CLOSE_SUPERSEDED, "replaced by a newer link");
    this.goneAt.delete(machine.id);
    await pool.query("UPDATE machines SET disk = NULL WHERE id = $1", [machine.id]);
    await takeBack(feed, machine.id, hello.holding, this.tell);
    await settleRuns(feed, machine.id, hello.holding, this.tell);
    await recoverRuns(feed, machine.id, hello.recovered ?? [], this.tell);
    for (const [key, held] of this.modelsHeld) if (held.machineId === machine.id) this.modelsHeld.delete(key);
    link.models = hello.models === true;
    socket.send(JSON.stringify({ type: "welcome", protocol: 1, machine: machine.id, owner: machine.ownerId, ...(this.options.version === undefined ? {} : { version: this.options.version }) } satisfies TeamServerMessage));
    link.version = clean(hello.version);
    link.peerSecret = hello.peerSecret ?? null;
    link.ready = true;
    const held = hello.holding.map((one) => clean(one.run));
    const going = await pool.query("SELECT id FROM runs WHERE machine_id = $1 AND id = ANY($2) AND status IN ('claimed', 'waiting_folder', 'running') AND NOT cancelling", [machine.id, held]);
    const kept = new Set(going.rows.map((row) => row.id as string));
    for (const id of held) if (!kept.has(id)) this.cancel(machine.id, id);
    this.notify(machine.id);
  }

  private async handOver(unit: Unit, machine: MachineIdentity, prior: string, enrolled: (db: pg.PoolClient) => Promise<unknown>): Promise<void> {
    const there = await unit.db.query("SELECT workspace_id FROM agents WHERE machine_id = $1 UNION SELECT workspace_id FROM machine_shares WHERE machine_id = $1", [machine.id]);
    const workspaces = await lockWorkspaces(unit.db, there.rows.map((row) => row.workspace_id as string));
    await unit.db.query("DELETE FROM machine_plans WHERE machine_id = $1", [machine.id]);
    await unit.db.query("DELETE FROM project_places WHERE machine_id = $1", [machine.id]);
    await unit.db.query("DELETE FROM machine_shares WHERE machine_id = $1", [machine.id]);
    const handed = await unit.db.query("UPDATE agents SET owner_id = $3, env = NULL, env_revision = env_revision + 1, args = NULL WHERE machine_id = $1 AND owner_id = $2 RETURNING id, workspace_id", [machine.id, prior, machine.ownerId]);
    await unit.db.query("UPDATE agents SET env = NULL, env_revision = env_revision + 1, args = NULL WHERE machine_id = $1 AND owner_id <> $2", [machine.id, machine.ownerId]);
    await enrolled(unit.db);
    for (const agent of handed.rows) {
      await dropAcceptances(unit, [agent.id]);
      await settleApprovals(unit, agent.workspace_id, agent.id, { type: "person", id: machine.ownerId }, true);
    }
    for (const workspaceId of workspaces) {
      await closeOff(unit, workspaceId, this.tell);
      await unit.emit(workspaceId, "machine.changed", { machineId: machine.id }, { staff: true });
    }
  }

  command(machineId: string, message: Extract<TeamServerMessage, { type: "launch_command" }>): void {
    this.send(machineId, message);
  }

  private async handle(link: Link, message: Exclude<TeamMachineMessage, { type: "hello" | "kept" | "models" }>): Promise<void> {
    const { feed } = this.options;
    const machineId = link.machine.id;
    const answer = (reply: TeamServerMessage): void => {
      if (link.socket.readyState === WebSocket.OPEN) link.socket.send(JSON.stringify(reply));
    };
    if (message.type === "agents") {
      const harnesses = message.harnesses.map((one) => ({ id: clean(one.id), name: clean(one.name) }));
      await this.options.pool.query("UPDATE machines SET harnesses = $2 WHERE id = $1", [machineId, JSON.stringify(harnesses)]);
      return this.notify(machineId);
    }
    if (message.type === "self_update") {
      link.update = { state: message.state, reason: clean(message.reason), wanted: message.wanted === null ? null : clean(message.wanted) };
      return this.notify(machineId);
    }
    if (message.type === "disk") {
      await this.options.pool.query("UPDATE machines SET disk = $2 WHERE id = $1", [machineId, JSON.stringify({ free: message.free, total: message.total, held: message.held })]);
      return;
    }
    if (message.type === "places") {
      try {
        return answer({ type: "places", id: message.id, places: await askedPlaces(this.options.pool, machineId, message.ids) });
      } catch (error) {
        this.options.onWarning(`link ${machineId}: ${String(error)}`);
        return answer({ type: "places", id: message.id, error: "the server could not say" });
      }
    }
    if (message.type === "folder_notice") return answer({ type: "folder_notice", id: message.id, ...(await folderNotice(feed, { id: machineId, name: link.machine.name }, message)) });
    if (message.type === "plans") return toldPlans(feed, machineId, message.snapshots);
    if (message.type === "said") return said(feed, machineId, message.id, message.run, message.outcome, this.tell);
    if (message.type === "launches") return toldLaunches(feed, machineId, message.items);
    if (message.type === "declared") return toldDeclared(feed, machineId, message.runId, message.items);
    if (message.type === "launch_taken") return commandTaken(this.options.pool, machineId, message.id, feed.now());
    if (message.type === "launch_result") return commandDone(feed, machineId, message);
    if (message.type === "claim") return answer({ type: "claimed", id: message.id, runs: await claimRuns(feed, machineId, message.max, this.tell, this.options.vault, this.options.identity, this.git) });
    let ack: Ack;
    if (message.type === "run_waiting") ack = await waitRun(feed, machineId, message.run, message.attempt, message.folder, message.by);
    else if (message.type === "run_started") ack = await startRun(feed, machineId, message.run, message.attempt, message.session, this.tell, message.given ?? null);
    else if (message.type === "run_events") ack = await appendEvents(feed, machineId, message.run, message.attempt, message.events);
    else ack = await finishRun(feed, machineId, message.run, message.attempt, message, this.tell);
    answer({ type: "ack", id: message.id, ...ack });
  }

  private detach(link: Link): void {
    const machineId = link.machine.id;
    if (this.links.get(machineId) !== link) return;
    this.links.delete(machineId);
    this.goneAt.set(machineId, Date.now());
    this.options.pool
      .query("UPDATE machines SET lost_at = $2 WHERE id = $1", [machineId, Date.now()])
      .catch((error: unknown) => this.options.onWarning(`link ${machineId}: ${String(error)}`));
    for (const dial of this.dials.values()) if (dial.machineId === machineId) dial.fail(offline());
    for (const ask of this.asked.values()) if (ask.machineId === machineId) ask.fail(offline());
    for (const ask of this.modelAsks.values()) if (ask.machineId === machineId) ask.fail(offline());
    this.onGone(machineId);
  }

  private async sweep(): Promise<void> {
    if (this.sweeping || this.closed) return;
    this.sweeping = true;
    try {
      const { rows } = await this.options.pool.query("SELECT DISTINCT machine_id FROM runs WHERE status IN ('claimed', 'waiting_folder', 'running')");
      for (const row of rows) {
        const id = row.machine_id as string;
        const away = (): boolean => !this.online(id) && Date.now() - (this.goneAt.get(id) ?? this.startedAt) > this.options.lostAfterMs;
        if (away()) await this.queue(id, async () => (away() ? settleRuns(this.options.feed, id, null, this.tell) : undefined));
      }
    } catch (error) {
      this.options.onWarning(`sweep: ${String(error)}`);
    } finally {
      this.sweeping = false;
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.sweeper !== null) clearInterval(this.sweeper);
    for (const dial of this.dials.values()) dial.fail(offline());
    for (const ask of this.asked.values()) ask.fail(offline());
    for (const socket of [...this.linkServer.clients, ...this.streamServer.clients]) socket.terminate();
    await Promise.all(this.queues.values());
  }
}
