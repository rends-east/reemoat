import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { TeamClaimedRun, TeamMachineMessage } from "@reemoat/protocol";

import { MemoryEventStore, type SessionEvent } from "../src/events.js";
import { SessionRegistry } from "../src/registry.js";
import { FinishedRuns } from "../src/team/finished.js";
import { Folders } from "../src/team/folders.js";
import { failureReason } from "../src/team/reasons.js";
import { Said } from "../src/team/events.js";
import { TeamRunner, type TeamRunnerOptions } from "../src/team/runner.js";
import { watchdogFromEnv } from "../src/team/watchdog.js";
import { check } from "./daemoncheck.env.js";
import { fakeRuntime } from "./fakecli.runtime.js";
import { tmp } from "./tmp.js";

process.stdout.write("\nhow a team run ends\n");

const why = (text: string, error?: unknown, stopReason?: string): string => failureReason({ text, error, ...(stopReason === undefined ? {} : { stopReason }) });
const words: [string, string][] = [
  ["403 Your current subscription does not have access to Kimi Code right now. Upgrade your plan to continue.", "provider_auth"],
  ["Not logged in · Please run /login", "provider_auth"],
  ["API Error: 401 token expired", "provider_auth"],
  ["API Error: Connection error.", "provider_network"],
  ["read ECONNRESET", "provider_network"],
  ["TypeError: fetch failed", "provider_network"],
  ["prompt is too long: 214000 tokens > 200000 maximum", "context_overflow"],
  ["HTTP 429: usage limit reached, resets at 5pm", "provider_quota"],
  ["API Error: 529 overloaded_error", "provider_overloaded"],
  ["HTTP 429 Too Many Requests", "provider_overloaded"],
  ["The model `gpt-9` does not exist or you do not have access to it", "model_unavailable"],
  ["something broke on line 429 of the file", "agent_error"],
  ["", "agent_error"],
];
check("what a provider says is read for the reason", words.map(([text]) => why(text)), words.map(([, reason]) => reason));
check("a kind the adapter names stands above the words", [why("no idea", { data: { errorKind: "billing_error" } }), why("no idea", { data: { codexErrorInfo: { responseStreamDisconnected: { httpStatusCode: null } } } })], ["provider_quota", "provider_network"]);
check("a refused connection is its status's failure", why("x", { data: { codexErrorInfo: { httpConnectionFailed: { httpStatusCode: 401 } } } }), "provider_auth");
check("a rate limit that names the plan's limit is the quota", [why("slow down", { data: { errorKind: "rate_limit" } }), why("usage limit reached", { data: { errorKind: "rate_limit" } })], ["provider_overloaded", "provider_quota"]);
check("too many steps is said by the stop reason", why("", undefined, "max_turn_requests"), "iteration_limit");
check("a kind that is a name of every object is no kind", why("x", { data: { errorKind: "constructor" } }), "agent_error");

const wordsOf = (...told: (string | { tool: string; parent?: string; type?: string } | { thought: string })[]): string => {
  const said = new Said();
  told.forEach((one, at) =>
    said.add(
      (typeof one === "string"
        ? { type: "text", role: "agent", thought: false, text: one, messageId: `m${at}` }
        : "thought" in one
          ? { type: "text", role: "agent", thought: true, text: one.thought, messageId: `m${at}` }
          : { type: one.type ?? "tool_call", toolCallId: one.tool, title: "x", kind: "other", status: "pending", locations: [], rawInput: null, parentToolCallId: one.parent ?? null }) as unknown as SessionEvent,
    ),
  );
  return said.final;
};
check("the words of a run are those after its last tool", wordsOf("I look at the code.", { tool: "a" }, "One more check.", { tool: "b" }, "It is done.", "Two files changed."), "It is done.\n\nTwo files changed.");
check("where it ends on a tool, the last it said before", [wordsOf("Looking.", { tool: "a" }, "It is done.", { tool: "b" }, { tool: "c" }), wordsOf({ tool: "a" }, { thought: "hm" })], ["It is done.", ""]);
check("a subagent's tool and an update cut nothing", wordsOf("Look", { tool: "a" }, "It is ", { tool: "s", parent: "a" }, "done", { tool: "a", type: "tool_call_update" }, "."), "It is \n\ndone\n\n.");
check("with no tool at all, everything", wordsOf("One.", "Two."), "One.\n\nTwo.");

