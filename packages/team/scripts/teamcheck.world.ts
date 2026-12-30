import { mintSession } from "../../control-plane/src/sessions.js";
import { createServer, type Server } from "node:http";
import { connect, createServer as createTcpServer, type AddressInfo, type Server as TcpServer, type Socket } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { serve } from "@hono/node-server";
import { WebSocket } from "ws";
import { createControlPlaneApp } from "../../control-plane/src/app.js";
import { activeSigningKeys, ensureSigningKey, issueTunnelKey, newApiKey, newId } from "../../control-plane/src/keys.js";
import { applyControlPlaneSchema } from "../../control-plane/src/store.js";
import { SignedTokenVerifier } from "../../../src/auth.js";
import { MemoryEventStore } from "../../../src/events.js";
import { SessionRegistry } from "../../../src/registry.js";
import { createApp } from "../../../src/server.js";
import { Folders } from "../../../src/team/folders.js";
import { Given } from "../../../src/team/given.js";
import { TeamLink } from "../../../src/team/link.js";
import { TeamRunner } from "../../../src/team/runner.js";
import { TeamDesk } from "../../../src/team/tools.js";
import { fakeRuntime } from "../../../scripts/fakecli.runtime.js";
import { tmp } from "../../../scripts/tmp.js";
import type { AppSettings } from "../src/gitapp.js";
import type { OutsideHooks } from "../src/outside.js";
import { startTeam } from "../src/index.js";
import type { MessengerHooks } from "../src/messengers/context.js";
import { testDatabase } from "./teamcheck.db.js";

export const LOST_AFTER_MS = 2_500;
/** Where the server under test keeps its files. */
export const FILES = tmp("team-files-");
const ISSUER = "teamcheck";

let failures = 0;
export const failed = (): number => failures;

export function check(name: string, got: unknown, want: unknown): void {
  if (JSON.stringify(got) === JSON.stringify(want)) {
    process.stdout.write(`  ok    ${name}\n`);
    return;
  }
  failures += 1;
  process.stdout.write(`  FAIL  ${name}\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}\n`);
}

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** The first truthy answer, or null once the time is up. */
export async function until<T>(ask: () => Promise<T | null | undefined | false> | T | null | undefined | false, ms = 10_000): Promise<T | null> {
  const deadline = Date.now() + ms;
  for (;;) {
    const got = await ask();
    if (got) return got;
    if (Date.now() > deadline) return null;
    await sleep(25);
  }
}

export const portOf = (server: { address(): unknown }): number => (server.address() as AddressInfo).port;

export interface Person {
  id: string;
  key: string;
}

export interface Machine {
  id: string;
  key: string;
  owner: Person;
}

export interface Answer {
  status: number;
  // The checks read answers by path; a typed shape here would restate the contract twice.
  body: any;
  headers: Headers;
}

/** Everything between the machine and the server goes through this, so a case can cut the wire. */
export class Wire {
  private readonly sockets = new Set<Socket>();
  private open = true;
  private constructor(
    private readonly server: TcpServer,
    readonly url: string,
  ) {}

  static async start(target: string): Promise<Wire> {
    const port = Number(new URL(target).port);
    const server = createTcpServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const wire = new Wire(server, `http://127.0.0.1:${portOf(server)}`);
    server.on("connection", (near) => {
      if (!wire.open) return void near.destroy();
      const far = connect(port, "127.0.0.1");
      for (const [one, other] of [[near, far], [far, near]] as const) {
        wire.sockets.add(one);
        one.pipe(other);
        // Either end going away is how a cut wire looks.
        one.on("error", () => {});
        one.on("close", () => {
          wire.sockets.delete(one);
          other.destroy();
        });
      }
    });
    return wire;
  }

  cut(): void {
    this.open = false;
    for (const socket of this.sockets) socket.destroy();
  }

  mend(): void {
    this.open = true;
  }

  close(): void {
    this.cut();
    this.server.close();
  }
}

export interface Daemon {
  link: TeamLink;
  registry: SessionRegistry;
  localPort: number;
  wire: Wire;
  /** Where what a run is given lies while it lasts. */
  given: string;
  close(): Promise<void>;
}

