import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { WebSocket } from "ws";
import { MAX_RUN_COMMAND_BYTES } from "@reemoat/protocol";
import { MemoryEventStore, MACHINE_SETTING_KEYS, type MachineSettingKey, type SessionEvent } from "../src/events.js";
import { SessionRegistry, type ManagedSession } from "../src/registry.js";
import {
  CommandRuns,
  MAX_RUN_BUFFER_BYTES,
  MAX_RUN_FRAME_BYTES,
  MAX_RUN_INPUT_BYTES,
  MAX_RUN_TAIL_BYTES,
  MAX_RUNS,
  MAX_RUNS_PER_SESSION,
  commandInMessage,
  tailText,
} from "../src/runs.js";
import { createApp } from "../src/server.js";
import { check, report } from "./daemoncheck.env.js";
import { rowFor, sandbox, storeOf, tokenFor, tokenWith, verifier } from "./daemoncheck.fixtures.js";

process.stdout.write("\ncommand runs: a shell block an agent wrote, run on a press (Q2.287, Q1.664)\n");

// Over the session's own environment: a run gets agentEnv(), which strips every REEMOAT_* name.
process.env["REEMOAT_RUNCHECK_SECRET"] = "leaked";

const runRoot = join(sandbox, "runs");
const sessionIds = ["s_run", "s_list", "s_prompt", "s_r1", "s_r2", "s_r3", "s_r4", "s_r5", "s_gone"];
const rows = sessionIds.map((id) => rowFor(id, join(runRoot, id)));
const registry = new SessionRegistry(new MemoryEventStore(), storeOf(rows));
registry.restore({ reapOrphans: false });

const settingsRows = new Map<MachineSettingKey, string>();
const machineSettings = {
  read: (key: MachineSettingKey) => settingsRows.get(key) ?? null,
  write: (key: MachineSettingKey, value: string) => void settingsRows.set(key, value),
};
registry.setMachineSettingsStore(machineSettings);

const runs = new CommandRuns({ stopStepMs: 300 });
const { app, injectWebSocket } = createApp({
  registry,
  verifier,
  instanceId: "i_runs",
  startedAt: Date.now(),
  machineSettings,
  runs,
});
const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
injectWebSocket(server as unknown as Server);
await new Promise<void>((resolve) => server.once("listening", resolve));
const { port } = server.address() as AddressInfo;

const admin = tokenFor("u_runner");
const notAdmin = tokenWith("u_reader", ["session:read", "session:write"]);

async function call(
  method: string,
  path: string,
  body?: unknown,
  token = admin,
): Promise<{ status: number; body: any }> {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text.length > 0 ? JSON.parse(text) : null };
}

const managed = (id: string): ManagedSession => registry.get(id)!;
const append = (id: string, event: SessionEvent): number => managed(id).log.append(event).seq;
const agentText = (text: string, messageId: string | null, thought = false): SessionEvent => ({
  type: "text",
  role: "agent",
  thought,
  text,
  messageId,
});
const eventsOf = (id: string): SessionEvent[] =>
  managed(id)
    .log.read(0, 10_000, 64 * 1024 * 1024)
    .map((stored) => stored.event);

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

async function until(what: () => boolean, ms = 8_000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (what()) return true;
    await sleep(25);
  }
  return what();
}

/** One attach socket, every frame it was sent, and the raw output reassembled from `out`. */
class Attached {
  readonly frames: Record<string, any>[] = [];
  readonly socket: WebSocket;
  closeCode: number | null = null;
  output = Buffer.alloc(0);
  readonly opened: Promise<boolean>;

  constructor(runId: string, since?: number) {
    const query = since === undefined ? "" : `since=${since}&`;
    this.socket = new WebSocket(`ws://127.0.0.1:${port}/runs/${runId}/attach?${query}token=${admin}`);
    this.socket.on("message", (data: Buffer) => {
      const frame = JSON.parse(String(data)) as Record<string, any>;
      this.frames.push(frame);
      if (frame["t"] === "out") this.output = Buffer.concat([this.output, Buffer.from(frame["data"], "base64")]);
    });
    this.socket.on("close", (code) => {
      this.closeCode = code;
    });
    this.socket.on("error", () => {});
    this.opened = new Promise((resolve) => {
      this.socket.once("open", () => resolve(true));
      this.socket.once("unexpected-response", () => resolve(false));
      this.socket.once("error", () => resolve(false));
    });
  }

