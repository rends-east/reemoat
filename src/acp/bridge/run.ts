import { spawn } from "node:child_process";
import { StringDecoder } from "node:string_decoder";

import type * as acp from "@agentclientprotocol/sdk";

import { record, str, type BridgeKind, type Out, type Reader, type Turn, type Usage } from "./kind.js";

/** The one reader every process kind shares: it starts the CLI for a turn, reads its lines and says how the turn ended. */

const MAX_LINE_BYTES = 32 * 1024 * 1024;
const STDERR_TAIL_CHARS = 2048;
const EXIT_GRACE_MS = 10_000;
const DIALOGUE_GRACE_MS = 2_000;
const STOP_GRACE_MS = 3_000;
const KILL_GRACE_MS = 2_000;
const FIELDS = ["input", "output", "cacheRead", "cacheWrite"] as const;

export interface Ended {
  stopReason: "end_turn" | "cancelled";
  usage: Record<string, Usage>;
  /** The CLI's own id, where it named one. */
  session: string | null;
  gone: boolean;
}

export class TurnError extends Error {
  constructor(message: string, readonly ended: Ended) {
    super(message);
  }
}

/** Dollars this process's turns have named so far: ACP states cost as a running total. */
export interface Spent {
  usd: number;
}

const count = (value: unknown): number => (typeof value === "number" && value > 0 ? Math.trunc(value) : 0);

function textOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === undefined || value === null) return "";
  if (Array.isArray(value)) return value.map((one) => str(record(one)["text"])).join("") || JSON.stringify(value);
  return JSON.stringify(value);
}

function toolKind(name: string): acp.ToolKind {
  if (/read|view|cat/i.test(name)) return "read";
  if (/write|edit|patch|create/i.test(name)) return "edit";
  if (/bash|shell|terminal|exec|command/i.test(name)) return "execute";
  if (/grep|glob|search|find|list/i.test(name)) return "search";
  if (/fetch|web/i.test(name)) return "fetch";
  return "other";
}

/** A translator's words as session updates, and what they amount to. */
export class Collector implements Out {
  private final = false;
  private failure: string | null = null;
  private spoke = false;
  private worked = false;
  private readonly calls = new Set<string>();
  private readonly ended: Ended = { stopReason: "end_turn", usage: {}, session: null, gone: false };
  onSettled: () => void = () => {};

  constructor(private readonly send: (update: acp.SessionUpdate) => void, private readonly spent: Spent) {}

  get finished(): boolean {
    return this.final || this.failure !== null;
  }

  session(id: string): void {
    if (id.length > 0) this.ended.session = id;
  }

  said(): boolean {
    return this.spoke;
  }

  text(text: unknown): void {
    this.chunk("agent_message_chunk", text);
  }

  thought(text: unknown): void {
    this.chunk("agent_thought_chunk", text);
  }

  private chunk(sessionUpdate: "agent_message_chunk" | "agent_thought_chunk", text: unknown): void {
    if (typeof text !== "string" || text.length === 0) return;
    if (sessionUpdate === "agent_message_chunk") this.spoke = true;
    this.send({ sessionUpdate, content: { type: "text", text } });
  }

  tool(id: unknown, name: unknown, input?: unknown): void {
    const toolCallId = str(id) || `call-${this.calls.size + 1}`;
    if (this.calls.has(toolCallId)) return;
    this.calls.add(toolCallId);
    this.worked = true;
    const title = str(name) || "tool";
    this.send({ sessionUpdate: "tool_call", toolCallId, title, kind: toolKind(title), status: "in_progress", ...(input === undefined ? {} : { rawInput: input }) });
  }

  toolEnd(id: unknown, output?: unknown, failed = false): void {
    const toolCallId = str(id) || `call-${this.calls.size}`;
    if (!this.calls.has(toolCallId)) this.tool(toolCallId, "tool");
    const text = textOf(output);
    this.send({
      sessionUpdate: "tool_call_update",
      toolCallId,
      status: failed ? "failed" : "completed",
      ...(text.length === 0 ? {} : { content: [{ type: "content", content: { type: "text", text } }] }),
    });
  }

  usage(model: unknown, usage: Partial<Usage>, costUsd?: unknown): void {
    if (FIELDS.some((field) => count(usage[field]) > 0)) {
      const name = str(model) || "unknown";
      const held = this.ended.usage[name] ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
      for (const field of FIELDS) held[field] += count(usage[field]);
      this.ended.usage[name] = held;
    }
    if (typeof costUsd === "number" && costUsd > 0) {
      this.spent.usd += costUsd;
      this.send({ sessionUpdate: "usage_update", used: 0, size: 0, cost: { amount: this.spent.usd, currency: "USD" } });
    }
  }

  done(final = true): void {
    this.final = final;
    if (final) this.onSettled();
  }

  fail(message: unknown): void {
    this.failure ??= str(message) || "the CLI reported a failure";
    this.onSettled();
  }

  gone(): void {
    this.ended.gone = true;
    this.fail("the CLI no longer has this conversation");
  }

