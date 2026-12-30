import { connect } from "node:net";

import {
  parseServerMessage,
  TEAM_CLAIM_MAX,
  TEAM_CLOSE_MALFORMED,
  TEAM_CLOSE_REMOVED,
  TEAM_CLOSE_SUPERSEDED,
  TEAM_KEPT_MAX,
  TEAM_LINK_PATH,
  TEAM_MAX_MESSAGE_BYTES,
  TEAM_PROTOCOL,
  TEAM_STREAM_PATH,
  type TeamDisk,
  type TeamMachineMessage,
  type TeamSelfUpdate,
  type TeamRecovered,
  type TeamServerMessage,
} from "@reemoat/protocol";
import { createWebSocketStream, WebSocket } from "ws";

import { describeError } from "../http.js";
import type { Disk } from "./disk.js";
import type { ServerPeers } from "../peers/server.js";
import type { Launches } from "./launches/launches.js";
import type { Plans } from "./plans.js";
import type { TeamRunner } from "./runner.js";

const RECONNECT_MIN_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;
const PING_EVERY_MS = 20_000;
const HANDSHAKE_MS = 10_000;
const CLAIM_EVERY_MS = 30_000;
/** Free space that moves by this much is said again. */
const DISK_STEP = 1024 ** 3;
/** Under the time a server waits for a greeting; what a dead daemon left is waited for this long. */
const RECOVERY_WAIT_MS = 5_000;

export interface TeamLinkOptions {
  url: string;
  key: string;
  version: string;
  local: { host: string; port: number };
  runner: TeamRunner;
  onEvent?: (kind: "connected" | "disconnected" | "warning", detail: string) => void;
  reconnectMinMs?: number;
  /** While true the machine is its owner's own computer's alone and does not link. */
  localOnly?: () => boolean;
  /** Absent, nothing is told of servers and no command for one is taken. */
  launches?: Launches;
  /** Absent, this machine takes nothing from its owner's other machines. */
  peers?: Pick<ServerPeers, "renew" | "up" | "down">;
  /** Absent, this machine says nothing of updating itself. */
  update?: {
    serverSays(version: string | undefined): void;
    view(): TeamSelfUpdate;
    onChange(listener: () => void): () => void;
  };
  /** Absent, nothing is told of the agent programs' plans. */
  plans?: Pick<Plans, "up" | "down" | "agentsChanged">;
  /** While true nothing is claimed. */
  held?: () => boolean;
  /** Absent, the disk is not looked at and nothing is said of it. */
  disk?: Disk;
  recoveryWaitMs?: number;
}

export class TeamLink {
  private socket: WebSocket | null = null;
  private welcomed = false;
  private closed = false;
  /** The server ended this daemon's linking for good. */
  private barred = false;
  private attempts = 0;
  private retry: NodeJS.Timeout | null = null;
  private claiming: { id: string; at: number } | null = null;
  private claims = 0;
  /** Word of work came while a claim was out: its answer may have been made before. */
  private more = false;
  private queued = false;
  /** What this connection was last told is installed, and whether that may have moved since it was read. */
  private told = "";
  private stale = false;
  private looks = 0;
  private updates = 0;
  private planned = 0;
  private disks = 0;
  /** What this connection was last told of the disk. */
  private toldDisk: (TeamDisk & { low: boolean }) | null = null;
  private readonly offDisk: () => void;
  /** The recovered work named in the greeting that is not yet welcomed. */
  private saying: TeamRecovered[] = [];
  private readonly offAgents: () => void;
  private readonly streams = new Set<() => void>();
  private readonly off: () => void;
  private readonly offLaunches: () => void;
  private readonly offUpdate: () => void;
  private readonly every: NodeJS.Timeout;

  private constructor(private readonly options: TeamLinkOptions) {
    this.off = options.runner.onChange(() => this.wake());
    this.offAgents = options.runner.onAgentsForgotten(() => {
      this.stale = true;
      this.retell();
    });
    this.offLaunches = options.launches?.onChange(() => this.wake()) ?? (() => {});
    this.offUpdate = options.update?.onChange(() => this.sayUpdate()) ?? (() => {});
    let full = options.disk?.held === true;
    this.offDisk =
      options.disk?.onChange(() => {
        this.sayDisk();
        // Only for room made again: a claim looks at the disk itself, so waking at every look never ends.
        const room = full && options.disk?.held !== true;
        full = options.disk?.held === true;
        if (room) this.wake();
      }) ?? (() => {});
    this.every = setInterval(() => {
      this.reconsider();
      this.flush();
      this.claim();
    }, CLAIM_EVERY_MS);
    this.every.unref();
  }