  get text(): string {
    return this.output.toString("utf8");
  }

  get exit(): Record<string, any> | undefined {
    return this.frames.find((frame) => frame["t"] === "exit");
  }

  send(frame: unknown): void {
    this.socket.send(typeof frame === "string" ? frame : JSON.stringify(frame));
  }

  close(): void {
    this.socket.close();
  }
}

/** A message the agent wrote, split into chunks the way a stream arrives; answers the first chunk's seq. */
function message(id: string, chunks: string[], messageId: string): number {
  const first = append(id, agentText(chunks[0]!, messageId));
  for (const chunk of chunks.slice(1)) append(id, agentText(chunk, messageId));
  append(id, { type: "turn_end", stopReason: "end_turn", usage: null } as SessionEvent);
  return first;
}

async function start(id: string, command: string, fromSeq: number, extra: Record<string, unknown> = {}) {
  return call("POST", `/sessions/${id}/runs`, { command, fromSeq, ...extra });
}

// ── what is available, and who may ask ──
check("a machine with a pty and the switch on can run", (await call("GET", "/runs/available")).body, {
  available: true,
  reason: null,
});
check("the switch is a machine setting", MACHINE_SETTING_KEYS.includes("runCommands"), true);
{
  const settings = (await call("GET", "/settings")).body.settings;
  check("and is on by default, unlocked", [settings.runCommands, settings.runCommandsLocked], [true, false]);
}

// The message: a fence across three chunks, a thought, a log line and a status row between them, all one messageId.
const echoCommand = 'pwd; echo "secret=${REEMOAT_RUNCHECK_SECRET:-none}"; read x; echo "got:$x"';
const firstSeq = append("s_run", agentText("Run this:\n```bash\npwd; echo \"secret=${REEMOAT_RUNCHE", "m1"));
append("s_run", agentText("thinking about it", "m1", true));
append("s_run", { type: "agent_log", line: "stderr noise" } as SessionEvent);
append("s_run", { type: "status", status: "running", exit: null } as SessionEvent);
append("s_run", agentText('CK_SECRET:-none}"; read x; echo "got:$x"\n```\n', "m1"));
const userSeq = append("s_run", { type: "prompt", text: `please run ${echoCommand}`, attachments: [], from: null } as SessionEvent);
append("s_run", { type: "turn_end", stopReason: "end_turn", usage: null } as SessionEvent);

{
  const insufficient = await call("POST", "/sessions/s_run/runs", { command: echoCommand, fromSeq: firstSeq }, notAdmin);
  check("a token without machine:admin may not run anything", [insufficient.status, insufficient.body.error.code], [403, "insufficient_scope"]);
  const listing = await call("GET", "/sessions/s_run/runs", undefined, notAdmin);
  check("nor list the runs", listing.status, 403);
  const available = await call("GET", "/runs/available", undefined, notAdmin);
  check("nor learn whether runs are available", available.status, 403);
  const stop = await call("DELETE", "/runs/run_0000000000000000", undefined, notAdmin);
  check("nor stop one", stop.status, 403);
}

check("an unknown session is a 404", (await start("s_nope", echoCommand, firstSeq)).status, 404);
{
  const noCommand = await call("POST", "/sessions/s_run/runs", { fromSeq: firstSeq });
  const noSeq = await call("POST", "/sessions/s_run/runs", { command: echoCommand });
  const badSize = await start("s_run", echoCommand, firstSeq, { cols: "wide" });
  check(
    "a body without a command, a seq or with a size that is not a number is a 400",
    [noCommand.status, noCommand.body.error.code, noSeq.status, badSize.status],
    [400, "bad_request", 400, 400],
  );
}

// Each hidden-character reason on its own, refused before the message is read.
for (const [command, reason] of [
  ["   \n\t", "empty"],
  ["a".repeat(MAX_RUN_COMMAND_BYTES + 1), "too_long"],
  ["ls\u0007", "control"],
  ["ls\u009b", "control"],
  ["ls ‮", "bidi"],
  ["ls ⁦x", "bidi"],
  ["ls​", "invisible"],
  ["ls\u{e0041}", "invisible"],
] as const) {
  const refused = await start("s_run", command, firstSeq);
  check(
    `a command with ${reason} characters is refused, naming why (${JSON.stringify(command.slice(0, 8))})`,
    [refused.status, refused.body.error.code, refused.body.error.detail?.reason],
    [400, "command_refused", reason],
  );
}

