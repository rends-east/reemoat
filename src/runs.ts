import { randomBytes } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { access } from "node:fs/promises";
import { constants as osConstants } from "node:os";
import { isAbsolute } from "node:path";
import type { IPty, IPtyForkOptions } from "@lydell/node-pty";
import type { WebSocket as RawWebSocket } from "ws";
import { COMMAND_PROMPTS, outputMessage, screenText, withPrompt } from "@reemoat/protocol";
import { agentEnv } from "./acp/agents.js";
import { AUTH_LEEWAY_MS } from "./auth.js";
import type { CommandExitEvent, CommandRunEvent, SessionEvent, SessionLog, StoredEvent } from "./events.js";

/** Output held per run for a re-attach, addressed by absolute byte offset; older bytes are gone (Q2.287). */
export const MAX_RUN_BUFFER_BYTES = 1024 * 1024;
/** What `command_exit` keeps of the output. */
export const MAX_RUN_TAIL_BYTES = 64 * 1024;
/** One `in` frame's text, and one `out` frame's bytes. */
export const MAX_RUN_INPUT_BYTES = 64 * 1024;
export const MAX_RUN_CHUNK_BYTES = 64 * 1024;
/** JSON may spell a control byte in six (`\u001b`), so the frame bound is the input bound at its worst, plus the envelope. */
export const MAX_RUN_FRAME_BYTES = MAX_RUN_INPUT_BYTES * 6 + 1024;
export const MAX_RUNS_PER_SESSION = 4;
export const MAX_RUNS = 16;
/** An ended run stays attachable this long, then is forgotten. */
export const RUN_KEEP_MS = 60 * 60_000;
/** How much of one agent message is read back to find the command in it. */
export const MAX_RUN_MESSAGE_BYTES = 4 * 1024 * 1024;
/** Between SIGINT, SIGTERM and SIGKILL. */
export const RUN_STOP_STEP_MS = 1_000;
export const DEFAULT_RUN_COLS = 80;
export const DEFAULT_RUN_ROWS = 24;
export const RUN_COLS = { min: 2, max: 500 } as const;
export const RUN_ROWS = { min: 1, max: 200 } as const;

const PING_INTERVAL_MS = 20_000;
const MESSAGE_PAGE_EVENTS = 500;

export interface RunExit {
  code: number | null;
  signal: string | null;
  endedAt: number;
}

export interface RunView {
  runId: string;
  sessionId: string;
  command: string;
  fromSeq: number;
  startedAt: number;
  exit: RunExit | null;
  cols: number;
  rows: number;
}

export interface RunBy {
  subject: string;
  deviceId: string | null;
}

/** What a run needs of its session; `ManagedSession` is one. */
export interface RunSession {
  readonly id: string;
  readonly cwd: string;
  recordRun(event: CommandRunEvent | CommandExitEvent): StoredEvent | null;
  /** The command ended on its own or by its Stop: `text` goes to the agent (Q2.289). */
  reportRun(runId: string, text: string): void;
}

export interface RunRequest {
  command: string;
  fromSeq: number;
  cols: number;
  rows: number;
  by: RunBy;
}

export type RunStart =
  | { kind: "started"; run: RunView }
  | { kind: "run_limit"; limit: number; scope: "session" | "machine" }
  | { kind: "no_pty" }
  | { kind: "spawn_failed"; message: string };

type PtyModule = { spawn: (file: string, args: string[], options: IPtyForkOptions) => IPty };

export interface CommandRunsOptions {
  loadPty?: () => Promise<PtyModule>;
  shell?: () => Promise<string>;
  keepMs?: number;
  stopStepMs?: number;
  now?: () => number;
}

export type MessageVerdict = "ok" | "command_not_in_message" | "message_still_streaming";

/**
 * Whether `command` is text the agent wrote in the message whose first text event is `fromSeq` (Q1.664).
 * Joins that message's chunks; a run's own rows are skipped beside thoughts and logs, since a run can land inside a message still streaming.
 */
