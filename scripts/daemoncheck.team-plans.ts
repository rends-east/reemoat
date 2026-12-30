import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

import { parseMachineMessage, type TeamPlan } from "@reemoat/protocol";
import { WebSocketServer } from "ws";

import { MemoryEventStore } from "../src/events.js";
import { SessionRegistry } from "../src/registry.js";
import type { AgentAvailability } from "../src/runtime/types.js";
import { Disk } from "../src/team/disk.js";
import { Folders } from "../src/team/folders.js";
import { TeamLink } from "../src/team/link.js";
import { askPlan, claudeReading, codexReading, Plans } from "../src/team/plans.js";
import { TeamRunner } from "../src/team/runner.js";
import { check } from "./daemoncheck.env.js";
import { fakeRuntime } from "./fakecli.runtime.js";
import { tmp } from "./tmp.js";

process.stdout.write("\nwhat is left of each program's plan\n");

const dir = tmp("daemoncheck-plans-");
const fake = join(dir, "program.mjs");
const log = join(dir, "asked.log");
writeFileSync(
  fake,
  `#!${process.execPath}
import { appendFileSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
const mode = process.env.FAKE_MODE ?? "";
const codex = process.argv.includes("app-server");
appendFileSync(${JSON.stringify(log)}, JSON.stringify({ pid: process.pid, args: process.argv.slice(2) }) + "\\n");
if (mode === "die") process.exit(1);
const say = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
let used = 11;
createInterface({ input: process.stdin }).on("line", (line) => {
  if (mode === "hang") return;
  const asked = JSON.parse(line);
  process.stdout.write("not the protocol\\n");
  if (!codex) return say({ type: "control_response", response: { request_id: asked.request_id, response: { subscription_type: "max", rate_limits_available: true, email: "someone@example.com", rate_limits: { limits: [
    { kind: "session", percent: used, percent_precise: 10.5, resets_at: "2030-01-01T00:00:00Z", severity: "normal", scope: null },
    { kind: "weekly_scoped", percent: 80, resets_at: null, severity: "warning", scope: { model: { display_name: "Fable" } } },
    { kind: "a_new_one", percent: 1 } ] } } } });
  if (asked.method === "initialize") return say({ id: asked.id, result: { userAgent: "x" } });
  if (asked.method === "account/rateLimits/read") say({ id: asked.id, result: { accountId: "acc", rateLimits: { limitId: "codex", planType: "plus", primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: 1900000000 }, secondary: { usedPercent: 40, windowDurationMins: 10080, resetsAt: null }, credits: { hasCredits: true, unlimited: false, balance: "12" } } } });
});
`,
);
chmodSync(fake, 0o755);
const asked = (): { pid: number; args: string[] }[] => {
  try {
    return readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { pid: number; args: string[] });
  } catch {
    // Nothing has been started yet.
    return [];
  }
};
const gone = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return false;
  } catch {
    // No such process.
    return true;
  }
};
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
async function until(ask: () => boolean, ms = 15_000): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await pause(20)) if (ask()) return true;
  return false;
}

const launch = (env: Record<string, string> = {}): { command: string; env: NodeJS.ProcessEnv } => ({ command: fake, env: { PATH: process.env["PATH"], ...env } });
const never = new AbortController().signal;
const claude = await askPlan("claude", launch(), never);
check("claude is asked over its own input, and nothing of the account is kept", claude, {
  plan: "max",
  windows: [
    { kind: "session", model: null, usedPercent: 10.5, minutes: 300, resetsAt: Date.parse("2030-01-01T00:00:00Z"), status: "allowed" },
    { kind: "weekly", model: "Fable", usedPercent: 80, minutes: 10080, resetsAt: null, status: "warning" },
  ],
  credits: null,
});
check("with no session kept and no settings read", ["--no-session-persistence", "--strict-mcp-config", "--setting-sources"].every((flag) => asked()[0]?.args.includes(flag)), true);
check("codex over its app server", await askPlan("codex", launch(), never), {
  plan: "plus",
  windows: [
    { kind: "session", model: null, usedPercent: 100, minutes: 300, resetsAt: 1_900_000_000_000, status: "rejected" },
    { kind: "weekly", model: null, usedPercent: 40, minutes: 10080, resetsAt: null, status: null },
  ],
  credits: { unlimited: false, balance: "12" },
});
const started = asked().length;
check("with a provider's key, and for a program with no plan, nothing is started", [await askPlan("claude", launch({ ANTHROPIC_API_KEY: "k" }), never), await askPlan("codex", launch({ CODEX_API_KEY: "k" }), never), await askPlan("kimi", launch(), never), asked().length], [null, null, null, started]);
check("one that leaves or is not there says nothing", [await askPlan("claude", launch({ FAKE_MODE: "die" }), never), await askPlan("claude", { command: join(dir, "none"), env: {} }, never)], [null, null]);
check("one that does not answer is given up on", await askPlan("claude", launch({ FAKE_MODE: "hang" }), never, 1_000), null);
check("and every one of them is gone", await until(() => asked().every((one) => gone(one.pid))), true);
check("an answer with no plan in it is none", [claudeReading({ rate_limits_available: false, rate_limits: null }), codexReading(undefined)], [null, null]);
check("without the list, the named windows are read", claudeReading({ rate_limits: { five_hour: { utilization: 11, resets_at: null }, seven_day_opus: { utilization: 2, resets_at: null }, seven_day_sonnet: null } })?.windows.map((one) => [one.kind, one.model, one.usedPercent]), [["session", null, 11], ["weekly", "Opus", 2]]);