{
  const other = await start("s_run", "rm -rf ~", firstSeq);
  check("a command the message does not hold is refused", [other.status, other.body.error.code], [409, "command_not_in_message"]);
  const person = await start("s_run", echoCommand, userSeq);
  check("so is one from a person's message, though it holds the text", [person.status, person.body.error.code], [409, "command_not_in_message"]);
  const thought = await start("s_run", "thinking", firstSeq + 1);
  check("and one from a thought", [thought.status, thought.body.error.code], [409, "command_not_in_message"]);
  const past = await start("s_run", echoCommand, firstSeq + 4);
  check("and a seq that is not the message's first chunk", past.status, 409);
}

// A fence indented under a list item reaches the card without its indent, and is still the agent's text.
{
  const listed = append("s_list", agentText("1. Then:\n\n   ```bash\n   echo one\n   echo two\n   ```\n", "m9"));
  append("s_list", { type: "turn_end", stopReason: "end_turn", usage: null } as SessionEvent);
  const indented = await start("s_list", "echo one\necho two", listed);
  check("a command from an indented fence starts", indented.status, 201);
  if (indented.status === 201) await call("DELETE", `/runs/${indented.body.run.runId}`);
}

// A block written behind a prompt runs without it, and only a prompt the message holds is taken off.
{
  const prompted = append("s_prompt", agentText("```text\n! echo one\n! echo two\n```\n", "m10"));
  append("s_prompt", { type: "turn_end", stopReason: "end_turn", usage: null } as SessionEvent);
  const log = managed("s_prompt").log;
  check(
    "a command written behind `! ` or `$ ` is the agent's without it, and never under the other prompt",
    [
      commandInMessage(log, prompted, "echo one\necho two", false),
      commandInMessage(log, prompted, "echo two", false),
      commandInMessage(log, prompted, "! echo one", false),
      commandInMessage(log, prompted, "echo three", false),
    ],
    ["ok", "ok", "ok", "command_not_in_message"],
  );
}

// A subagent's step, or an update to a call already drawn, lands inside a message the transcript draws whole (Q3.762).
{
  const split = append("s_run", agentText("```bash\necho sp", "m3"));
  append("s_run", { type: "tool_call", toolCallId: "sub1", title: "x", kind: "fetch", status: "pending", rawInput: null, locations: [], parentToolCallId: "agent1" } as unknown as SessionEvent);
  append("s_run", { type: "tool_call_update", toolCallId: "sub1", title: null, status: "completed", rawInput: null, locations: [], content: null, images: null, parentToolCallId: "agent1", backgrounded: false } as unknown as SessionEvent);
  append("s_run", { type: "tool_call_update", toolCallId: "t0", title: null, status: "completed", rawInput: null, locations: [], content: null, images: null, parentToolCallId: null, backgrounded: false } as unknown as SessionEvent);
  append("s_run", agentText("lit\n```\n", "m3"));
  check("a command split by a subagent's step is joined whole", commandInMessage(managed("s_run").log, split, "echo split", false), "ok");
}

// Still streaming: the joined run reaching the newest event, while the turn is in flight.
{
  const streamingSeq = append("s_run", agentText("```bash\necho still", "m2"));
  Object.defineProperty(managed("s_run"), "status", { get: () => "running", configurable: true });
  const early = await start("s_run", "echo still", streamingSeq);
  check("a message the agent is still writing is refused", [early.status, early.body.error.code], [409, "message_still_streaming"]);
  check(
    "decided by the log alone",
    [
      commandInMessage(managed("s_run").log, streamingSeq, "echo still", true),
      commandInMessage(managed("s_run").log, streamingSeq, "echo still", false),
    ],
    ["message_still_streaming", "ok"],
  );
  append("s_run", { type: "tool_call", toolCallId: "t1", title: "x", kind: "other", status: "pending", rawInput: null, locations: [], parentToolCallId: null } as unknown as SessionEvent);
  check(
    "and taken once anything else follows it, turn or not",
    commandInMessage(managed("s_run").log, streamingSeq, "echo still", true),
    "ok",
  );
  delete (managed("s_run") as unknown as Record<string, unknown>)["status"];
}