  static start(options: TeamLinkOptions): TeamLink {
    const link = new TeamLink(options);
    link.dial();
    return link;
  }

  /** Null, and nothing is started, where no team server is named. */
  static fromEnv(env: NodeJS.ProcessEnv, options: Omit<TeamLinkOptions, "url">): TeamLink | null {
    const url = (env["REEMOAT_TEAM_URL"] ?? "").trim();
    return url.length === 0 ? null : TeamLink.start({ ...options, url });
  }

  /** `localOnly` may have moved: closed, the link and its live streams end while the agents carry on; opened, it dials at once. */
  reconsider(): void {
    if (this.closed) return;
    if (this.keptLocal()) {
      if (this.retry !== null) clearTimeout(this.retry);
      this.retry = null;
      this.welcomed = false;
      for (const end of [...this.streams]) end();
      this.options.plans?.down();
      this.socket?.terminate();
    } else if (!this.barred && this.socket === null && this.retry === null) {
      this.attempts = 0;
      this.dial();
    }
  }

  /** Unreadable reads as closed: an open door is the worse mistake. */
  private keptLocal(): boolean {
    try {
      return this.options.localOnly?.() === true;
    } catch {
      // The store behind it could not be read.
      return true;
    }
  }

  get connected(): boolean {
    return this.welcomed && this.socket?.readyState === WebSocket.OPEN;
  }

  /** A claim sent and not yet answered may still bring a run. */
  get claimOut(): boolean {
    return this.claiming !== null && Date.now() - this.claiming.at < CLAIM_EVERY_MS;
  }

  /** Claiming was held back and no longer is. */
  lookAgain(): void {
    this.wake();
  }

  private sayUpdate(): void {
    const { socket } = this;
    const update = this.options.update?.view();
    if (socket === null || !this.connected || update === undefined) return;
    this.send(socket, { type: "self_update", id: `u${++this.updates}`, state: update.state, reason: update.reason, wanted: update.wanted });
  }

  private sayDisk(): void {
    const { socket } = this;
    const { disk } = this.options;
    const view = disk?.view();
    if (socket === null || !this.connected || disk === undefined || view === undefined || view === null) return;
    const told = this.toldDisk;
    if (told !== null && told.held === view.held && told.low === disk.isLow && Math.abs(told.free - view.free) < DISK_STEP) return;
    this.toldDisk = { ...view, low: disk.isLow };
    this.send(socket, { type: "disk", id: `d${++this.disks}`, ...view });
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.offDisk();
    this.offUpdate();
    this.options.plans?.down();
    this.off();
    this.offAgents();
    this.offLaunches();
    clearInterval(this.every);
    if (this.retry !== null) clearTimeout(this.retry);
    for (const end of [...this.streams]) end();
    const socket = this.socket;
    if (socket === null) return;
    await new Promise<void>((resolve) => {
      socket.once("close", () => resolve());
      socket.terminate();
    });
  }

  private tell(kind: "connected" | "disconnected" | "warning", detail: string): void {
    this.options.onEvent?.(kind, detail);
  }

  private open(path: string, maxPayload?: number): WebSocket {
    const target = `${this.options.url.replace(/\/+$/, "").replace(/^http/, "ws")}${path}`;
    return new WebSocket(target, {
      headers: { authorization: `Bearer ${this.options.key}` },
      ...(maxPayload === undefined ? {} : { maxPayload }),
      perMessageDeflate: false,
      handshakeTimeout: HANDSHAKE_MS,
    });
  }