export function commandInMessage(
  log: Pick<SessionLog, "read">,
  fromSeq: number,
  command: string,
  turnInFlight: boolean,
): MessageVerdict {
  let cursor = fromSeq - 1;
  let joined = "";
  let joinedBytes = 0;
  let messageId: string | null | undefined;
  let ended = false;
  read: for (;;) {
    const page = log.read(cursor, MESSAGE_PAGE_EVENTS, MAX_RUN_MESSAGE_BYTES);
    if (page.length === 0) break;
    for (const stored of page) {
      cursor = stored.seq;
      const event = stored.event;
      if (messageId === undefined) {
        if (stored.seq !== fromSeq || event.type !== "text" || event.role !== "agent" || event.thought) {
          return "command_not_in_message";
        }
        messageId = event.messageId;
        joined = event.text;
        joinedBytes = Buffer.byteLength(event.text, "utf8");
        continue;
      }
      if (JOIN_SKIPS.has(event.type) || drawnElsewhere(event)) continue;
      if (event.type === "text" && event.role === "agent" && event.thought) continue;
      if (event.type === "text" && event.role === "agent" && event.messageId === messageId) {
        joinedBytes += Buffer.byteLength(event.text, "utf8");
        if (joinedBytes > MAX_RUN_MESSAGE_BYTES) {
          ended = true;
          break read;
        }
        joined += event.text;
        continue;
      }
      ended = true;
      break read;
    }
  }
  if (messageId === undefined) return "command_not_in_message";
  if (!ended && turnInFlight) return "message_still_streaming";
  if (joined.includes(command)) return "ok";
  const flat = flushLeft(joined);
  const asked = flushLeft(command);
  // The client runs a block written behind a prompt without it (`withoutPrompt`).
  return flat.includes(asked) || COMMAND_PROMPTS.some((prompt) => flat.includes(withPrompt(asked, prompt))) ? "ok" : "command_not_in_message";
}

/** The rows the transcript draws a message straight through (TRANSCRIPT_SILENT), so a block it shows whole is joined whole. */
const JOIN_SKIPS: ReadonlySet<string> = new Set([
  "agent_config",
  "session_started",
  "agent_log",
  "other",
  "status",
  "workspace",
  "prompt_delivered",
  "command_run",
  "command_exit",
]);

/** `tail.ts`'s `drawnElsewhere`: an update folds into its call's card, a subagent's step into its subagent (Q3.762). */
function drawnElsewhere(event: SessionEvent): boolean {
  if (event.type === "tool_call_update") return event.status !== "failed" || event.parentToolCallId != null;
  if (event.type === "tool_call") return event.parentToolCallId != null && event.parentToolCallId !== event.toolCallId;
  return false;
}

/** A fence indented under a list item reaches the card without its indent. */
function flushLeft(text: string): string {
  return text
    .split("\n")
    .map((line) => line.trimStart())
    .join("\n");
}

export function clampRunSize(cols: number, rows: number): { cols: number; rows: number } {
  return {
    cols: Math.min(RUN_COLS.max, Math.max(RUN_COLS.min, Math.trunc(cols))),
    rows: Math.min(RUN_ROWS.max, Math.max(RUN_ROWS.min, Math.trunc(rows))),
  };
}

/** The last `maxBytes` of `raw` as text, starting on a character boundary and never longer than `maxBytes` once re-encoded. */
export function tailText(raw: Buffer, maxBytes = MAX_RUN_TAIL_BYTES): string {
  let start = Math.max(0, raw.length - maxBytes);
  for (let skipped = 0; skipped < 3 && start < raw.length && (raw[start]! & 0xc0) === 0x80; skipped += 1) start += 1;
  const text = raw.subarray(start).toString("utf8");
  if (Buffer.byteLength(text, "utf8") <= maxBytes) return text;
  // A malformed byte decodes to three: cut again, on the decoded text's own boundary.
  return tailText(Buffer.from(text, "utf8"), maxBytes);
}