// ── a run: output, input, exit, the trail ──
{
  const started = await start("s_run", echoCommand, firstSeq, { cols: 100, rows: 30 });
  check("a command from the message starts", started.status, 201);
  const view = started.body.run;
  check(
    "and answers a RunView",
    [typeof view.runId, /^run_[0-9a-f]{16}$/.test(view.runId), view.sessionId, view.command, view.fromSeq, view.exit, view.cols, view.rows],
    ["string", true, "s_run", echoCommand, firstSeq, null, 100, 30],
  );
  const attached = new Attached(view.runId);
  check("its attach socket opens", await attached.opened, true);
  await until(() => attached.text.includes("secret="));
  check("the hello comes first, with the run and the oldest offset held", [attached.frames[0]?.["t"], attached.frames[0]?.["run"]?.["runId"], attached.frames[0]?.["start"]], ["hello", view.runId, 0]);
  report("it runs in the session's own folder", attached.text.includes(join(runRoot, "s_run")), attached.text.split("\n")[0]?.trim() ?? "");
  report("under agentEnv(), with no REEMOAT_* name", attached.text.includes("secret=none"), attached.text.match(/secret=\S*/)?.[0] ?? "nothing");
  attached.send({ t: "nonsense" });
  attached.send("not json");
  attached.socket.send(Buffer.from([1, 2, 3]), { binary: true });
  attached.send({ t: "in", data: "x".repeat(MAX_RUN_INPUT_BYTES + 1) });
  // The relay's responder hands a client's message on as a binary frame (src/e2ee.ts).
  attached.socket.send(Buffer.from(JSON.stringify({ t: "in", data: "bob\r" })), { binary: true });
  check("input reaches the command, as the relay delivers it", await until(() => attached.text.includes("got:bob")), true);
  check("an unknown frame, a binary one and input over the bound are ignored, not answered", attached.text.includes("xxxx"), false);
  check("the exit arrives once, after the output", await until(() => attached.exit !== undefined), true);
  check("exit 0", [attached.exit?.["code"], attached.exit?.["signal"]], [0, null]);
  check("and nothing closed the socket for the frames it did not understand", attached.closeCode, null);
  const trail = eventsOf("s_run").filter((event) => event.type === "command_run" || event.type === "command_exit");
  const ran = trail.find((event) => event.type === "command_run" && event.runId === view.runId);
  const ended = trail.find((event) => event.type === "command_exit" && event.runId === view.runId);
  check(
    "the run is logged with who ran it",
    ran === undefined ? null : { ...ran },
    { type: "command_run", runId: view.runId, command: echoCommand, fromSeq: firstSeq, by: { subject: "u_runner", deviceId: null } },
  );
  check(
    "and its end with the code and the output's tail",
    ended?.type === "command_exit" ? [ended.code, ended.signal, ended.tail.includes("got:bob")] : null,
    [0, null, true],
  );
  attached.send({ t: "in", data: "late\r" });
  await sleep(200);
  check("input after the exit is ignored, and the socket stays", attached.closeCode, null);
  attached.close();

  const again = new Attached(view.runId);
  await until(() => again.exit !== undefined, 3_000);
  check(
    "an attach to an ended run replays its output and then its exit",
    [again.frames[0]?.["t"], again.text.includes("got:bob"), again.frames.at(-1)?.["t"]],
    ["hello", true, "exit"],
  );
  again.close();

  const stopped = await call("DELETE", `/runs/${view.runId}`);
  check("stopping an ended run answers it as it is", [stopped.status, stopped.body.run.exit.code], [200, 0]);
  check("an unknown run is a 404", (await call("DELETE", "/runs/run_ffffffffffffffff")).status, 404);
  const listing = await call("GET", "/sessions/s_run/runs");
  check("the session lists its runs", listing.body.runs.some((one: any) => one.runId === view.runId), true);
}

// The size: given at the start, changed over the socket, clamped.
{
  const command = "stty size; read a; stty size; read b; stty size";
  const seq = message("s_run", ["```sh\n", `${command}\n` + "```"], "m3");
  const started = await start("s_run", command, seq, { cols: 100, rows: 30 });
  const attached = new Attached(started.body.run.runId);
  await until(() => attached.text.includes("30 100"));
  attached.send({ t: "resize", cols: 120, rows: 40 });
  await sleep(100);
  attached.send({ t: "in", data: "\r" });
  await until(() => attached.text.includes("40 120"));
  attached.send({ t: "resize", cols: 9_999, rows: 0 });
  await sleep(100);
  attached.send({ t: "in", data: "\r" });
  await until(() => attached.exit !== undefined);
  const sizes = attached.text.match(/\d+ \d+/g) ?? [];
  check("the size the run started at, then each resize, clamped to 2–500 by 1–200", sizes, ["30 100", "40 120", "1 500"]);
  attached.close();
}