const HOUR = 3_600_000;
const refusesTo = (env: Record<string, string>): boolean => {
  try {
    watchdogFromEnv(env);
    return false;
  } catch {
    // The refusal asked for.
    return true;
  }
};
check(
  "the limit of silence is two hours, a tool's the same unless named, and 0 is none",
  [watchdogFromEnv({}), watchdogFromEnv({ REEMOAT_AGENT_IDLE_WATCHDOG: "1h30m" }), watchdogFromEnv({ REEMOAT_AGENT_IDLE_WATCHDOG: "0", REEMOAT_AGENT_TOOL_WATCHDOG: "5m" })],
  [{ idleMs: 2 * HOUR, toolMs: 2 * HOUR }, { idleMs: 1.5 * HOUR, toolMs: 1.5 * HOUR }, { idleMs: 0, toolMs: 300_000 }],
);
check("a duration nobody can read stops the daemon", [refusesTo({ REEMOAT_AGENT_IDLE_WATCHDOG: "2 hours" }), refusesTo({ REEMOAT_AGENT_IDLE_WATCHDOG: "-1h" })], [true, true]);

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
async function until<T>(read: () => T | null | undefined | false, ms = 15_000): Promise<T | null> {
  for (const end = Date.now() + ms; Date.now() < end; await pause(20)) {
    const value = read();
    if (value) return value;
  }
  return null;
}
const working = (registry: SessionRegistry): number => registry.list().filter((one) => !one.terminal).length;
const cwd = tmp("daemoncheck-endings-cwd-");
const claimed = (run: string, prompt: string, more: Partial<TeamClaimedRun> = {}): TeamClaimedRun => ({
  run,
  attempt: 1,
  prompt,
  cwd,
  mode: "in_place",
  harness: "claude",
  instructions: "",
  resume: null,
  token: "rt_endings_token",
  workspace: "w_1",
  task: { id: "t_1", number: 1, title: "a task" },
  agent: { id: "g_1", name: "helper" },
  ...more,
});

type Finished = Extract<TeamMachineMessage, { type: "run_finished" }>;
const copies = tmp("daemoncheck-endings-copies-");
const warned: string[] = [];
const registries: SessionRegistry[] = [];
/** A daemon's runner, and a server that answers each message by `answer`. */
function daemon(options: Partial<TeamRunnerOptions> = {}, runtime = fakeRuntime()) {
  const registry = new SessionRegistry(new MemoryEventStore(), null, { worktreeRoot: tmp("daemoncheck-endings-wt-"), branchPrefix: "reemoat", defaultMode: "never" }, runtime, null);
  registries.push(registry);
  const runner = new TeamRunner({ registry, folders: Folders.open({ root: copies }), onWarning: (detail) => void warned.push(detail), ...options });
  const heard: TeamMachineMessage[] = [];
  /** Sends what is due; `refuse` answers each kind, and null leaves it with no answer. */
  const pump = (refuse: (message: TeamMachineMessage) => "no" | null | undefined = () => undefined): void => {
    for (const message of runner.outbox()) {
      heard.push(message);
      const said = refuse(message);
      if (!("id" in message) || said === null) continue;
      if (said === "no") runner.ack(message.id, "refused" as never);
      else runner.ack(message.id);
    }
  };
  const finish = (run: string): Finished | undefined => heard.find((one): one is Finished => one.type === "run_finished" && one.run === run);
  return { registry, runner, heard, pump, finish };
}

const live = daemon();
const ended = async (run: string, prompt: string): Promise<string | undefined> => {
  live.runner.take(claimed(run, prompt));
  await until(() => (live.pump(), live.finish(run)));
  return live.finish(run)?.error?.code;
};
check(
  "a run's failure reaches the server by its reason",
  [await ended("r_auth", "fake:rejected:authentication_failed"), await ended("r_over", "fake:rejected:overloaded"), await ended("r_steps", "fake:steps"), await ended("r_crash", "fake:crash")],
  ["provider_auth", "provider_overloaded", "iteration_limit", "agent_exited"],
);
{
  // The connection closes first and the exit is recorded later: made wide here, since a fast machine hides it.
  const slow = fakeRuntime();
  const alive = slow.alive.bind(slow);
  slow.alive = async (handle) => (await pause(1_200), alive(handle));
  const late = daemon({}, slow);
  for (const run of ["r_late", "r_gone"]) late.runner.take(claimed(run, run === "r_late" ? "fake:crash" : "fake:vanish"));
  await until(() => (late.pump(), late.finish("r_late") && late.finish("r_gone")));
  check("an agent that died is told so, however long its exit takes to be known", ["r_late", "r_gone"].map((run) => late.finish(run)?.error?.code), ["agent_exited", "agent_exited"]);
  late.runner.take(claimed("r_alive", "fake:rejected:nothing_known"));
  await until(() => (late.pump(), late.finish("r_alive")));
  check("while one that only failed its turn is still the agent's own error", late.finish("r_alive")?.error?.code, "agent_error");
}
live.runner.take(claimed("r_words", "say: usage limit reached, prompt is too long"));
await until(() => (live.pump(), live.finish("r_words")));
check("an answer that only speaks of a failure is none", [live.finish("r_words")?.outcome, live.finish("r_words")?.error], ["succeeded", null]);