  private dial(): void {
    this.retry = null;
    if (this.closed || this.barred || this.keptLocal()) return;
    let socket: WebSocket;
    try {
      socket = this.open(TEAM_LINK_PATH, TEAM_MAX_MESSAGE_BYTES);
    } catch (error) {
      this.tell("warning", `could not dial the team server: ${describeError(error)}`);
      this.again();
      return;
    }
    this.socket = socket;
    let why = "";
    let heard = true;
    let ping: NodeJS.Timeout | null = null;
    socket.on("open", () => {
      socket.on("pong", () => (heard = true));
      ping = setInterval(() => {
        if (!heard) return socket.terminate();
        heard = false;
        socket.ping();
      }, PING_EVERY_MS);
      ping.unref();
      void this.hello(socket).catch((error: unknown) => {
        this.tell("warning", `could not greet the team server: ${describeError(error)}`);
        socket.terminate();
      });
    });
    socket.on("message", (data: Buffer) => {
      try {
        this.receive(socket, data.toString("utf8"));
      } catch (error) {
        this.tell("warning", `a message from the team server failed: ${describeError(error)}`);
      }
    });
    socket.on("unexpected-response", (request, response) => {
      why = `the team server answered ${response.statusCode ?? 0}`;
      request.destroy();
      socket.terminate();
    });
    socket.on("error", (error) => (why ||= error.message));
    socket.on("close", (code) => {
      if (ping !== null) clearInterval(ping);
      if (this.socket !== socket) return;
      this.socket = null;
      this.welcomed = false;
      this.claiming = null;
      this.options.peers?.down();
      this.options.plans?.down();
      this.options.runner.unsent();
      if (this.closed) return;
      // Dialling again would take the link from the other, and it back, each time losing the runs of one.
      this.barred = code === TEAM_CLOSE_SUPERSEDED || code === TEAM_CLOSE_REMOVED;
      if (code === TEAM_CLOSE_SUPERSEDED) return this.tell("warning", "another daemon linked with this machine's key; this one stays off until it is started again");
      if (code === TEAM_CLOSE_REMOVED) return this.tell("warning", "this machine was removed on the team server; it stays off until it is started or enrolled again");
      this.tell("disconnected", why || `closed with ${code}`);
      this.again();
    });
  }

  private again(): void {
    if (this.closed || this.retry !== null || this.keptLocal()) return;
    const min = this.options.reconnectMinMs ?? RECONNECT_MIN_MS;
    const ceiling = Math.min(RECONNECT_MAX_MS, min * 2 ** Math.min(this.attempts++, 16));
    this.retry = setTimeout(() => this.dial(), Math.max(min, ceiling * (0.5 + Math.random() / 2)));
  }

  private async hello(socket: WebSocket): Promise<void> {
    this.stale = false;
    await this.recovery(socket);
    const harnesses = await this.options.runner.harnesses();
    if (this.socket !== socket) return;
    this.saying = this.options.runner.recovered();
    this.told = JSON.stringify(harnesses);
    this.send(socket, { type: "hello", protocol: TEAM_PROTOCOL, version: this.options.version, harnesses, holding: this.options.runner.holding(), chats: true, docs: true, settings: true, automations: true, processes: true, says: true, places: true, builder: true, ...(this.options.launches === undefined ? {} : { launches: true }), ...(this.options.runner.takesExtensions ? { extensions: true } : {}), ...(this.options.peers === undefined ? {} : { peerSecret: this.options.peers.renew() }), ...(this.saying.length === 0 ? {} : { recovered: this.saying }) });
  }

  /** What was lost is told in the greeting, so it waits for it; where that takes long, the server is greeted again once it is read. */
  private async recovery(socket: WebSocket): Promise<void> {
    const { runner } = this.options;
    let timer: NodeJS.Timeout | undefined;
    const waited = new Promise<boolean>((resolve) => (timer = setTimeout(resolve, this.options.recoveryWaitMs ?? RECOVERY_WAIT_MS, false)));
    const done = await Promise.race([runner.ready.then(() => true), waited]);
    clearTimeout(timer);
    if (done) return;
    void runner.ready.then(() => {
      if (this.socket === socket && !this.closed && runner.recovered().length > 0) socket.terminate();
    });
  }

  /** Before the welcome nothing is sent: it looks again then. Only the latest look speaks. */
  private retell(): void {
    const socket = this.socket;
    if (socket === null || !this.connected) return;
    this.stale = false;
    const look = ++this.looks;
    this.options.runner.harnesses().then(
      (harnesses) => {
        const text = JSON.stringify(harnesses);
        if (look !== this.looks || this.socket !== socket || text === this.told) return;
        this.told = text;
        this.send(socket, { type: "agents", harnesses });
        this.options.plans?.agentsChanged();
      },
      (error: unknown) => this.tell("warning", `could not look for agents: ${describeError(error)}`),
    );
  }

  private send(socket: WebSocket, message: TeamMachineMessage): void {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }

  /** Gathered into one pass, so words arriving together leave together. */
  private wake(): void {
    if (this.queued) return;
    this.queued = true;
    setImmediate(() => {
      this.queued = false;
      try {
        this.flush();
        this.claim();
      } catch (error) {
        this.tell("warning", `could not send to the team server: ${describeError(error)}`);
      }
    });
  }

  private flush(): void {
    const socket = this.socket;
    if (socket === null || !this.connected) return;
    for (const message of this.options.runner.outbox()) this.send(socket, message);
    for (const message of this.options.launches?.outbox() ?? []) this.send(socket, message);
  }