// An exit code, and a signal.
{
  const seq = message("s_run", ["```bash\nexit 3\n```\n", "and then\n```bash\nkill -TERM $$\n```"], "m4");
  const three = await start("s_run", "exit 3", seq);
  await until(() => runs.get(three.body.run.runId)?.exit !== null);
  check("a command's exit code is its run's", runs.get(three.body.run.runId)?.exit?.code, 3);
  const killed = await start("s_run", "kill -TERM $$", seq);
  await until(() => runs.get(killed.body.run.runId)?.exit !== null);
  const exit = runs.get(killed.body.run.runId)?.exit;
  check("a shell ended by a signal names it, with no code", [exit?.code, exit?.signal], [null, "SIGTERM"]);
}

// Stop: the whole group, a backgrounded child included.
{
  const command = 'sleep 100 & echo "child=$!"; wait';
  const seq = message("s_run", ["```bash\n" + command + "\n```"], "m5");
  const started = await start("s_run", command, seq);
  const attached = new Attached(started.body.run.runId);
  await until(() => /child=\d+/.test(attached.text));
  const child = Number(/child=(\d+)/.exec(attached.text)?.[1] ?? "0");
  const alive = (pid: number): boolean => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  report("the backgrounded child is running", child > 0 && alive(child), `pid ${child}`);
  const at = Date.now();
  const stopped = await call("DELETE", `/runs/${started.body.run.runId}`);
  check("a stop answers the run ended", [stopped.status, stopped.body.run.exit !== null], [200, true]);
  const gone = await until(() => !alive(child), 3_000);
  report("and the backgrounded child is gone with its group", gone, `${Date.now() - at} ms`);
  await until(() => attached.exit !== undefined, 2_000);
  check("the socket is told", attached.exit !== undefined, true);
  attached.close();
}

// A tail over a long output, and an attach from an offset.
{
  const command = "head -c 204800 /dev/zero | tr '\\0' a";
  const seq = message("s_run", ["```bash\n" + command + "\n```"], "m6");
  const started = await start("s_run", command, seq);
  const runId = started.body.run.runId as string;
  await until(() => runs.get(runId)?.exit !== null);
  const ended = eventsOf("s_run").find((event) => event.type === "command_exit" && event.runId === runId);
  const tail = ended?.type === "command_exit" ? ended.tail : "";
  report(
    "command_exit keeps at most 64 KiB of ~200 KiB of output",
    Buffer.byteLength(tail, "utf8") <= MAX_RUN_TAIL_BYTES && tail.length > MAX_RUN_TAIL_BYTES - 64 && /^a+$/.test(tail),
    `${Buffer.byteLength(tail, "utf8")} bytes of ${runs.get(runId)?.ring.end}`,
  );
  const from = new Attached(runId, 100_000);
  await until(() => from.exit !== undefined);
  const outs = from.frames.filter((frame) => frame["t"] === "out");
  check(
    "an attach with since replays from that offset, in pieces of at most 64 KiB",
    [outs[0]?.["at"], from.output.length, outs.every((frame) => Buffer.from(frame["data"], "base64").length <= 64 * 1024)],
    [100_000, 204_800 - 100_000, true],
  );
  from.close();
}
{
  const command = "head -c 1500000 /dev/zero | tr '\\0' b";
  const seq = message("s_run", ["```bash\n" + command + "\n```"], "m7");
  const started = await start("s_run", command, seq);
  const runId = started.body.run.runId as string;
  await until(() => runs.get(runId)?.exit !== null);
  const old = new Attached(runId, 0);
  await until(() => old.exit !== undefined);
  const hello = old.frames[0];
  const firstOut = old.frames.find((frame) => frame["t"] === "out");
  check(
    "an attach older than the ring is told where the held bytes start, and the first piece says so",
    [hello?.["start"], firstOut?.["at"], old.output.length],
    [1_500_000 - MAX_RUN_BUFFER_BYTES, 1_500_000 - MAX_RUN_BUFFER_BYTES, MAX_RUN_BUFFER_BYTES],
  );
  old.close();
  check("a tail starts on a character boundary", tailText(Buffer.from("xé", "utf8"), 2), "é");
  check("and a malformed byte cannot grow it past the bound", Buffer.byteLength(tailText(Buffer.from([0xff, 0xff, 0xff, 0x41]), 4), "utf8") <= 4, true);
}

