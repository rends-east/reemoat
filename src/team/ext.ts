import { execFile, execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { uptime } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { cutToolResult, scrubbed, TEAM_SERVER_NAME, TEAM_TOOL_ANSWER_BYTES, type TeamClaimedServer } from "@reemoat/protocol";

import { agentEnv, runEnv } from "../acp/agents.js";
import { PEER_SERVER_NAME } from "../peers/envelope.js";
import { DAEMON_VERSION } from "../version.js";
import { descendants, killPids } from "./killtree.js";

/**
 * The tool servers of one run. A `command` one is started here, at the first request, in the run's folder, and its
 * process tree ends with the run; a `remote` one is asked through the team server, so its address is never here.
 */

const PIDS = ".servers";
const PROTOCOL_VERSION = "2025-06-18";
const START_MS = 30_000;
const CALL_MS = 60_000;
const LINE_BYTES = 2 * 1024 * 1024;
/** What a server may write without answering anything before it is taken for a flood. */
const UNASKED_BYTES = 16 * 1024 * 1024;
const UNREAD_BYTES = 4 * 1024 * 1024;
const AT_ONCE = 32;
const METHODS = new Set(["initialize", "ping", "notifications/initialized", "tools/list", "tools/call"]);

type Rpc = Record<string, unknown>;

/** `body` is null where there is nothing to answer. */
export type ExtReply = { body: Rpc | null };

export type Gateway = (serverId: string, message: Rpc, signal: AbortSignal) => Promise<Rpc | null>;

const isRecord = (value: unknown): value is Rpc => typeof value === "object" && value !== null && !Array.isArray(value);

/** Process groups started here and not yet ended, for the daemon's own last moment. */
const live = new Set<number>();
let watching = false;

function killGroup(pid: number): void {
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // Already gone.
  }
}

const psArgs = (pid: number): string[] => ["-o", "lstart=", "-p", String(pid)];
const psOptions = () => ({ env: { PATH: process.env["PATH"] ?? "/bin:/usr/bin", LC_ALL: "C", TZ: "UTC" }, encoding: "utf8" as const, timeout: 5_000 });

/** When a process began, which tells it from a later one that was given its number; null for none. */
export function startedAt(pid: number): Promise<string | null> {
  return promisify(execFile)("ps", psArgs(pid), psOptions()).then(
    ({ stdout }) => stdout.trim() || null,
    // ps answers nothing for a process that is not there.
    () => null,
  );
}