export interface World {
  url: string;
  identityUrl: string;
  databaseUrl: string;
  db: DatabaseSync;
  person(name: string): Person;
  /** The same person signed in on the page rather than by a key. */
  signedIn(who: Person): Person;
  machine(owner: Person, name: string): Machine;
  call(who: Person | null, method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<Answer>;
  daemon(machine: Machine, options?: { slots?: number; localPort?: number }): Promise<Daemon>;
  machineToken(who: Person, machine: Machine): Promise<string>;
  /** A workspace with one agent on the machine, for cases about what happens next. */
  desk(who: Person, machine: Machine, cwd?: string): Promise<{ w: string; agent: string }>;
  finished(who: Person, w: string, run: string, ms?: number): Promise<any>;
  restartTeam(): Promise<void>;
  warnings: string[];
  close(): Promise<void>;
}

const TEAM_KEY = "team-key-of-the-check";

export interface Clock {
  now: () => number;
  tickMs: number;
  githubApiUrl: string;
  outside: OutsideHooks;
  githubWebUrl: string;
  gitAllow: string;
  githubApp: AppSettings;
  messengers: Record<string, MessengerHooks>;
  publicUrl: string;
  workspaceCreation: "everyone" | "admins";
  workspacesPerPerson: number;
}

export async function world(clock: Partial<Clock> = {}, secretKey: string | null = null): Promise<World> {
  const database = await testDatabase();
  const db = new DatabaseSync(":memory:");
  applyControlPlaneSchema(db);
  ensureSigningKey(db);
  const cp = createControlPlaneApp({ db, issuer: ISSUER, tokenTtlSeconds: 300, teamKey: TEAM_KEY });
  const identity = await new Promise<ReturnType<typeof serve>>((resolve) => {
    const started = serve({ fetch: cp.fetch, hostname: "127.0.0.1", port: 0 }, () => resolve(started));
  });
  const identityUrl = `http://127.0.0.1:${portOf(identity)}`;
  const warnings: string[] = [];
  const boot = (port: number): ReturnType<typeof startTeam> =>
    startTeam({ databaseUrl: database.url, identityUrl, port, lostAfterMs: LOST_AFTER_MS, identityTtlMs: 200, identityKey: TEAM_KEY, filesDir: FILES, secretKey, ...clock, onWarning: (message) => { warnings.push(message); if (process.env["TEAMCHECK_WARN"] === "1") process.stdout.write(`  warn  ${message}\n`); } });
  let team = await boot(0);
  const port = Number(new URL(team.url).port);
  const closers: (() => Promise<void>)[] = [];

  const call: World["call"] = async (who, method, path, given, headers = {}) => {
    // Most cases name every task "t"; the one about names says `allowDuplicate` itself.
    const body = method === "POST" && /\/tasks$/.test(path) && typeof given === "object" && given !== null && !Array.isArray(given) ? { allowDuplicate: true, ...given } : given;
    const response = await fetch(`${team.url}/team/v1${path}`, {
      method,
      headers: { ...(who === null ? {} : { authorization: `Bearer ${who.key}` }), ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // Not JSON: the text is the answer.
    }
    return { status: response.status, body: parsed, headers: response.headers };
  };

  return {
    url: team.url,
    identityUrl,
    databaseUrl: database.url,
    warnings,
    db,
    person: (name) => {
      const id = newId("u");
      const minted = newApiKey();
      db.prepare("INSERT INTO users (id, name, is_admin, created_at) VALUES (?, ?, 0, ?)").run(id, name, Date.now());
      db.prepare("INSERT INTO api_keys (id, user_id, prefix, key_hash, created_at) VALUES (?, ?, ?, ?, ?)").run(newId("ak"), id, minted.prefix, minted.hash, Date.now());
      return { id, key: minted.key };
    },
    signedIn: (who) => ({ id: who.id, key: mintSession(db, who.id, { ip: null, userAgent: null }, null).token }),
    machine: (owner, name) => {
      const id = newId("m");
      const now = Date.now();
      db.prepare("INSERT INTO machines (id, name, created_at, enrolled_at) VALUES (?, ?, ?, ?)").run(id, `${name}-${id}`, now, now);
      db.prepare("INSERT INTO machine_owners (machine_id, user_id, label, created_at) VALUES (?, ?, ?, ?)").run(id, owner.id, name, now);
      db.prepare("INSERT INTO grants (user_id, machine_id, scopes, created_at) VALUES (?, ?, ?, ?)").run(owner.id, id, "session:read session:write machine:admin", now);
      return { id, key: issueTunnelKey(db, id), owner };
    },
    call,
    daemon: async (machine, options = {}) => {
      const registry = new SessionRegistry(new MemoryEventStore(), null, { worktreeRoot: tmp("team-wt-"), branchPrefix: "reemoat", defaultMode: "never" }, fakeRuntime(), null);
      let localPort = options.localPort;
      let local: ReturnType<typeof serve> | null = null;
      if (localPort === undefined) {
        const keys = activeSigningKeys(db).map((one) => ({ kid: one.kid, jwk: one.jwk }));
        const verifier = new SignedTokenVerifier({ identity: { machineId: machine.id, issuer: ISSUER, keys } });
        const { app, injectWebSocket } = createApp({ registry, verifier, instanceId: "i_team", startedAt: Date.now(), roots: ["/"], peers: null });
        local = await new Promise<ReturnType<typeof serve>>((resolve) => {
          const started = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 }, () => resolve(started));
        });
        injectWebSocket(local as Server);
        localPort = portOf(local);
      }
      const wire = await Wire.start(team.url);
      const given = tmp("team-given-");
      const link = TeamLink.start({
        url: wire.url,
        key: machine.key,
        version: "0.0.0-teamcheck",
        local: { host: "127.0.0.1", port: localPort },
        runner: new TeamRunner({ registry, tools: TeamDesk.open({ url: wire.url, files: tmp("team-run-files-") }), given: Given.open({ root: given }), folders: Folders.open({ root: tmp("team-copies-") }), ...(options.slots === undefined ? {} : { slots: options.slots }) }),
        reconnectMinMs: 50,
      });
      check("the machine links to the server", (await until(() => link.connected)) !== null, true);
      let closing: Promise<void> | null = null;
      const close = (): Promise<void> => (closing ??= shut());
      const shut = async (): Promise<void> => {
        await link.close();
        await Promise.all(registry.list().map((one) => registry.stop(one.id)));
        wire.close();
        (local as Server | null)?.closeAllConnections();
        local?.close();
      };
      closers.push(close);
      return { link, registry, localPort, wire, given, close };
    },
    machineToken: async (who, machine) => {
      const response = await fetch(`${identityUrl}/v1/tokens`, { method: "POST", headers: { authorization: `Bearer ${who.key}`, "content-type": "application/json" }, body: JSON.stringify({ machine: machine.id }) });
      return String(((await response.json()) as { token?: string }).token);
    },
    desk: async (who, machine, cwd = tmp("team-cwd-")) => {
      const w = (await call(who, "POST", "/workspaces", { name: "desk" })).body.id as string;
      const agent = await call(who, "POST", `/workspaces/${w}/agents`, { name: "helper", machineId: machine.id, harness: "claude", access: { mode: "public_to", targets: [{ type: "workspace" }] }, cwd });
      return { w, agent: agent.body.id as string };
    },
    finished: (who, w, run, ms) =>
      until(async () => {
        const answer = await call(who, "GET", `/workspaces/${w}/runs/${run}`);
        return ["succeeded", "failed", "cancelled"].includes(answer.body.status) ? answer.body : null;
      }, ms),
    restartTeam: async () => {
      await team.close();
      team = await boot(port);
    },
    close: async () => {
      for (const close of closers) await close();
      await team.close();
      (identity as Server).closeAllConnections();
      identity.close();
      await database.close();
    },
  };
}

/** A WebSocket whose messages can be awaited in order. */
export class Tape {
  readonly got: any[] = [];
  status: number | null = null;
  closed: number | null = null;
  private constructor(readonly socket: WebSocket) {}

  static async open(url: string, key?: string): Promise<Tape> {
    const socket = new WebSocket(url.replace(/^http/, "ws"), key === undefined ? {} : { headers: { authorization: `Bearer ${key}` } });
    const tape = new Tape(socket);
    socket.on("message", (data: Buffer) => tape.got.push(JSON.parse(data.toString())));
    socket.on("close", (code) => (tape.closed = code));
    await new Promise<void>((resolve) => {
      socket.on("open", () => {
        tape.status = 101;
        resolve();
      });
      socket.on("unexpected-response", (request, response) => {
        tape.status = response.statusCode ?? 0;
        request.destroy();
        resolve();
      });
      // An upgrade refused by a reset has no status.
      socket.on("error", () => resolve());
    });
    return tape;
  }

  send(message: unknown): void {
    this.socket.send(JSON.stringify(message));
  }

  wait(match: (message: any) => boolean, ms = 5_000): Promise<any> {
    return until(() => this.got.find(match), ms);
  }

  close(): void {
    this.socket.close();
  }
}

export { createServer };