// Told again after the daemon died with it.
const root = tmp("daemoncheck-endings-finished-");
const kept = (server = "https://team.example.com"): FinishedRuns => FinishedRuns.open({ root, server, warn: (detail) => void warned.push(detail) });
const files = (): string[] => readdirSync(root, { recursive: true }).map(String).filter((name) => name.endsWith(".json"));
const first = daemon({ finished: kept() });
first.runner.take(claimed("r_kept", "fake:env:HOME"));
await until(() => files().length === 1);
const path = join(root, files()[0] ?? "");
check("a finished run is on the disk before it is told, for its owner alone", [first.finish("r_kept"), statSync(path).mode & 0o777], [undefined, 0o600]);
check("and its token is not in it", readFileSync(path, "utf8").includes("rt_endings_token"), false);
check("another server's daemon does not see it", daemon({ finished: kept("https://other.example.com") }).runner.holding(), []);
const second = daemon({ finished: kept() });
check("the next daemon holds it", second.runner.holding(), [{ run: "r_kept", attempt: 1 }]);
second.pump((message) => (message.type === "run_finished" ? null : undefined));
await until(() => (second.pump((message) => (message.type === "run_finished" ? null : undefined)), second.finish("r_kept")));
check("tells all of it in turn: that it started, what happened, how it ended", [...new Set(second.heard.map((one) => one.type))], ["run_started", "run_events", "run_finished"]);
check("with nothing run again", [second.finish("r_kept")?.outcome, second.registry.list().length], ["succeeded", 0]);
check("not answered, it is still on the disk", files().length, 1);
second.runner.unsent();
second.pump();
check("answered, it is gone from there", [files(), second.runner.holding()], [[], []]);

writeFileSync(join(root, readdirSync(root)[0] ?? "", "broken.json"), "{ not json");
const spoken = warned.length;
check("a file that is not whole is left, and spoken of", [daemon({ finished: kept() }).runner.holding(), files().length, warned.slice(spoken).some((line) => line.includes("broken.json"))], [[], 1, true]);

// Refused for good.
let clock = 1_000_000;
const third = daemon({ finished: kept(), clock: () => clock });
const refuseFinish = (message: TeamMachineMessage): "no" | undefined => (message.type === "run_finished" ? "no" : undefined);
third.runner.take(claimed("r_no", "fake:where"));
await until(() => (third.pump(refuseFinish), third.finish("r_no")));
const told = (): number => third.heard.filter((one) => one.type === "run_finished").length;
third.pump(refuseFinish);
check("a refused finish is not said again at once", told(), 1);
clock += 60_000;
third.pump(refuseFinish);
clock += 60_000;
third.pump(refuseFinish);
check("nor given up after three within ten minutes", [told(), third.runner.holding().length], [3, 1]);
clock += 10 * 60_000;
third.pump(refuseFinish);
third.pump(refuseFinish);
const last = third.heard.at(-1) as Finished;
check("after ten it is put aside, and the server is told once that it failed", [last.outcome, last.error?.code, files().some((name) => name.includes("aside")), third.runner.holding()], ["failed", "agent_error", true, []]);
check("which the next daemon does not take up", daemon({ finished: kept() }).runner.holding(), []);

// Silence.
let wall = 0;
let mono = 0;
const quiet = daemon({ clock: () => wall, monotonic: () => mono, watchdog: { idleMs: 60_000, toolMs: 300_000 } });
quiet.runner.take(claimed("r_silent", "fake:silent"));
await until(() => (quiet.pump(), quiet.heard.some((one) => one.type === "run_started")));
await pause(700);
wall += 8 * HOUR;
await pause(1_200);
quiet.pump();
check("the time a computer slept is not silence", quiet.finish("r_silent"), undefined);
wall += 61_000;
mono += 61_000;
await until(() => (quiet.pump(), quiet.finish("r_silent")));
check("an agent silent too long is stopped, by that name", [quiet.finish("r_silent")?.outcome, quiet.finish("r_silent")?.error?.code], ["failed", "idle_watchdog"]);
check("and is gone", (await until(() => working(quiet.registry) === 0)) === true, true);
const step = async (ms: number): Promise<void> => {
  wall += ms;
  mono += ms;
  await pause(1_200);
  quiet.pump();
};
quiet.runner.take(claimed("r_tool", "fake:tooling"));
await until(() => (quiet.pump(), quiet.heard.some((one) => one.type === "run_events" && one.run === "r_tool")));
await step(200_000);
check("while a tool of it runs it may be silent longer", quiet.finish("r_tool"), undefined);
await step(101_000);
await until(() => (quiet.pump(), quiet.finish("r_tool")), 3_000);
check("and that has its end as well", quiet.finish("r_tool")?.error?.code, "idle_watchdog");