class OutputRing {
  private chunks: Buffer[] = [];
  private held = 0;
  end = 0;

  get start(): number {
    return this.end - this.held;
  }

  push(data: Buffer): void {
    this.chunks.push(data);
    this.held += data.length;
    this.end += data.length;
    while (this.held > MAX_RUN_BUFFER_BYTES) {
      const first = this.chunks[0]!;
      const over = this.held - MAX_RUN_BUFFER_BYTES;
      if (first.length <= over) {
        this.chunks.shift();
        this.held -= first.length;
      } else {
        this.chunks[0] = first.subarray(over);
        this.held -= over;
      }
    }
  }

  /** At most `max` bytes from `from` (raised to what is held); `null` when nothing is left. */
  read(from: number, max: number): { at: number; data: Buffer } | null {
    const at = Math.max(from, this.start);
    if (at >= this.end) return null;
    const parts: Buffer[] = [];
    let taken = 0;
    let offset = this.start;
    for (const chunk of this.chunks) {
      const chunkEnd = offset + chunk.length;
      if (chunkEnd > at + taken && taken < max) {
        const begin = Math.max(0, at + taken - offset);
        const piece = chunk.subarray(begin, Math.min(chunk.length, begin + max - taken));
        parts.push(piece);
        taken += piece.length;
      }
      offset = chunkEnd;
      if (taken >= max) break;
    }
    return { at, data: Buffer.concat(parts) };
  }

  tail(maxBytes: number): Buffer {
    return this.read(this.end - maxBytes, maxBytes)?.data ?? Buffer.alloc(0);
  }
}

/** One command in its own pty. Its pid leads its own process group (forkpty), so the group is what a stop signals. */
export class CommandRun {
  readonly ring = new OutputRing();
  exit: RunExit | null = null;
  /** Stopped with its session or by the switch: the agent is not told, since nobody asked for an answer. */
  quiet = false;
  private readonly listeners = new Set<() => void>();
  private stopping: Promise<void> | null = null;
  readonly exited: Promise<void>;
  private markExited!: () => void;

  constructor(
    readonly runId: string,
    readonly sessionId: string,
    readonly command: string,
    readonly fromSeq: number,
    readonly by: RunBy,
    readonly startedAt: number,
    public cols: number,
    public rows: number,
    private readonly pty: IPty,
  ) {
    this.exited = new Promise((resolve) => {
      this.markExited = resolve;
    });
  }

  get pid(): number {
    return this.pty.pid;
  }

  view(): RunView {
    return {
      runId: this.runId,
      sessionId: this.sessionId,
      command: this.command,
      fromSeq: this.fromSeq,
      startedAt: this.startedAt,
      exit: this.exit === null ? null : { ...this.exit },
      cols: this.cols,
      rows: this.rows,
    };
  }

  /** Called synchronously on every byte and on the exit; a throwing listener is dropped. */
  listen(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  notify(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        this.listeners.delete(listener);
      }
    }
  }

  ended(exit: RunExit): void {
    this.exit = exit;
    this.markExited();
    this.notify();
  }

  write(text: string): void {
    if (this.exit !== null) return;
    try {
      this.pty.write(text);
    } catch {
      // The pty closed between the exit check and the write; the exit event follows.
    }
  }

  resize(cols: number, rows: number): void {
    if (this.exit !== null) return;
    const size = clampRunSize(cols, rows);
    try {
      this.pty.resize(size.cols, size.rows);
      this.cols = size.cols;
      this.rows = size.rows;
    } catch {
      // Exited in between; a size nobody draws any more is not worth an answer.
    }
  }

  /** SIGINT, SIGTERM, SIGKILL to the group, a step apart, each only while some member is left. Memoised. */
  stop(stepMs: number): Promise<void> {
    this.stopping ??= this.ladder(stepMs);
    return this.stopping;
  }

  private async ladder(stepMs: number): Promise<void> {
    for (const signal of ["SIGINT", "SIGTERM", "SIGKILL"] as const) {
      if (!groupAlive(this.pid)) return;
      signalGroup(this.pid, signal);
      if (signal === "SIGKILL") return;
      const until = Date.now() + stepMs;
      while (Date.now() < until && groupAlive(this.pid)) await delay(Math.min(50, stepMs));
    }
  }

  kill(): void {
    signalGroup(this.pid, "SIGKILL");
  }
}