const runtime = fakeRuntime();
const offer = (id: string, loggedIn: boolean | null, available = true): AgentAvailability => ({ id, displayName: id, available, installable: false, loggedIn, hint: null, lastStartRefusal: null });
let offered = [offer("claude", true), offer("codex", false), offer("kimi", true)];
runtime.availability = async () => offered;
runtime.cliLaunch = async () => launch();
const questions: string[] = [];
let percent = 1;
const plans = Plans.start({
  runtime,
  firstMs: 30,
  everyMs: 100_000,
  gapMs: 1_200,
  ask: async (harness) => {
    questions.push(harness);
    return { plan: null, windows: [{ kind: "session", model: null, usedPercent: percent, minutes: 300, resetsAt: null, status: null }], credits: null };
  },
});
const registry = new SessionRegistry(new MemoryEventStore(), null, { worktreeRoot: tmp("daemoncheck-plans-wt-"), branchPrefix: "reemoat", defaultMode: "never" }, runtime, null);
plans.watch(registry);

const told: TeamPlan[] = [];
let claims = 0;
const GIB = 1024 ** 3;
let free = 500 * GIB;
const disk = Disk.start({ paths: ["/a"], space: () => ({ free, total: 1000 * GIB }) });
const sockets = new WebSocketServer({ noServer: true });
const server = createServer();
server.on("upgrade", (request, raw, head) =>
  sockets.handleUpgrade(request, raw, head, (opened) => {
    opened.on("message", (data: Buffer) => {
      const parsed = parseMachineMessage(data.toString());
      if (!parsed.ok) return;
      if (parsed.message.type === "hello") opened.send(JSON.stringify({ type: "welcome", protocol: 1, machine: "m_1", owner: "u_1" }));
      if (parsed.message.type === "claim") {
        claims += 1;
        opened.send(JSON.stringify({ type: "claimed", id: parsed.message.id, runs: [] }));
      }
      if (parsed.message.type === "plans") told.push(...parsed.message.snapshots);
    });
  }),
);
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
const runner = new TeamRunner({ registry, folders: Folders.open({ root: tmp("daemoncheck-plans-copies-") }) });
const link = TeamLink.start({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, key: "k", version: "0", local: { host: "127.0.0.1", port: 1 }, runner, plans, disk });

check("asked once the link is up, and told", [await until(() => told.length === 1), questions, told[0]?.harness], [true, ["claude"], "claude"]);
await pause(1_300);
plans.turnEnded("claude");
await until(() => questions.length === 2);
await pause(100);
check("asked again after a turn, and the same answer is not said twice", [questions.length, told.length], [2, 1]);
percent = 2;
plans.turnEnded("claude");
plans.turnEnded("claude");
await pause(200);
check("not more often than the gap allows", questions.length, 2);
check("then once, and what changed is said", [await until(() => told.length === 2), questions.length, told[1]?.windows[0]?.usedPercent], [true, 3, 2]);
offered = [offer("claude", true), offer("codex", null), offer("grok", true)];
plans.agentsChanged();
check("a program that appears is asked too", await until(() => told.some((one) => one.harness === "codex")), true);
// Asking for work looks at the disk, so a look that asks for work would never end.
check("a machine with nothing to do does not go on asking for work", claims < 5, true);
free = GIB;
disk.look();
const sofar = claims;
free = 500 * GIB;
disk.look();
check("one whose disk has room again asks at once", await until(() => claims > sofar, 1_000), true);
const before = questions.length;
await link.close();
disk.close();
plans.turnEnded("claude");
plans.agentsChanged();
await pause(100);
check("with the link down nothing is asked", questions.length, before);
plans.close();
await registry.shutdown();
await new Promise<void>((resolve) => server.close(() => resolve()));