// The frame bound is this socket's own; the session stream's is not widened for it.
{
  const command = "sleep 30";
  const seq = message("s_r5", ["```bash\nsleep 30\n```"], "mb");
  const started = await start("s_r5", command, seq);
  const attached = new Attached(started.body.run.runId);
  await attached.opened;
  attached.send({ t: "in", data: "y".repeat(MAX_RUN_FRAME_BYTES) });
  await until(() => attached.closeCode !== null, 2_000);
  check("a frame over the run socket's bound closes it as too big", attached.closeCode, 1009);
  const stream = new WebSocket(`ws://127.0.0.1:${port}/sessions/s_run/stream?token=${admin}`);
  let streamClose: number | null = null;
  stream.on("close", (code) => {
    streamClose = code;
  });
  stream.on("error", () => {});
  await new Promise((resolve) => stream.once("open", resolve));
  stream.send("z".repeat(MAX_RUN_FRAME_BYTES + 1024));
  await sleep(300);
  check("while the session stream still takes a frame that size", streamClose, null);
  stream.close();
  await call("DELETE", `/runs/${started.body.run.runId}`);
}

// Limits: four live runs a session, sixteen a machine.
{
  const seqs = new Map<string, number>();
  for (const id of ["s_r1", "s_r2", "s_r3", "s_r4", "s_r5"]) seqs.set(id, message(id, ["```bash\nsleep 30\n```"], `ml-${id}`));
  const statuses: number[] = [];
  for (let i = 0; i < MAX_RUNS_PER_SESSION; i += 1) statuses.push((await start("s_r1", "sleep 30", seqs.get("s_r1")!)).status);
  const fifth = await start("s_r1", "sleep 30", seqs.get("s_r1")!);
  check(
    `${MAX_RUNS_PER_SESSION} live runs in a session, then 429`,
    [statuses, fifth.status, fifth.body.error.code, fifth.body.error.detail?.scope],
    [Array(MAX_RUNS_PER_SESSION).fill(201), 429, "run_limit", "session"],
  );
  for (const id of ["s_r2", "s_r3", "s_r4"]) {
    for (let i = 0; i < MAX_RUNS_PER_SESSION; i += 1) await start(id, "sleep 30", seqs.get(id)!);
  }
  check("which makes the machine's sixteen", runs.liveCount, MAX_RUNS);
  const over = await start("s_r5", "sleep 30", seqs.get("s_r5")!);
  check("and a seventeenth anywhere is 429 for the machine", [over.status, over.body.error.detail?.scope], [429, "machine"]);
  const concurrent = await Promise.all([1, 2].map(() => start("s_r5", "sleep 30", seqs.get("s_r5")!)));
  check("concurrent presses at the limit are refused alike", concurrent.map((one) => one.status), [429, 429]);
  await runs.stopAll();
  check("stopped, they free their slots", runs.liveCount, 0);
}

// Stopping the session stops its runs.
{
  const seq = message("s_gone", ["```bash\nsleep 30\n```"], "mg");
  const started = await start("s_gone", "sleep 30", seq);
  const runId = started.body.run.runId as string;
  await call("DELETE", "/sessions/s_gone");
  check("a session stopped by a person takes its runs with it", await until(() => runs.get(runId)?.exit !== null, 3_000), true);
  await sleep(100);
  check("and its agent is told nothing of them (Q2.289)", eventsOf("s_gone").filter((event) => event.type === "error").length, 0);
}

// A run that ends by itself, or by its own Stop, is reported to its session's agent (Q2.289); these sessions have none to tell.
{
  const errorsOf = (id: string): string[] => eventsOf(id).flatMap((event) => (event.type === "error" ? [event.message] : []));
  const seq = message("s_r5", ["```bash\necho reported\n```"], "mr");
  const before = errorsOf("s_r5").length;
  await start("s_r5", "echo reported", seq);
  check(
    "a run that ended is handed to the agent, and a session with none to hand it to says so",
    await until(() => errorsOf("s_r5").length > before),
    true,
  );
  check(
    "in one line naming where the output still is",
    errorsOf("s_r5").at(-1),
    "a command's output was not sent to the agent (the agent is not running); its card still shows it",
  );
}