/** Owns every command run on this daemon (Q2.287). Only a person's press starts one: no tool or plugin method reaches it (Q1.664). */
export class CommandRuns {
  private readonly runs = new Map<string, CommandRun>();
  private readonly reserved = new Map<string, number>();
  private reservedTotal = 0;
  private ptyLoad: Promise<PtyModule | null> | null = null;
  private closing = false;
  private readonly loadPty: () => Promise<PtyModule>;
  private readonly shell: () => Promise<string>;
  private readonly keepMs: number;
  private readonly stopStepMs: number;
  private readonly now: () => number;

  constructor(options: CommandRunsOptions = {}) {
    this.loadPty = options.loadPty ?? loadNodePty;
    this.shell = options.shell ?? pickShell;
    this.keepMs = options.keepMs ?? RUN_KEEP_MS;
    this.stopStepMs = options.stopStepMs ?? RUN_STOP_STEP_MS;
    this.now = options.now ?? Date.now;
  }

  /** Never throws: a platform with no prebuilt pty answers `false`. */
  async available(): Promise<boolean> {
    return (await this.pty()) !== null;
  }

  private pty(): Promise<PtyModule | null> {
    this.ptyLoad ??= this.loadPty().then(
      (module) => (typeof module?.spawn === "function" ? module : null),
      () => null,
    );
    return this.ptyLoad;
  }

  private liveIn(sessionId: string | null): number {
    let live = 0;
    for (const run of this.runs.values()) {
      if (run.exit === null && (sessionId === null || run.sessionId === sessionId)) live += 1;
    }
    return live;
  }

  /** The limits are taken before the first await, so concurrent presses cannot each pass them at the last free slot. */
  async start(session: RunSession, request: RunRequest): Promise<RunStart> {
    if (this.liveIn(session.id) + (this.reserved.get(session.id) ?? 0) >= MAX_RUNS_PER_SESSION) {
      return { kind: "run_limit", limit: MAX_RUNS_PER_SESSION, scope: "session" };
    }
    if (this.liveIn(null) + this.reservedTotal >= MAX_RUNS) {
      return { kind: "run_limit", limit: MAX_RUNS, scope: "machine" };
    }
    this.reserved.set(session.id, (this.reserved.get(session.id) ?? 0) + 1);
    this.reservedTotal += 1;
    try {
      const pty = await this.pty();
      if (pty === null) return { kind: "no_pty" };
      const shell = await this.shell();
      if (this.closing) return { kind: "spawn_failed", message: "the daemon is shutting down" };
      const size = clampRunSize(request.cols, request.rows);
      let proc: IPty;
      try {
        // argv, never a string the command is pasted into: the shell parses the command and nothing else does.
        proc = pty.spawn(shell, ["-lc", request.command], {
          name: "xterm-256color",
          cols: size.cols,
          rows: size.rows,
          cwd: session.cwd,
          env: { ...agentEnv(), TERM: "xterm-256color" },
          encoding: null,
        });
      } catch (error) {
        return { kind: "spawn_failed", message: error instanceof Error ? error.message : String(error) };
      }
      const runId = `run_${randomBytes(8).toString("hex")}`;
      const run = new CommandRun(
        runId,
        session.id,
        request.command,
        request.fromSeq,
        { ...request.by },
        this.now(),
        size.cols,
        size.rows,
        proc,
      );
      this.runs.set(runId, run);
      session.recordRun({ type: "command_run", runId, command: request.command, fromSeq: request.fromSeq, by: { ...request.by } });
      proc.onData((data: string | Buffer) => {
        run.ring.push(typeof data === "string" ? Buffer.from(data, "utf8") : data);
        run.notify();
      });
      proc.onExit(({ exitCode, signal }) => {
        const name = signal ? signalName(signal) : null;
        const exit: RunExit = { code: name === null ? exitCode : null, signal: name, endedAt: this.now() };
        // At shutdown nothing is written: a run with no exit row reads as interrupted.
        if (!this.closing) {
          const tail = tailText(run.ring.tail(MAX_RUN_TAIL_BYTES));
          session.recordRun({ type: "command_exit", runId, code: exit.code, signal: exit.signal, tail });
          // After the exit row, so the card has ended before the agent's answer starts under it.
          if (!run.quiet) session.reportRun(runId, outputMessage(request.command, exit, screenText(tail)));
        }
        run.ended(exit);
        const forget = setTimeout(() => {
          if (this.runs.get(runId) === run) this.runs.delete(runId);
        }, this.keepMs);
        forget.unref();
      });
      return { kind: "started", run: run.view() };
    } finally {
      const left = (this.reserved.get(session.id) ?? 1) - 1;
      if (left > 0) this.reserved.set(session.id, left);
      else this.reserved.delete(session.id);
      this.reservedTotal -= 1;
    }
  }

