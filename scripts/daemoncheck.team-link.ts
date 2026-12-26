import { spawn } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { parseMachineMessage, type TeamClaimedRun, type TeamMachineMessage } from "@reemoat/protocol";
import { WebSocketServer, type WebSocket } from "ws";

import { MemoryEventStore } from "../src/events.js";
import { PeerHub } from "../src/peers/hub.js";
import { PeerMcpEndpoint } from "../src/peers/mcp.js";
import { SessionRegistry } from "../src/registry.js";
import { openStores } from "../src/store/sqlite.js";
import { TaskDesk } from "../src/tasks/desk.js";
import { MemoryTaskStore } from "../src/tasks/store.js";
import { BOARD_APPLY_TOOL, TASK_TOOLS } from "../src/tasks/tools.js";
import { TeamLink } from "../src/team/link.js";
import { Folders } from "../src/team/folders.js";
import { TeamRunner } from "../src/team/runner.js";
import { TeamDesk, teamTools } from "../src/team/tools.js";
import { check } from "./daemoncheck.env.js";
import { fakeRuntime } from "./fakecli.runtime.js";
import { tmp } from "./tmp.js";

process.stdout.write("\nthe link to a team server\n");

const heard: TeamMachineMessage[] = [];
const queued: TeamClaimedRun[] = [];
let dials = 0;
let socket: WebSocket | null = null;
let onStarted: (run: string, attempt: number) => void = () => {};

const sockets = new WebSocketServer({ noServer: true });
const server = createServer();
server.on("upgrade", (request, raw, head) =>
  sockets.handleUpgrade(request, raw, head, (opened) => {
    dials += 1;
    socket = opened;
    opened.on("message", (data: Buffer) => {
      const parsed = parseMachineMessage(data.toString());
      if (!parsed.ok) return;
      const message = parsed.message;
      heard.push(message);
      if (message.type === "agents") return;
      if (message.type === "hello") return opened.send(JSON.stringify({ type: "welcome", protocol: 1, machine: "m_1", owner: "u_1" }));
      if (message.type === "claim") return opened.send(JSON.stringify({ type: "claimed", id: message.id, runs: queued.splice(0, message.max) }));
      if (message.type === "run_started") onStarted(message.run, message.attempt);
      opened.send(JSON.stringify({ type: "ack", id: message.id }));
    });
  }),
);
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
async function until<T>(read: () => T | null | undefined | false, ms = 15_000): Promise<T | null> {
  for (const end = Date.now() + ms; Date.now() < end; await pause(20)) {
    const value = read();
    if (value) return value;
  }
  return null;
}

const runtime = fakeRuntime();
const registry = new SessionRegistry(new MemoryEventStore(), null, { worktreeRoot: tmp("daemoncheck-team-wt-"), branchPrefix: "reemoat", defaultMode: "never" }, runtime, null);
const runner = new TeamRunner({ registry, folders: Folders.open({ root: tmp("daemoncheck-team-copies-") }) });
const options = { key: "k", version: "0.0.0", local: { host: "127.0.0.1", port: 1 }, runner, reconnectMinMs: 20 };

check("with no team server named nothing is started", [TeamLink.fromEnv({}, options), TeamLink.fromEnv({ REEMOAT_TEAM_URL: "  " }, options), dials], [null, null, 0]);

let localOnly = true;
const link = TeamLink.fromEnv({ REEMOAT_TEAM_URL: url }, { ...options, localOnly: () => localOnly }) as TeamLink;
await pause(200);
check("a machine kept to its own computer does not dial", [dials, link.connected], [0, false]);
localOnly = false;
link.reconsider();
check("opened again, it links", (await until(() => link.connected)) !== null, true);
const greeting = await until(() => heard.find((one) => one.type === "hello"));
check("and says it can run a chat", greeting?.type === "hello" && greeting.chats, true);

const said = (): string[][] => heard.flatMap((one) => (one.type === "agents" ? [one.harnesses.map((harness) => harness.id)] : []));
runtime.forgetAvailability();
await pause(300);
check("looked again and found the same, nothing is said", said(), []);
const listed = runtime.availability.bind(runtime);
runtime.availability = async () => [...(await listed()), { id: "late", displayName: "Late", available: true, installable: false, loggedIn: true, hint: null, lastStartRefusal: null }];
runtime.forgetAvailability();
check("an agent installed since is said, with no new connection", [(await until(() => said().at(-1)))?.includes("late"), dials], [true, 1]);
runtime.availability = listed;
runtime.forgetAvailability();
check("and one removed", [(await until(() => said().length === 2 && said().at(-1)))?.includes("late"), dials], [false, 1]);