// An adapter that answers the words sent into its turn and never says the turn is over.
process.env["FAKECLI_STEERS"] = "1";
const deaf = daemon({ clock: () => wall, monotonic: () => mono, watchdog: { idleMs: 10 * HOUR, toolMs: 10 * HOUR } });
const pass = async (ms: number): Promise<void> => {
  wall += ms;
  mono += ms;
  await pause(1_200);
  deaf.pump();
};
for (const run of ["r_deaf", "r_plain"]) deaf.runner.take(claimed(run, "fake:deaf", { cwd: tmp("daemoncheck-endings-deaf-") }));
await until(() => (deaf.pump(), ["r_deaf", "r_plain"].every((run) => deaf.heard.some((one) => one.type === "run_events" && one.run === run && JSON.stringify(one).includes("WORKING")))));
check("a person's words go into a turn under way", await deaf.runner.say("r_deaf", 1, "MORE"), "delivered");
await pass(60_000);
check("a minute of silence after them does not end it", deaf.finish("r_deaf"), undefined);
await pass(61_000);
await until(() => (deaf.pump(), deaf.finish("r_deaf")), 3_000);
check("two do, and what it answered is its answer", [deaf.finish("r_deaf")?.outcome, deaf.finish("r_deaf")?.text?.includes("HEARD MORE")], ["succeeded", true]);
check("a turn nobody spoke into is left alone", deaf.finish("r_plain"), undefined);
deaf.runner.cancel("r_plain");
await until(() => (deaf.pump(), deaf.finish("r_plain")), 3_000);
delete process.env["FAKECLI_STEERS"];

// Folders left behind.
const git = (dir: string, ...args: string[]): string => execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@example.com", ...args], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const repo = tmp("daemoncheck-endings-repo-");
git(repo, "init", "-q", "-b", "main");
writeFileSync(join(repo, "a"), "a");
git(repo, "add", "-A");
git(repo, "commit", "-qm", "first");
const lost = claimed("r_lost", "fake:writehold:work.txt", { cwd: repo, mode: "worktree" as TeamClaimedRun["mode"] });
check("no folder is kept where none failed", await live.runner.keptCopies(), []);
live.runner.take(lost);
await until(() => (live.pump(), live.heard.some((one) => one.type === "run_events" && one.run === "r_lost")));
check("a folder a run works in is not among them", await live.runner.keptCopies(), []);
const dir = live.registry.list().find((one) => !one.terminal)?.cwd ?? "/none";
git(dir, "checkout", "-q", "--detach");
git(dir, "add", "-A");
git(dir, "commit", "-qm", "off the branch");
live.runner.cancel("r_lost");
await until(() => (live.pump(), live.finish("r_lost")));
const [copy, ...others] = await live.runner.keptCopies();
check("one that could not be handed over is told, with whose it is and why", [others.length, copy?.run, copy?.task, copy?.branch.startsWith("agent/"), (copy?.bytes ?? 0) > 0, Math.abs(Date.now() - (copy?.since ?? 0)) < 60_000, (copy?.why ?? "").length > 0], [0, "r_lost", "1", true, true, true, true]);
check("a name that is not one of them removes nothing", [await live.runner.removeKept("../.."), await live.runner.removeKept("0000000000000000"), existsSync(dir)], ["not_found", "not_found", true]);
const visitor = await live.registry.create({ agent: "claude", cwd: dir });
check("nor while a session is open in it", [await live.runner.removeKept(copy!.name), existsSync(dir)], ["in_use", true]);
await visitor.stop("parked");
await until(() => working(live.registry) === 0);
check("asked for, it goes, from git too", [await live.runner.removeKept(copy!.name), existsSync(dir), git(repo, "worktree", "list").split("\n").length, await live.runner.keptCopies()], ["removed", false, 1, []]);

for (const registry of registries) await registry.shutdown();