// The switch, and the environment's lock over it.
{
  const seq = message("s_run", ["```bash\nsleep 30\n```"], "ms");
  const live = await start("s_run", "sleep 30", seq);
  const unsent = (): number =>
    eventsOf("s_run").filter((event) => event.type === "error" && event.message.startsWith("a command's output was not sent")).length;
  const unsentBefore = unsent();
  const off = await call("PATCH", "/settings", { runCommands: false });
  check("the switch is turned off through the settings route", [off.status, off.body.settings.runCommands, off.body.settings.runCommandsLocked], [200, false, false]);
  check("which stops what was running", await until(() => runs.get(live.body.run.runId)?.exit !== null, 3_000), true);
  await sleep(100);
  check("and tells the agent nothing of it", unsent(), unsentBefore);
  check("available says off", (await call("GET", "/runs/available")).body, { available: false, reason: "off" });
  const refused = await start("s_run", "sleep 30", seq);
  check("and every run route answers runs_off", [refused.status, refused.body.error.code], [403, "runs_off"]);
  check("the listing too", (await call("GET", "/sessions/s_run/runs")).status, 403);
  check("a stop too", (await call("DELETE", `/runs/${live.body.run.runId}`)).status, 403);
  check("an attach too", (await call("GET", `/runs/${live.body.run.runId}/attach`)).status, 403);
  check("a setting that is not a boolean is refused", (await call("PATCH", "/settings", { runCommands: "yes" })).status, 400);
  const on = await call("PATCH", "/settings", { runCommands: true });
  check("and it turns back on", [on.status, on.body.settings.runCommands], [200, true]);

  registry.setRunCommandsLocked(true);
  const settings = (await call("GET", "/settings")).body.settings;
  check("REEMOAT_RUN_COMMANDS=off reads as off and locked, over a stored on", [settings.runCommands, settings.runCommandsLocked], [false, true]);
  const locked = await call("PATCH", "/settings", { runCommands: true });
  check("and the switch cannot be turned back on", [locked.status, locked.body.error.code], [409, "setting_locked"]);
  check("available says locked_off", (await call("GET", "/runs/available")).body, { available: false, reason: "locked_off" });
  check("a run is runs_off", (await start("s_run", "sleep 30", seq)).body.error.code, "runs_off");
  registry.setRunCommandsLocked(false);
}

// A platform with no prebuilt pty.
{
  const ptyless = new CommandRuns({ loadPty: () => Promise.reject(new Error("no prebuild")) });
  const bare = createApp({ registry, verifier, instanceId: "i_ptyless", startedAt: Date.now(), machineSettings, runs: ptyless });
  const ask = async (method: string, path: string, body?: unknown) => {
    const response = await bare.app.fetch(
      new Request(`http://127.0.0.1${path}`, {
        method,
        headers: { authorization: `Bearer ${admin}`, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
    return { status: response.status, body: (await response.json()) as any };
  };
  check("a daemon with no pty says so", (await ask("GET", "/runs/available")).body, { available: false, reason: "no_pty" });
  const seq = message("s_run", ["```bash\nsleep 30\n```"], "mp");
  const refused = await ask("POST", "/sessions/s_run/runs", { command: "sleep 30", fromSeq: seq });
  check("and refuses a run with 503", [refused.status, refused.body.error.code], [503, "no_pty"]);
}

// A daemon going away kills every group and writes no exit row: the client reads a run with none as interrupted.
{
  const seq = message("s_run", ["```bash\nsleep 30\n```"], "md");
  const started = await start("s_run", "sleep 30", seq);
  const runId = started.body.run.runId as string;
  const pid = runs.get(runId)!.pid;
  runs.shutdown();
  const groupGone = await until(() => {
    try {
      process.kill(-pid, 0);
      return false;
    } catch {
      return true;
    }
  }, 3_000);
  report("a shutdown kills the run's group outright", groupGone, `pgid ${pid}`);
  await until(() => runs.get(runId)?.exit !== null, 2_000);
  check(
    "and logs no command_exit for it",
    eventsOf("s_run").some((event) => event.type === "command_exit" && event.runId === runId),
    false,
  );
}

await new Promise<void>((resolve) => {
  (server as unknown as Server).closeAllConnections();
  server.close(() => resolve());
});