const cwd = tmp("daemoncheck-team-cwd-");
const claimed = (run: string, attempt: number, prompt: string): TeamClaimedRun => ({
  run,
  attempt,
  prompt,
  cwd,
  mode: "in_place",
  harness: "claude",
  instructions: "",
  resume: null,
  token: "rt_unused",
  workspace: "w_1",
  task: { id: "t_1", number: 1, title: "a task" },
  agent: { id: "g_1", name: "helper" },
});
const hand = (run: TeamClaimedRun): void => {
  queued.push(run);
  socket?.send(JSON.stringify({ type: "work" }));
};
const working = (): number => registry.list().filter((one) => !one.terminal).length;
const of = <K extends TeamMachineMessage["type"]>(type: K): Extract<TeamMachineMessage, { type: K }>[] =>
  heard.filter((one): one is Extract<TeamMachineMessage, { type: K }> => one.type === type);

hand(claimed("r_quiet", 1, "fake:silent"));
await until(() => of("run_started").some((one) => one.run === "r_quiet"));
localOnly = true;
link.reconsider();
check("kept to itself again, the link is gone at once", link.connected, false);
const before = dials;
await pause(300);
check("and is not dialled while that stands", dials, before);
check("while the agent it was running carries on", working(), 1);
localOnly = false;
link.reconsider();
await until(() => link.connected);
check("linked again, the run is still held", of("hello").at(-1)?.holding, [{ run: "r_quiet", attempt: 1 }]);
socket!.send(JSON.stringify({ type: "cancel", run: "r_quiet" }));
await until(() => of("run_finished").some((one) => one.run === "r_quiet") && working() === 0);

// codex's tokens were once withheld; its adapter now sums a turn's requests (patches/).
hand({ ...claimed("r_spend", 1, "fake:spend"), harness: "codex" });
await until(() => of("run_finished").some((one) => one.run === "r_spend"), 20_000);
check("a codex run says what it used, by model, like any other", of("run_finished").find((one) => one.run === "r_spend")?.usage, {
  models: [{ model: "fake-large", input: 20, output: 10, cacheRead: 6, cacheWrite: 0 }],
  costUsd: null,
});
await until(() => working() === 0);

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    // ESRCH: gone.
    return false;
  }
};
const pidFile = join(tmp("daemoncheck-team-pids-"), "pids");
hand(claimed("r_twice", 1, `fake:stubborn:${pidFile}`));
const pids = await until(() => {
  try {
    const read = readFileSync(pidFile, "utf8").trim().split("\n").map(Number);
    return read.length === 2 ? read : null;
  } catch {
    // Not written yet.
    return null;
  }
});
let oldAtStart: boolean[] | null = null;
onStarted = (run, attempt) => {
  if (run === "r_twice" && attempt === 2) oldAtStart = (pids ?? []).map(alive);
};
hand(claimed("r_twice", 2, "again"));
await until(() => of("run_finished").some((one) => one.run === "r_twice"), 20_000);
check("a later attempt starts only once the earlier agent and its child are gone", oldAtStart, [false, false]);
check(
  "and only the later attempt is reported",
  of("run_finished").filter((one) => one.run === "r_twice").map((one) => [one.attempt, one.outcome]),
  [[2, "succeeded"]],
);

runner.take(claimed("r_same", 2, "fake:silent"));
runner.take(claimed("r_same", 2, "fake:silent"));
runner.take(claimed("r_same", 1, "fake:silent"));
await until(() => of("run_started").some((one) => one.run === "r_same"));
await pause(200);
check("the same attempt or an older one handed out again starts nothing", [working(), of("run_started").filter((one) => one.run === "r_same").length], [1, 1]);
runner.cancel("r_same");
await until(() => working() === 0);

await link.close();
await registry.shutdown();