  get(runId: string): CommandRun | null {
    return this.runs.get(runId) ?? null;
  }

  /** Live and kept runs of one session, newest first. */
  list(sessionId: string): RunView[] {
    return [...this.runs.values()]
      .filter((run) => run.sessionId === sessionId)
      .sort((a, b) => b.startedAt - a.startedAt)
      .map((run) => run.view());
  }

  /** Answers once the command has exited or the ladder has run out; an ended run answers as it is. */
  async stop(runId: string): Promise<RunView | null> {
    const run = this.runs.get(runId);
    if (run === undefined) return null;
    if (run.exit === null) {
      const ladder = run.stop(this.stopStepMs);
      await Promise.race([run.exited, ladder.then(() => Promise.race([run.exited, delay(this.stopStepMs)]))]);
    }
    return run.view();
  }

  /** The session went: every run in it is stopped, and nobody waits for that. */
  stopSession(sessionId: string): Promise<void> {
    const ladders: Promise<void>[] = [];
    for (const run of this.runs.values()) {
      if (run.sessionId !== sessionId || run.exit !== null) continue;
      run.quiet = true;
      ladders.push(run.stop(this.stopStepMs));
    }
    return Promise.all(ladders).then(() => undefined);
  }

  /** The switch went off: nothing runs while it is. */
  stopAll(): Promise<void> {
    const ladders: Promise<void>[] = [];
    for (const run of this.runs.values()) {
      if (run.exit !== null) continue;
      run.quiet = true;
      ladders.push(run.stop(this.stopStepMs));
    }
    return Promise.all(ladders).then(() => undefined);
  }

  /** Synchronous and best-effort: every group is killed outright, and no exit row is written. */
  shutdown(): void {
    this.closing = true;
    for (const run of this.runs.values()) run.kill();
  }

  get liveCount(): number {
    return this.liveIn(null);
  }
}

/** One attach socket: replays what is held from `since`, then follows; takes keystrokes and a size (Q5.122). */
export class RunAttachment {
  private cursor: number;
  private sending = false;
  private exitSent = false;
  private closed = false;
  private alive = true;
  private readonly unlisten: () => void;
  private readonly heartbeat: NodeJS.Timeout;

  constructor(
    private readonly run: CommandRun,
    since: number,
    private readonly ws: RawWebSocket,
    expiresAt: number | null,
  ) {
    this.cursor = Math.min(Math.max(since, run.ring.start), run.ring.end);
    this.sendNow(JSON.stringify({ t: "hello", run: run.view(), start: run.ring.start }));
    this.unlisten = run.listen(() => this.flush());
    ws.on("pong", () => {
      this.alive = true;
    });
    this.heartbeat = setInterval(() => {
      // As the session stream (Q5.24): the token bounds the socket, and nothing re-authorizes it.
      if (expiresAt !== null && Date.now() > expiresAt + AUTH_LEEWAY_MS) {
        this.close(4401, "token expired");
        return;
      }
      if (!this.alive) {
        ws.terminate();
        return;
      }
      this.alive = false;
      try {
        ws.ping();
      } catch {
        ws.terminate();
      }
    }, PING_INTERVAL_MS);
    this.flush();
  }