/** Stops the whole daemon until `ps` answers: only for what is read once, at start. */
export function startedAtSync(pid: number): string | null {
  try {
    return execFileSync("ps", psArgs(pid), { ...psOptions(), stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch {
    // ps answers nothing for a process that is not there.
    return null;
  }
}

/** What a daemon that died left running: each recorded server, if its number is still its own. */
export function endLeftServers(root: string): void {
  const folder = join(root, PIDS);
  let names: string[];
  try {
    names = readdirSync(folder);
  } catch {
    // None were recorded.
    return;
  }
  const booted = Date.now() - uptime() * 1000;
  for (const name of names) {
    const pid = Number(name);
    if (!Number.isInteger(pid) || pid <= 1) continue;
    const file = join(folder, name);
    try {
      if (statSync(file).mtimeMs < booted) continue;
      const began = readFileSync(file, "utf8");
      const now = startedAtSync(pid);
      // With the leader gone its number is not reused while its group lives.
      if (now === null || now === began) killGroup(pid);
    } catch {
      // Unreadable: nothing to go by.
    }
  }
}

interface Waiting {
  resolve: (reply: Rpc) => void;
  reject: (error: Error) => void;
}

class Stdio {
  private readonly waiting = new Map<number, Waiting>();
  private child: ChildProcess | null = null;
  private starting: Promise<Rpc> | null = null;
  private dead = false;
  private next = 0;
  private pieces: Buffer[] = [];
  private held = 0;
  private unasked = 0;
  private ended: Promise<void> | null = null;

  constructor(
    private readonly server: TeamClaimedServer,
    private readonly folder: string,
    private readonly pids: string,
  ) {}

  /** The server's own answer to `initialize`, the one time it is asked. */
  initialized(): Promise<Rpc> {
    this.starting ??= this.start();
    return this.starting;
  }

  async request(method: string, params: unknown, signal: AbortSignal): Promise<Rpc> {
    await this.initialized();
    return this.ask(method, params, CALL_MS, signal);
  }

  private async start(): Promise<Rpc> {
    if (this.dead) throw new Error("the server has stopped");
    if (!watching) {
      watching = true;
      process.on("exit", () => live.forEach(killGroup));
    }
    const child = spawn(this.server.command ?? "", this.server.args ?? [], {
      cwd: this.folder,
      env: { ...agentEnv(), ...runEnv(this.server.env ?? {}) },
      stdio: ["pipe", "pipe", "ignore"],
      // A group of its own, so what it starts is ended with it.
      detached: true,
    });
    this.child = child;
    child.on("error", () => this.fail());
    child.on("exit", () => this.fail());
    child.stdin?.on("error", () => this.fail());
    child.stdout?.on("error", () => this.fail());
    child.stdout?.on("data", (chunk: Buffer) => this.read(chunk));
    const pid = child.pid;
    if (pid !== undefined) {
      live.add(pid);
      const began = await startedAt(pid);
      // One that ended or was ended meanwhile gets no file: nothing would take it away.
      if (!this.dead && child.exitCode === null && child.signalCode === null) {
        mkdirSync(this.pids, { recursive: true, mode: 0o700 });
        writeFileSync(join(this.pids, String(pid)), began ?? "", { mode: 0o600 });
      }
    }
    try {
      const reply = await this.ask("initialize", { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "reemoat", version: DAEMON_VERSION } }, START_MS, null);
      if (!isRecord(reply["result"])) throw new Error("the server did not initialize");
      this.write({ jsonrpc: "2.0", method: "notifications/initialized" });
      return reply["result"];
    } catch (error) {
      void this.end();
      throw error;
    }
  }

  private ask(method: string, params: unknown, ms: number, signal: AbortSignal | null): Promise<Rpc> {
    if (this.dead) return Promise.reject(new Error("the server has stopped"));
    if (this.waiting.size >= AT_ONCE) return Promise.reject(new Error("the server has too many calls at once"));
    const id = ++this.next;
    return new Promise((resolve, reject) => {
      const done = (): boolean => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", left);
        return this.waiting.delete(id);
      };
      const give = (why: string): void => {
        if (!done()) return;
        this.write({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: id } });
        reject(new Error(why));
      };
      const left = (): void => give("the call was given up");
      const timer = setTimeout(() => give("the server did not answer in time"), ms);
      signal?.addEventListener("abort", left, { once: true });
      this.waiting.set(id, {
        resolve: (reply) => void (done(), resolve(reply)),
        reject: (error) => void (done(), reject(error)),
      });
      this.write({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });
    });
  }

  private write(message: Rpc): void {
    const stdin = this.child?.stdin;
    if (this.dead || stdin === null || stdin === undefined || !stdin.writable) return;
    if (stdin.writableLength > UNREAD_BYTES) return void this.end();
    stdin.write(`${JSON.stringify(message)}\n`);
  }

  private read(chunk: Buffer): void {
    this.unasked += chunk.length;
    let from = 0;
    for (;;) {
      if (this.dead) return;
      const at = chunk.indexOf(10, from);
      const piece = chunk.subarray(from, at === -1 ? chunk.length : at);
      this.held += piece.length;
      if (this.held > LINE_BYTES || this.unasked > UNASKED_BYTES) return void this.end();
      this.pieces.push(piece);
      if (at === -1) return;
      const line = Buffer.concat(this.pieces).toString("utf8");
      this.pieces = [];
      this.held = 0;
      from = at + 1;
      this.line(line);
    }
  }

  private line(line: string): void {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      // Not a message.
      return;
    }
    if (!isRecord(message)) return;
    const id = message["id"];
    if (typeof message["method"] === "string") {
      // Nothing a server asks of the client is done.
      if (typeof id === "string" || typeof id === "number") this.write({ jsonrpc: "2.0", id, error: { code: -32601, message: "method not found" } });
      return;
    }
    const waiting = typeof id === "number" ? this.waiting.get(id) : undefined;
    if (waiting === undefined) return;
    this.unasked = 0;
    waiting.resolve(message);
  }

  private fail(): void {
    void this.end();
  }

  end(): Promise<void> {
    this.ended ??= this.kill();
    return this.ended;
  }

  private async kill(): Promise<void> {
    this.dead = true;
    for (const one of [...this.waiting.values()]) one.reject(new Error("the server has stopped"));
    const pid = this.child?.pid;
    this.child?.stdin?.destroy();
    this.child?.stdout?.destroy();
    if (pid === undefined) return;
    // Read while the leader lives: what left its group is found by its parents alone.
    const tree = this.child?.exitCode === null && this.child.signalCode === null ? await descendants(pid) : [];
    killGroup(pid);
    killPids(tree);
    live.delete(pid);
    rmSync(join(this.pids, String(pid)), { force: true });
  }
}