const stores = openStores({ path: ":memory:", instanceId: "i_team_link" });
const tools: { registry: SessionRegistry; endpoint: PeerMcpEndpoint; bearer: Map<string, string> }[] = [];
/** A daemon over one store, its own MCP server injected as scripts/daemon.ts injects it, each launch's bearer kept. */
const boot = async (): Promise<(typeof tools)[number]> => {
  const made = new SessionRegistry(new MemoryEventStore(), stores.sessions, { worktreeRoot: tmp("daemoncheck-team-wt-"), branchPrefix: "reemoat", defaultMode: "never" }, fakeRuntime(), null);
  const hub = new PeerHub({ registry: made, enabled: true, machineId: "m_self" });
  hub.serveTasks();
  hub.serveTeam();
  const endpoint = await PeerMcpEndpoint.listen(hub, new TaskDesk({ registry: made, store: new MemoryTaskStore(), peers: hub }), TeamDesk.open({ url, files: tmp("daemoncheck-team-files-") }));
  hub.setEndpoint(endpoint.url);
  const bearer = new Map<string, string>();
  made.setPeerMcpServers((id, capabilities, launch) => {
    const servers = hub.mcpServersFor(id, capabilities, launch);
    for (const server of servers) if ("headers" in server) bearer.set(id, server.headers[0]!.value);
    return servers;
  });
  const one = { registry: made, endpoint, bearer };
  tools.push(one);
  return one;
};
/** What the session's agent is offered: its tool names and the instructions that come with them. */
const offered = async (one: (typeof tools)[number], id: string): Promise<{ tools: string[]; instructions: string }> => {
  const rpc = async (method: string): Promise<any> => {
    const answer = await fetch(one.endpoint.url, {
      method: "POST",
      headers: { authorization: one.bearer.get(id) ?? "", "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: {} }),
    });
    return ((await answer.json()) as { result?: unknown }).result;
  };
  return { tools: (await rpc("tools/list")).tools.map((tool: { name: string }) => tool.name), instructions: (await rpc("initialize")).instructions };
};
const boardNames = new Set([...TASK_TOOLS, BOARD_APPLY_TOOL].map((tool) => tool.name));
const notTheirs = new Set([...boardNames, "list_agents", "send_message"]);
/** The team session's tools against an ordinary one's: no board and no messaging, the team's own added, and no words about the board. */
const boardOf = async (one: (typeof tools)[number], id: string, ordinary: string[]): Promise<unknown> => {
  const got = await offered(one, id);
  const expected = [...ordinary.filter((name) => !notTheirs.has(name)), ...teamTools(false).map((tool) => tool["name"] as string)];
  return [got.tools.join() === expected.join(), got.tools.includes("send_message"), /\btask_update|board|send_message/.test(got.instructions)];
};

const first = await boot();
const team = await first.registry.create({ agent: "claude", cwd, teamRun: true });
const own = await first.registry.create({ agent: "claude", cwd });
const ordinary = (await offered(first, own.id)).tools;
check("an ordinary session keeps the board's tools", ordinary.includes("task_update"), true);
check("a team run's session is offered what another is, less this machine's board and messaging", await boardOf(first, team.id, ordinary), [true, false, false]);
await team.stop("parked");
await team.resume();
check("resumed, it is still offered none of them", await boardOf(first, team.id, ordinary), [true, false, false]);
await first.registry.shutdown();
const second = await boot();
second.registry.restore();
const back = second.registry.get(team.id)!;
await back.resume();
check("nor after a restart of the daemon", await boardOf(second, team.id, ordinary), [true, false, false]);
for (const one of tools) await one.endpoint.close();
await second.registry.shutdown();
stores.close();

// The real daemon, enrolled where there is no relay: the team link needs the enrolled key alone.
const dials0 = dials;
const keys: (string | undefined)[] = [];
server.on("upgrade", (request) => keys.push(request.headers.authorization));
const { publicKey } = generateKeyPairSync("ed25519");
server.on("request", (request, response) => {
  if (request.url !== "/v1/enroll") return void response.writeHead(404).end();
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify({ machineId: "m_bare", issuer: "bare", keys: [{ kid: "k1", jwk: publicKey.export({ format: "jwk" }) }], tunnelKey: "tk_bare", relay: null }));
});
const home = tmp("daemoncheck-team-home-");
const daemon = spawn(process.execPath, ["--import", "tsx", fileURLToPath(new URL("./daemon.ts", import.meta.url))], {
  cwd: fileURLToPath(new URL("..", import.meta.url)),
  env: { PATH: "/usr/bin:/bin", HOME: home, REEMOAT_HOME: join(home, ".reemoat"), REEMOAT_ROOTS: home, REEMOAT_PORT: "0", REEMOAT_AUTH: "signed", REEMOAT_CONTROL_PLANE: url, REEMOAT_ENROLL_CODE: "ec_bare", REEMOAT_TEAM_URL: url, REEMOAT_PLUGINS: "0", REEMOAT_AGENT_UPDATES: "off", REEMOAT_MODEL_GATEWAY: "off" },
  stdio: "ignore",
});
const gone = new Promise<void>((resolve) => daemon.once("exit", () => resolve()));
await until(() => dials > dials0, 30_000);
check("a daemon enrolled with no relay opens its link to the team server, by its enrolled key", [dials - dials0, keys.at(-1)], [1, "Bearer tk_bare"]);
daemon.kill("SIGTERM");
await gone;

sockets.close();
server.closeAllConnections();
server.close();