  /** Anything not understood, and input after the exit, is ignored and never closes the socket. */
  receive(data: unknown): void {
    // The relay's responder forwards a reassembled message as a binary frame (src/e2ee.ts).
    const text =
      typeof data === "string"
        ? data
        : data instanceof ArrayBuffer || data instanceof Uint8Array
          ? new TextDecoder().decode(data)
          : null;
    if (this.closed || text === null || text.length > MAX_RUN_FRAME_BYTES) return;
    let frame: unknown;
    try {
      frame = JSON.parse(text);
    } catch {
      return;
    }
    if (typeof frame !== "object" || frame === null) return;
    const record = frame as Record<string, unknown>;
    if (record["t"] === "in") {
      const text = record["data"];
      if (typeof text !== "string" || Buffer.byteLength(text, "utf8") > MAX_RUN_INPUT_BYTES) return;
      this.run.write(text);
      return;
    }
    if (record["t"] === "resize") {
      const cols = record["cols"];
      const rows = record["rows"];
      if (typeof cols !== "number" || typeof rows !== "number" || !Number.isFinite(cols) || !Number.isFinite(rows)) return;
      this.run.resize(cols, rows);
    }
  }

  private sendNow(payload: string): void {
    this.sending = true;
    this.ws.send(payload, (error) => {
      this.sending = false;
      if (error) {
        this.close(1011, "send failed");
        return;
      }
      this.flush();
    });
  }

  // One frame in flight at a time, so a fast command is paced by the reader and what it skips is read back from the ring.
  private flush(): void {
    if (this.closed || this.sending || this.ws.readyState !== 1 /* OPEN */) return;
    const chunk = this.run.ring.read(this.cursor, MAX_RUN_CHUNK_BYTES);
    if (chunk !== null) {
      this.cursor = chunk.at + chunk.data.length;
      this.sendNow(JSON.stringify({ t: "out", at: chunk.at, data: chunk.data.toString("base64") }));
      return;
    }
    if (this.run.exit !== null && !this.exitSent) {
      this.exitSent = true;
      this.sendNow(JSON.stringify({ t: "exit", code: this.run.exit.code, signal: this.run.exit.signal }));
    }
  }

  private close(code: number, reason: string): void {
    if (this.closed) return;
    this.dispose();
    try {
      this.ws.close(code, reason);
    } catch {
      // Already gone.
    }
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    this.unlisten();
    clearInterval(this.heartbeat);
  }
}

async function loadNodePty(): Promise<PtyModule> {
  const loaded = (await import("@lydell/node-pty")) as unknown as { default?: PtyModule } & Partial<PtyModule>;
  return typeof loaded.spawn === "function" ? (loaded as PtyModule) : (loaded.default as PtyModule);
}

/** The person's own shell where it can run, else the platform's. */
async function pickShell(): Promise<string> {
  const wanted = process.env["SHELL"];
  if (wanted !== undefined && isAbsolute(wanted)) {
    try {
      await access(wanted, fsConstants.X_OK);
      return wanted;
    } catch {
      // Not executable here; the platform's shell stands in.
    }
  }
  return process.platform === "darwin" ? "/bin/zsh" : "/bin/bash";
}

/** ESRCH is gone; EPERM is somebody's and still there. */
function groupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function signalGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {
    // Gone already, which is what was asked for.
  }
}

function signalName(signal: number): string {
  for (const [name, value] of Object.entries(osConstants.signals)) if (value === signal) return name;
  return String(signal);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
