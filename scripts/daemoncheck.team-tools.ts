import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

import type { TeamClaimedRun, TeamMachineMessage } from "@reemoat/protocol";

import { MemoryEventStore } from "../src/events.js";
import { PeerHub } from "../src/peers/hub.js";
import { PeerMcpEndpoint } from "../src/peers/mcp.js";
import { SessionRegistry } from "../src/registry.js";
import { openStores } from "../src/store/sqlite.js";
import { Folders } from "../src/team/folders.js";
import { TeamRunner } from "../src/team/runner.js";
import { TeamDesk, TEAM_TOOL_NAMES } from "../src/team/tools.js";
import { check } from "./daemoncheck.env.js";
import { fakeRuntime } from "./fakecli.runtime.js";
import { tmp } from "./tmp.js";

process.stdout.write("\nthe team tools of a run\n");

interface Asked {
  method: string;
  path: string;
  token: string;
  body: any;
  key: string | undefined;
}

const asked: Asked[] = [];
const live = new Set<string>();
const AT = "/team/v1/workspaces/w_7";

const server = createServer((request, response) => {
  let text = "";
  request.on("data", (chunk: Buffer) => (text += chunk.toString("utf8")));
  request.on("end", () => {
    const token = (request.headers.authorization ?? "").replace("Bearer ", "");
    const path = (request.url ?? "").replace(AT, "");
    const body = text === "" ? null : (JSON.parse(text) as any);
    asked.push({ method: request.method ?? "", path, token, body, key: request.headers["idempotency-key"] as string | undefined });
    const say = (status: number, answer: unknown): void => void response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(answer));
    // A careless server, repeating what it was sent.
    if (!live.has(token)) return say(401, { error: { code: "run_token_expired", message: `no such token ${token}` } });
    if (path === "/tasks/t_1") return say(200, { id: "t_1", title: "a task", echo: token, runs: [] });
    if (path.startsWith("/tasks/t_1/comments") && request.method === "GET") return say(200, { comments: [{ id: "c_1", text: "hello" }], truncated: false });
    if (path === "/tasks/t_1/comments") return say(201, { comment: { id: "c_2", text: body.text }, outcomes: [] });
    if (path === "/members") return say(200, { members: [{ userId: "u_1", name: "Ann [boss]", role: "owner" }] });
    if (path === "/agents") return say(200, { agents: [{ id: "g_2", name: "Reviewer" }] });
    if (path === "/tasks/t_2" && request.method === "PATCH") return say(200, { id: "t_2", ...body, outcome: null });
    if (path === "/tasks" && request.method === "POST") return say(201, { id: "t_3", title: body.title, outcome: { type: "agent", id: "g_2", status: "queued" } });
    return say(403, { error: { code: "run_forbidden", message: "not for a run" } });
  });
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

const data = tmp("daemoncheck-team-data-");
const copies = tmp("daemoncheck-team-copies-");
const cwd = tmp("daemoncheck-team-tools-cwd-");
const stores = openStores({ path: join(data, "daemon.sqlite"), instanceId: "i_team_tools" });
const registry = new SessionRegistry(new MemoryEventStore(), stores.sessions, { worktreeRoot: tmp("daemoncheck-team-wt-"), branchPrefix: "reemoat", defaultMode: "never" }, fakeRuntime(), null);
let keptHome = false;
const desk = TeamDesk.open({ url, localOnly: () => keptHome });
const hub = new PeerHub({ registry, enabled: true, machineId: "m_self" });
hub.serveTeam();
const endpoint = await PeerMcpEndpoint.listen(hub, null, desk);
hub.setEndpoint(endpoint.url);
registry.setPeerMcpServers((id, capabilities, launch) => hub.mcpServersFor(id, capabilities, launch));
const warnings: string[] = [];
const runner = new TeamRunner({ registry, tools: desk, folders: Folders.open({ root: copies }), onWarning: (detail) => void warnings.push(detail) });

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const sent: TeamMachineMessage[] = [];
const said: string[] = [];
let count = 0;

interface Done {
  token: string;
  session: string;
  outcome: string;
  error: string | null;
  text: string;
}

async function run(prompt: string, more: Partial<TeamClaimedRun> = {}): Promise<Done> {
  count += 1;
  const id = `r_tool${count}`;
  const token = `rt_secret_${count}_${"q".repeat(20)}`;
  live.add(token);
  runner.take({
    run: id,
    attempt: 1,
    prompt,
    cwd,
    mode: "in_place",
    harness: "claude",
    instructions: "",
    resume: null,
    token,
    workspace: "w_7",
    task: { id: "t_1", number: 1, title: "a task" },
    agent: { id: "g_1", name: "helper" },
    ...more,
  });
  let session = "";
  for (const end = Date.now() + 20_000; Date.now() < end; await pause(20)) {
    for (const message of runner.outbox()) {
      sent.push(message);
      if (message.type === "run_started") session = message.session;
      if (message.type === "hello" || message.type === "claim") continue;
      runner.ack(message.id);
      if (message.type !== "run_finished") continue;
      live.delete(token);
      said.push(message.text);
      return { token, session, outcome: message.outcome, error: message.error?.code ?? null, text: message.text };
    }
  }
  throw new Error(`${id} did not finish`);
}

const command = (name: string, args: unknown = {}): string => `fake:tool:${name}:${Buffer.from(JSON.stringify(args)).toString("base64")}`;
const answer = (done: Done): any => JSON.parse(done.text || "null");
const told = (done: Done): unknown => (answer(done)?.isError === true ? answer(done).content[0].text : answer(done)?.structuredContent);
const wire = (from: Asked | undefined): unknown => [from?.method, from?.path, from?.body ?? null];

const listed = await run("fake:tool:list");
const names = (answer(listed)?.tools ?? []).map((one: { name: string }) => one.name) as string[];
check("a team run's agent is offered the team's tools", TEAM_TOOL_NAMES.filter((name) => !names.includes(name)), []);
check("and none that writes to this machine's sessions or reads its board", names.filter((name) => ["send_message", "list_agents", "list_tasks", "task_update"].includes(name)), []);
check("no description holds its token", listed.text.includes(listed.token), false);

const read = await run(command("team_read", { thread: "c_1", since: 5 }));
check("team_read answers the run's own task and its comments", told(read), { task: { id: "t_1", title: "a task", echo: "[hidden]", runs: [] }, comments: [{ id: "c_1", text: "hello" }], truncated: false });
check("asked with the run's token", asked.filter((one) => one.token === read.token).map((one) => one.path).sort(), ["/tasks/t_1", "/tasks/t_1/comments?thread=c_1&since=5"]);

const people = await run(command("team_people"));
check("team_people hands mentions ready to paste", told(people), {
  members: [{ name: "Ann [boss]", mention: "[@Ann  boss](mention://member/u_1)" }],
  agents: [{ id: "g_2", name: "Reviewer", mention: "[@Reviewer](mention://agent/g_2)" }],
});

const commented = await run(command("team_comment", { text: "done so far", replyTo: "c_1", progress: true }));
check("team_comment posts the comment", [wire(asked.at(-1)), (told(commented) as any)?.comment?.id], [["POST", "/tasks/t_1/comments", { text: "done so far", parentId: "c_1", kind: "progress_update" }], "c_2"]);
const again = await run(command("team_comment", { text: "done so far" }));
const keys = asked.filter((one) => one.method === "POST").map((one) => one.key);
check("each call with its own idempotency key", [keys.length, new Set(keys).size, keys.every((key) => (key?.length ?? 0) > 10), again.outcome], [2, 2, true, "succeeded"]);

const changed = await run(command("team_task_update", { taskId: "t_2", status: "in_review" }));
check("team_task_update patches what was given", [wire(asked.at(-1)), told(changed)], [["PATCH", "/tasks/t_2", { status: "in_review" }], { task: { id: "t_2", status: "in_review" }, outcome: null }]);
const made = await run(command("team_task_create", { title: "next", agentId: "g_2" }));
check("team_task_create makes a task", [wire(asked.at(-1)), (told(made) as any)?.outcome?.status], [["POST", "/tasks", { title: "next", agentId: "g_2" }], "queued"]);

check("a refusal is a tool error of the server's code and words", told(await run(command("team_task_update", { taskId: "t_9", title: "x" }))), "run_forbidden: not for a run");
const before = asked.length;
check("an id that would walk the path is not sent", [told(await run(command("team_read", { taskId: "../agents" }))), asked.length], ["bad_request: taskId is not an id", before]);
const stale = await run(command("team_read"), { token: "rt_not_known_to_the_server_at_all" });
check("a token the server repeats is hidden", told(stale), "run_token_expired: no such token [hidden]");

const resumed = await run(command("team_read"), { resume: read.session });
check("the next run in the same session has its own token", [resumed.session === read.session, asked.at(-1)?.token === resumed.token, (told(resumed) as any)?.comments?.length], [true, true, 1]);

/** A person prompting the session once its run is over. */
const after = async (id: string, prompt: string): Promise<any> => {
  const managed = registry.get(id)!;
  let text = "";
  let over = false;
  const off = managed.log.subscribe(({ event }) => {
    if (event.type === "text" && event.role === "agent" && !event.thought) text += event.text;
    if (event.type === "turn_end") over = true;
  });
  if (managed.terminal) await managed.resume();
  managed.prompt(prompt, [], "plugin");
  for (const end = Date.now() + 15_000; !over && Date.now() < end; ) await pause(20);
  off();
  await managed.stop("parked");
  return JSON.parse(text || "null");
};
const requests = asked.length;
const late = await after(read.session, command("team_read"));
check("after its run the tools refuse, and nothing is asked", [late?.isError, late?.content?.[0]?.text, asked.length], [true, "run_over: the run these tools were given for is over", requests]);

const own = await registry.create({ agent: "claude", cwd });
const offered = await after(own.id, "fake:tool:list");
check("an ordinary session is offered none of them", (offered?.tools ?? []).filter((one: { name: string }) => TEAM_TOOL_NAMES.includes(one.name)), []);
const tried = await after(own.id, command("team_read"));
check("nor answered", [tried?.content?.[0]?.text, asked.length], ['no tool called "team_read"', requests]);
const written = await after(read.session, command("send_message", { to: own.id, message: "hello" }));
check("a team run's session writes to no other", written?.isError, true);
const listedTo = await after(own.id, command("list_agents"));
check("and is not listed to them", JSON.stringify(listedTo).includes(read.session.slice(-6)), false);

const codes = [];
for (const prompt of ["fake:steps", "fake:rejected:invalid_request", "fake:rejected:server_error"]) codes.push((await run(prompt)).error);
check("an error gets a code of its own only where the agent names it", codes, ["iteration_limit", "api_invalid_request", "agent_error"]);

keptHome = true;
const sofar = asked.length;
check("a machine kept to its own computer asks nobody", [told(await run(command("team_read"))), asked.length], ["unreachable: this machine is kept to its owner's own computer", sofar]);
keptHome = false;

const environment = await run("fake:environment");
const secrets = [...asked.map((one) => one.token), environment.token].filter((token) => token.startsWith("rt_secret"));
const holds = (text: string): boolean => secrets.some((token) => text.includes(token));
const files = (dir: string): string[] => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name));
check("no token is in the agent's environment", [environment.text.includes("PATH"), holds(environment.text)], [true, false]);
check("nor in a run's events or answers", holds(JSON.stringify([sent, said])), false);
check("nor in any session's log", holds(JSON.stringify(registry.list().map((one) => one.log.read(0, 10_000, 8 * 1024 * 1024)))), false);
check("nor in any file the daemon or the run wrote", [files(data).length > 0, [data, copies, cwd].flatMap(files).filter((path) => holds(readFileSync(path, "latin1")))], [true, []]);
check("nor in a warning", holds(warnings.join("\n")), false);
check("nor in this process's environment", holds(JSON.stringify(process.env)), false);

await endpoint.close();
await registry.shutdown();
stores.close();
server.closeAllConnections();
server.close();