  private claim(): void {
    const socket = this.socket;
    const max = Math.min(this.options.runner.free, TEAM_CLAIM_MAX);
    if (socket === null || !this.connected || max < 1 || this.options.held?.() === true) return;
    this.options.disk?.look();
    if (this.options.disk?.held === true) return;
    if (this.claiming !== null && Date.now() - this.claiming.at < CLAIM_EVERY_MS) return;
    this.more = false;
    this.claiming = { id: `c${++this.claims}`, at: Date.now() };
    this.send(socket, { type: "claim", id: this.claiming.id, max });
  }

  private receive(socket: WebSocket, text: string): void {
    if (this.socket !== socket) return;
    const parsed = parseServerMessage(text);
    if (!parsed.ok) {
      if (parsed.reason === "malformed") socket.close(TEAM_CLOSE_MALFORMED, "malformed message");
      return;
    }
    this.handle(parsed.message);
  }

  private handle(message: TeamServerMessage): void {
    const { runner } = this.options;
    switch (message.type) {
      case "welcome":
        this.welcomed = true;
        this.attempts = 0;
        this.tell("connected", message.machine);
        this.options.peers?.up();
        this.options.plans?.up((snapshots) => {
          if (this.socket !== null) this.send(this.socket, { type: "plans", id: `p${++this.planned}`, snapshots });
        });
        if (this.stale) this.retell();
        this.options.launches?.resay();
        this.options.update?.serverSays(message.version);
        this.sayUpdate();
        this.options.runner.recoveredTold(this.saying);
        this.saying = [];
        this.toldDisk = null;
        this.sayDisk();
        this.flush();
        this.claim();
        return;
      case "work":
        this.more = true;
        this.claim();
        return;
      case "claimed":
        for (const run of message.runs) runner.take(run);
        if (this.claiming?.id !== message.id) return;
        this.claiming = null;
        // An empty answer is the end of the queue; asking again waits for word of more.
        if (message.runs.length > 0 || this.more) this.claim();
        return;
      case "ack":
        runner.ack(message.id, message.refused, message.last);
        return;
      case "cancel":
        runner.cancel(message.run);
        return;
      case "say":
        void runner
          .say(message.run, message.attempt, message.text)
          .then((outcome) => {
            if (this.socket !== null) this.send(this.socket, { type: "said", id: message.id, run: message.run, outcome });
          })
          .catch((error: unknown) => this.tell("warning", `could not pass a message on: ${describeError(error)}`));
        return;
      case "stream":
        this.stream(message.id);
        return;
      case "launch_command": {
        const { launches } = this.options;
        if (launches === undefined) return;
        // Taken first: one that runs long is not read as never taken.
        if (this.socket !== null) this.send(this.socket, { type: "launch_taken", id: message.id });
        void launches.command(message);
        return;
      }
      case "folder_notice":
        runner.noticeAnswered(message.id, message.stands);
        return;
      case "places":
        runner.placesAnswered(message.id, message.places);
        return;
      case "kept_ask":
        void this.answerKept(message.id, message.remove).catch((error: unknown) => this.tell("warning", `could not answer for the kept folders: ${describeError(error)}`));
    }
  }

  private async answerKept(id: string, remove: string | undefined): Promise<void> {
    const socket = this.socket;
    if (socket === null) return;
    const { runner } = this.options;
    try {
      const done = remove === undefined ? "removed" : await runner.removeKept(remove);
      const copies = (await runner.keptCopies()).slice(0, TEAM_KEPT_MAX);
      this.send(socket, { type: "kept", id, copies, ...(done === "removed" ? {} : { refused: done }) });
    } catch (error) {
      this.send(socket, { type: "kept", id, copies: [], refused: "failed" });
      throw error;
    }
  }

  /** One dial back for one local connection; piping pauses whichever side is ahead. */
  private stream(id: string): void {
    if (this.keptLocal()) return;
    const remote = this.open(`${TEAM_STREAM_PATH}${encodeURIComponent(id)}`);
    const wire = createWebSocketStream(remote);
    const local = connect({ host: this.options.local.host, port: this.options.local.port });
    const end = (): void => {
      this.streams.delete(end);
      local.destroy();
      wire.destroy();
      remote.terminate();
    };
    this.streams.add(end);
    local.on("error", end);
    wire.on("error", end);
    remote.on("error", end);
    // A moment for what is already piped to be written out.
    remote.on("close", () => setTimeout(end, 1_000).unref());
    local.on("close", () => setTimeout(end, 1_000).unref());
    wire.pipe(local).pipe(wire);
  }
}