  /** How the turn ended once nothing more will be read; `broke` is what the process did where it matters. */
  result(cancelled: boolean, broke: string | null, noFinal: string): Ended {
    if (cancelled) return { ...this.ended, stopReason: "cancelled" };
    const failure = this.failure ?? (!this.final ? noFinal : (broke ?? (this.spoke || this.worked ? null : "the CLI ended the turn with an empty answer: nothing was said and no tool ran")));
    if (failure !== null) throw new TurnError(failure, this.ended);
    return this.ended;
  }
}

const clean = (text: string): string =>
  text.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "").replace(/\b(sk-[\w-]{8,}|fk-[\w-]{8,}|sgamp_[\w-]+|gh[pousr]_\w{16,}|Bearer [\w.~+/-]{8,})/g, "[REDACTED]").trim();

export function runProcess(options: {
  command: string;
  kind: BridgeKind;
  base: readonly string[];
  turn: Turn;
  out: Collector;
  signal: AbortSignal;
  log: (line: string) => void;
}): Promise<Ended> {
  const { command, kind, turn, out, signal } = options;
  const launch = kind.launch(turn, options.base);
  const dialogue = typeof launch.stdin === "object" && launch.stdin !== null;
  const env = { ...process.env, ...launch.env };
  for (const key of Object.keys(env)) if (key.startsWith("HARNESS_BRIDGE_")) delete env[key];
  const child = spawn(command, launch.args, { cwd: turn.cwd, env, stdio: ["pipe", "pipe", "pipe"], detached: true });
  const timers: NodeJS.Timeout[] = [];
  const later = (ms: number, run: () => void): void => void timers.push(setTimeout(run, ms));
  const kill = (name: NodeJS.Signals): void => {
    if (child.pid === undefined) return;
    try {
      process.kill(-child.pid, name);
    } catch {
      // The whole group is already gone.
    }
  };
  const end = (): void => {
    kill("SIGTERM");
    later(KILL_GRACE_MS, () => kill("SIGKILL"));
  };
  const write = (message: unknown): void => void child.stdin.write(`${JSON.stringify(message)}\n`);
  const reader: Reader = kind.reader(out, turn, write);

  let tail = "";
  let buffer = "";
  let whole = "";
  let overflow = false;
  const decoder = new StringDecoder("utf8");
  const take = (line: string): void => {
    if (line.trim().length === 0) return;
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      reader.noise?.(line);
      return;
    }
    if (typeof value === "object" && value !== null && !Array.isArray(value)) reader.line(value);
  };
  child.stdout.on("data", (data: Buffer) => {
    const text = decoder.write(data);
    if (reader.document !== undefined) {
      whole += text;
      if (whole.length > MAX_LINE_BYTES) {
        overflow = true;
        end();
      }
      return;
    }
    buffer += text;
    for (let cut = buffer.indexOf("\n"); cut >= 0; cut = buffer.indexOf("\n")) {
      take(buffer.slice(0, cut).replace(/\r$/, ""));
      buffer = buffer.slice(cut + 1);
    }
    if (buffer.length > MAX_LINE_BYTES) {
      overflow = true;
      buffer = "";
      end();
    }
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (data: string) => {
    tail = (tail + data).slice(-STDERR_TAIL_CHARS);
    options.log(data);
  });
  // An EPIPE from a CLI that exited early is told by its exit.
  child.stdin.on("error", () => {});

  out.onSettled = () => {
    if (dialogue) {
      child.stdin.end();
      later(DIALOGUE_GRACE_MS, end);
    } else later(EXIT_GRACE_MS, end);
  };
  const cancel = (): void => {
    if (reader.stop !== undefined) {
      reader.stop();
      later(STOP_GRACE_MS, end);
    } else end();
  };
  signal.addEventListener("abort", cancel, { once: true });
  // A bridge that is stopped takes its CLI with it.
  const leave = (): void => kill("SIGKILL");
  process.once("exit", leave);

  reader.start?.();
  if (typeof launch.stdin === "string") child.stdin.end(launch.stdin);
  else if (launch.stdin === null) child.stdin.end();
  if (signal.aborted) cancel();

  return new Promise((resolve, reject) => {
    const settle = (code: number | null, killed: NodeJS.Signals | null, spawnError: string | null): void => {
      for (const timer of timers) clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      process.off("exit", leave);
      kill("SIGKILL");
      const how = spawnError ?? (killed === null ? `exit code ${String(code)}` : `signal ${killed}`);
      const said = clean(tail);
      const because = `${how}${said.length === 0 ? "" : `\n${said}`}`;
      try {
        if (buffer.length > 0) take(buffer);
        if (reader.document !== undefined && !overflow) reader.document(whole);
        const broke = !dialogue && code !== 0 && code !== null ? `the CLI failed with ${because}` : null;
        const noFinal = overflow ? "the CLI wrote a line too long to read" : `the CLI ended without its final event (${because})`;
        resolve(out.result(signal.aborted, broke, noFinal));
      } catch (error) {
        reject(error instanceof TurnError && said.length > 0 && !error.message.includes(said) ? new TurnError(`${error.message}\n${said}`, error.ended) : error);
      }
    };
    child.once("error", (error) => settle(null, null, `it could not be started: ${error.message}`));
    child.once("close", (code, killed) => settle(code, killed, null));
  });
}