export class RunServers {
  private readonly servers: Map<string, TeamClaimedServer>;
  private readonly processes = new Map<string, Stdio>();
  private readonly given = new Set<string>();
  private readonly over = new AbortController();

  private constructor(
    servers: TeamClaimedServer[],
    private readonly folder: string,
    private readonly gateway: Gateway,
  ) {
    this.servers = new Map(servers.filter((one) => TEAM_SERVER_NAME.test(one.name) && one.name.toLowerCase() !== PEER_SERVER_NAME).map((one) => [one.name, one]));
  }

  /** `folder` is the run's own, inside the root `endLeftServers` is given. */
  static create(options: { servers: TeamClaimedServer[]; folder: string; gateway: Gateway }): RunServers {
    return new RunServers(options.servers, options.folder, options.gateway);
  }

  /** The env values of the command servers, for whatever masks a run's words. */
  get secrets(): string[] {
    return [...this.servers.values()].flatMap((one) => Object.values(one.env ?? {}));
  }

  get names(): string[] {
    return [...this.servers.keys()];
  }

  /** Those an agent's launch was actually told of. */
  get offered(): string[] {
    return [...this.given];
  }

  offer(): string[] {
    if (this.over.signal.aborted) return [];
    for (const name of this.servers.keys()) this.given.add(name);
    return [...this.servers.keys()];
  }

  /** Null for a server this run was not offered. */
  async serve(name: string, message: Rpc, signal: AbortSignal): Promise<ExtReply | null> {
    const server = this.servers.get(name);
    if (server === undefined || !this.given.has(name) || this.over.signal.aborted) return null;
    const id = message["id"];
    const method = message["method"];
    const nothing: ExtReply = { body: null };
    if (typeof method !== "string" || (id !== undefined && typeof id !== "string" && typeof id !== "number")) return nothing;
    const error = (code: number, words: string): ExtReply => (id === undefined ? nothing : { body: { jsonrpc: "2.0", id, error: { code, message: words } } });
    if (!METHODS.has(method)) return error(-32601, "method not found");
    const gone = AbortSignal.any([signal, this.over.signal]);
    const failed = (words: string): ExtReply =>
      method === "tools/call" && id !== undefined ? { body: { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: words }], isError: true } } } : error(-32000, words);
    try {
      if (server.kind === "remote") {
        const reply = await this.gateway(server.id, message, gone);
        return id === undefined ? nothing : reply === null ? failed("upstream_unavailable: the server did not answer") : { body: reply };
      }
      return await this.local(server, method, id, message["params"], gone, error);
    } catch {
      // A spawn's or a fetch's own words may quote what it was started with.
      return failed(server.kind === "remote" ? "upstream_unavailable: the server did not answer" : "server_unavailable: the tool server did not answer");
    }
  }

  private async local(server: TeamClaimedServer, method: string, id: unknown, params: unknown, signal: AbortSignal, error: (code: number, words: string) => ExtReply): Promise<ExtReply> {
    // Sent by this daemon itself when it starts the server.
    if (id === undefined) return { body: null };
    let process = this.processes.get(server.name);
    if (process === undefined) {
      process = new Stdio(server, this.folder, join(this.folder, "..", PIDS));
      this.processes.set(server.name, process);
    }
    const secrets = Object.values(server.env ?? {})
      .filter((value) => value.length >= 8)
      .sort((a, b) => b.length - a.length);
    if (method === "initialize") {
      const own = await process.initialized();
      const asked = isRecord(params) ? params["protocolVersion"] : undefined;
      const instructions = typeof own["instructions"] === "string" ? { instructions: own["instructions"].slice(0, 4_000) } : {};
      const result = { protocolVersion: typeof own["protocolVersion"] === "string" ? own["protocolVersion"] : asked, capabilities: { tools: {} }, serverInfo: own["serverInfo"] ?? { name: server.name, version: "0" }, ...instructions };
      return { body: { jsonrpc: "2.0", id, result: scrubbed(result, secrets) } };
    }
    if (method === "ping") return { body: { jsonrpc: "2.0", id, result: {} } };
    const reply = await process.request(method, params, signal);
    const answer = scrubbed(reply["error"] === undefined ? { result: method === "tools/call" ? cutToolResult(reply["result"]) : reply["result"] } : { error: reply["error"] }, secrets);
    const body = { jsonrpc: "2.0", id, ...answer };
    return Buffer.byteLength(JSON.stringify(body)) > TEAM_TOOL_ANSWER_BYTES ? error(-32000, "the server's answer is larger than 1 MiB") : { body };
  }

  /** Every process of this run is ended; nothing is served afterwards. */
  async close(): Promise<void> {
    this.over.abort();
    await Promise.all([...this.processes.values()].map((one) => one.end()));
  }
}
