import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join, relative } from "node:path";

import type { TeamClaimedRun, TeamMachineMessage } from "@reemoat/protocol";

import { MemoryEventStore } from "../src/events.js";
import { PeerHub } from "../src/peers/hub.js";
import { PeerMcpEndpoint } from "../src/peers/mcp.js";
import { SessionRegistry } from "../src/registry.js";
import { Session } from "../src/session.js";
import { openStores } from "../src/store/sqlite.js";
import { Folders } from "../src/team/folders.js";
import { TeamRunner } from "../src/team/runner.js";
import { TeamDesk, TEAM_TOOL_NAMES, teamTools } from "../src/team/tools.js";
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

const uploaded: { name: string; bytes: Buffer }[] = [];
const stored = new Map<string, { name: string; bytes: Buffer }>();
let elsewhere = 0;

const other = createServer((_, response) => {
  elsewhere += 1;
  response.writeHead(200).end("taken");
});
await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", () => resolve()));

const server = createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on("data", (chunk: Buffer) => chunks.push(chunk));
  request.on("end", () => {
    const raw = Buffer.concat(chunks);
    const text = request.headers["content-type"] === "application/octet-stream" ? "" : raw.toString("utf8");
    const token = (request.headers.authorization ?? "").replace("Bearer ", "");
    const path = (request.url ?? "").replace(AT, "");
    const body = text === "" ? null : (JSON.parse(text) as any);
    asked.push({ method: request.method ?? "", path, token, body, key: request.headers["idempotency-key"] as string | undefined });
    const say = (status: number, answer: unknown): void => void response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(answer));
    if (!live.has(token)) return say(401, { error: { code: "run_token_expired", message: `no such token ${token}` } });
    if (path.startsWith("/files?name=")) {
      uploaded.push({ name: decodeURIComponent(path.slice("/files?name=".length)), bytes: raw });
      return say(201, { id: `f_${uploaded.length}`, size: raw.length });
    }
    const [, fileId = "", content] = /^\/files\/(\w+)(\/content.*)?$/.exec(path) ?? [];
    if (fileId === "f_away") {
      if (content === undefined) return say(200, { id: fileId, name: "away", type: "text/plain" });
      return void response.writeHead(302, { location: `http://127.0.0.1:${(other.address() as AddressInfo).port}/` }).end();
    }
    if (fileId === "f_huge") {
      if (content === undefined) return say(200, { id: fileId, name: "huge", type: "application/octet-stream" });
      response.writeHead(200);
      const piece = Buffer.alloc(1024 * 1024);
      let left = 101;
      const more = (): void => {
        while (left > 0 && !response.destroyed) if ((left -= 1) >= 0 && !response.write(piece)) return void response.once("drain", more);
        response.end();
      };
      return more();
    }
    const file = stored.get(fileId);
    if (file !== undefined) {
      if (content === undefined) return say(200, { id: fileId, name: file.name, size: file.bytes.length, type: "text/plain" });
      return void response.writeHead(200).end(file.bytes);
    }
    if (path.startsWith("/chats/ch_1/messages")) return say(200, { messages: [{ id: "m_1", text: "earlier" }], next: null });
    if (path === "/labels") return say(200, { labels: [{ id: "l_1", name: "Bug", color: "red" }, { id: "l_2", name: "docs", color: "blue" }] });
    if (path.startsWith("/search?")) return say(200, { tasks: [{ task: { id: "t_4", key: "AB-4", title: "found", status: "todo", description: "long" }, where: "comment", excerpt: "…word…" }], more: false });
    if (path === "/tasks/t_1") return say(200, { id: "t_1", title: "a task", echo: token, runs: [] });
    if (path.startsWith("/tasks/t_1/comments") && request.method === "GET") return say(200, { comments: [{ id: "c_1", text: "hello" }], truncated: false });
    if (path === "/tasks/t_1/comments") return say(201, { comment: { id: "c_2", text: body.text }, outcomes: [] });
    if (path === "/members") return say(200, { members: [{ userId: "u_1", name: "Ann [boss]", role: "owner" }] });
    if (path === "/agents") return say(200, { agents: [{ id: "g_2", name: "Reviewer" }] });
    if (path === "/tasks/t_2" && request.method === "PATCH") return say(200, { id: "t_2", ...body, outcome: null });
    if (path === "/tasks" && request.method === "POST") return say(201, { id: "t_3", title: body.title, outcome: { type: "agent", id: "g_2", status: "queued" } });
    if (path === "/tasks/t_1/wakeups" && request.method === "POST") return say(201, { id: "wk_1" });
    if (path === "/tasks/t_1/wakeups") return say(200, { wakeups: [] });
    if (path === "/wakeups/wk_1/disable") return say(200, { id: "wk_1", enabled: false });
    if (path === "/wakeups/current/checkin") return void response.writeHead(204).end();
    if (path === "/autopilots" && request.method === "GET") return say(200, { autopilots: [] });
    if (path === "/autopilots") return say(201, { id: "ap_1", title: body.title });
    if (path === "/autopilots/ap_1") return say(200, { autopilot: { id: "ap_1" }, triggers: [] });
    if (path === "/autopilots/ap_1/firings") return say(200, { firings: [], total: 0 });
    if (path === "/autopilots/ap_1/triggers") return say(201, { id: "trg_1", kind: body.kind });
    if (path === "/autopilots/ap_1/run") return say(200, { id: "fire_1", status: "task_created" });
    if (path === "/questions") return say(201, { comment: { id: "c_q", question: { state: "open" } } });
    if (path === "/docs" || path.startsWith("/docs/search?")) return say(200, { docs: [{ id: "d_1", title: "Plan [spring]", visibility: "workspace" }, { id: "d_2", title: "Mine", visibility: "private" }] });
    if (path === "/docs/d_1") return say(200, { id: "d_1", title: "", visibility: "workspace", content: "words", may: {} });
    if (path === "/squads" && request.method === "GET") return say(200, { squads: [{ id: "sq_1", name: "Docs [team]" }] });
    if (path === "/squads") return say(201, { id: "sq_1", name: body.name });
    if (path === "/squads/sq_1/members") return say(200, { id: "sq_1", members: [body] });
    if (path === "/tasks/t_1/squad-decision") return say(201, {});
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
const downloads = tmp("daemoncheck-team-files-");
const desk = TeamDesk.open({ url, files: downloads, localOnly: () => keptHome });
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
      if (message.type === "hello" || message.type === "claim" || message.type === "agents") continue;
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
check("a team run's agent is offered the team's tools", teamTools(false).map((one) => one["name"] as string).filter((name) => !names.includes(name)), []);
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

const found = await run(command("team_search", { q: "a word & more", closed: true, limit: 5 }));
check("team_search asks with what was given", wire(asked.at(-1)), ["GET", "/search?q=a+word+%26+more&closed=1&limit=5", null]);
check("and answers a short line a task", told(found), { tasks: [{ key: "AB-4", id: "t_4", title: "found", status: "todo", where: "comment", excerpt: "…word…" }], more: false });
await run(command("team_task_update", { taskId: "t_2", priority: "high", parentId: null, stage: 2, blockedBy: ["t_5"], labels: ["bug", "Docs"] }));
check("a task is placed, its labels named and sent by id", wire(asked.at(-1)), ["PATCH", "/tasks/t_2", { priority: "high", parentId: null, stage: 2, blockedBy: ["t_5"], labelIds: ["l_1", "l_2"] }]);
await run(command("team_task_create", { title: "part", parentId: "t_1", labels: [] }));
check("a new task takes them too", wire(asked.at(-1)), ["POST", "/tasks", { title: "part", parentId: "t_1", labelIds: [] }]);
const writes = asked.filter((one) => one.method !== "GET").length;
check("an unknown label is refused with those there are", told(await run(command("team_task_update", { taskId: "t_2", labels: ["ui"] }))), 'bad_request: there is no label called "ui"; there are: Bug, docs');
check("and nothing is written", asked.filter((one) => one.method !== "GET").length, writes);

const several = { text: "Two things.", questions: [{ title: "Tone?", options: [{ label: "Warm", recommended: true }, { label: "Dry" }] }, { title: "Checks?", type: "multiple", options: [{ label: "a" }, { label: "b" }], allowOther: false }] };
await run(command("team_ask", several));
check("team_ask sends its questions as they stand", wire(asked.at(-1)), ["POST", "/questions", several]);
await run(command("team_ask", { question: "Tone?", options: ["Warm", "Dry"], multiple: true, note: "soon" }));
check("and still takes one question in the old shape", wire(asked.at(-1)), ["POST", "/questions", { question: "Tone?", options: ["Warm", "Dry"], note: "soon", multiple: true }]);
const unasked = asked.filter((one) => one.path === "/questions").length;
check("nothing to ask is refused here", [told(await run(command("team_ask", { text: "Well?" }))), asked.filter((one) => one.path === "/questions").length], ["bad_request: questions is required", unasked]);
await run(command("team_ask_close", { id: "c_7" }));
check("a question of its own is closed by its id", [wire(asked.at(-1)), String(told(await run(command("team_ask_close", {})))).startsWith("bad_request")], [["POST", "/questions/c_7/close", {}], true]);

const docs = await run(command("team_docs"));
check("a document comes with the link that names it, a private one without", (told(docs) as any)?.docs?.map((one: any) => one.link ?? null), ["[Plan  spring](mention://doc/d_1)", null]);
check("so does one found and one read, an untitled one too", [(told(await run(command("team_doc_search", { q: "x" }))) as any)?.docs?.[0]?.link, (told(await run(command("team_doc_read", { docId: "d_1" }))) as any)?.link], ["[Plan  spring](mention://doc/d_1)", "[Untitled](mention://doc/d_1)"]);

const teamCodex = await run("fake:tool:list", { harness: "codex" });
const ownCodex = await registry.create({ agent: "codex", cwd });
check("a team run asks by team_ask alone; an ordinary session keeps its question tool", [registry.get(teamCodex.session)?.takesPosedQuestions, ownCodex.takesPosedQuestions], [false, true]);
await ownCodex.stop("parked");

check("a refusal is a tool error of the server's code and words", told(await run(command("team_task_update", { taskId: "t_9", title: "x" }))), "run_forbidden: not for a run");
const before = asked.length;
check("an id that would walk the path is not sent", [told(await run(command("team_read", { taskId: "../agents" }))), asked.length], ["bad_request: taskId is not an id", before]);
const stale = await run(command("team_read"), { token: "rt_not_known_to_the_server_at_all" });
check("a token the server repeats is hidden", told(stale), "run_token_expired: no such token [hidden]");

const resumed = await run(command("team_read"), { resume: read.session });
check("the next run in the same session has its own token", [resumed.session === read.session, asked.at(-1)?.token === resumed.token, (told(resumed) as any)?.comments?.length], [true, true, 1]);

const theirs = registry.get(read.session)!;
const until = async (done: () => boolean): Promise<void> => {
  for (const end = Date.now() + 15_000; !done() && Date.now() < end; ) await pause(20);
};
const turns = (from: number): string[] => theirs.log.read(from, 5_000, 1_000_000).flatMap(({ event }) => (event.type === "prompt" ? [event.text] : event.type === "turn_end" ? [event.stopReason] : []));
await theirs.resume();
const conversation = theirs.agentSessionId;
const woken = await run(command("team_read"), { resume: theirs.id });
check("a session its person woke in between is gone on in all the same", [woken.session, theirs.agentSessionId], [theirs.id, conversation]);
const restore = Session.prototype.restoreConfig;
Session.prototype.restoreConfig = async function (wanted) {
  Session.prototype.restoreConfig = restore;
  await pause(1_000);
  await restore.call(this, wanted);
};
await theirs.stop("parked");
const waking = theirs.resume().catch(() => {});
const early = await run("fake:where", { resume: theirs.id });
await waking;
check("and so is one that is still waking, before its model is set again", [early.outcome, early.session], ["succeeded", theirs.id]);
if (theirs.terminal) await theirs.resume();
const heard = theirs.log.stats().lastSeq;
theirs.prompt("fake:drip:60");
const behind = await run("fake:where", { resume: theirs.id });
check("and their turn under way in it ends first", [behind.session, turns(heard)], [theirs.id, ["fake:drip:60", "end_turn", "fake:where", "end_turn"]]);
if (theirs.terminal) await theirs.resume();
void theirs.stop();
check("as is one they stopped a moment ago", (await run(command("team_read"), { resume: theirs.id })).session, theirs.id);
if (theirs.terminal) await theirs.resume();
const moved = await run("fake:where", { resume: theirs.id, harness: "codex" });
check("one the run can't go on in, as its agent is another by now, is left as it is", [moved.outcome, moved.session === theirs.id, theirs.status], ["succeeded", false, "idle"]);
theirs.recordRun({ type: "command_run", runId: "run_theirs", command: "make", fromSeq: heard, by: { subject: "u_1", deviceId: null } });
const apart = await run("fake:where", { resume: theirs.id });
check("and so is one where a command of theirs still runs", [apart.outcome, apart.session === theirs.id, theirs.status], ["succeeded", false, "idle"]);
theirs.recordRun({ type: "command_exit", runId: "run_theirs", code: 0, signal: null, tail: "" });
const ended = theirs.log.stats().lastSeq;
theirs.reportRun("run_theirs", "fake:where");
const coming = theirs.hasLiveRun;
await until(() => !theirs.hasLiveRun);
const since = await run("fake:drip:20", { resume: theirs.id });
check("once it has ended and its output is with the agent, the run goes on there", [coming, since.session, turns(ended)], [true, theirs.id, ["fake:where", "end_turn", "fake:drip:20", "end_turn"]]);
if (theirs.terminal) await theirs.resume();
const { steer } = Session.prototype;
const steers = Object.getOwnPropertyDescriptor(Session.prototype, "supportsSteering")!;
let answerSteer = (): void => {};
Object.defineProperty(Session.prototype, "supportsSteering", { configurable: true, get: () => true });
Session.prototype.steer = () => new Promise((resolve) => (answerSteer = () => resolve("prompt_required")));
const spoken = theirs.log.stats().lastSeq;
theirs.prompt("fake:where");
void theirs.sendMidTurn("fake:drip:20");
await until(() => theirs.status === "idle");
const next = run("fake:where", { resume: theirs.id });
await pause(1_000);
answerSteer();
check("and words of theirs the agent has not taken yet get their turn first", [(await next).session, turns(spoken)], [theirs.id, ["fake:where", "fake:drip:20", "end_turn", "end_turn", "fake:where", "end_turn"]]);
Object.defineProperty(Session.prototype, "supportsSteering", steers);
Session.prototype.steer = steer;
await until(() => theirs.status === "idle" || theirs.terminal);
if (theirs.terminal) await theirs.resume();
const received = theirs.log.stats().lastSeq;
void theirs.sendOnce("theirs", async () => {
  await pause(1_000);
  return theirs.prompt("fake:drip:20");
});
const later = await run("fake:where", { resume: theirs.id });
check("and so do words of theirs the daemon has not passed on yet", [later.session, turns(received)], [theirs.id, ["fake:drip:20", "end_turn", "fake:where", "end_turn"]]);
if (theirs.terminal) await theirs.resume();
const states: string[] = [];
const quit = theirs.log.subscribe(({ event }) => {
  if (event.type !== "status") return;
  states.push(event.status);
  if (event.exit?.reason === "parked") runner.cancel(`r_tool${count}`);
});
const dropped = await run("fake:where", { resume: theirs.id });
quit();
check("a run cancelled while it parks the session does not start its agent again", [dropped.outcome, states], ["cancelled", ["parked"]]);
await theirs.stop("parked");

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

stored.set("f_note", { name: "../../note.txt", bytes: Buffer.from("from the server") });
const got = told(await run(command("team_file_get", { fileId: "f_note" }))) as any;
check("team_file_get saves a file under its cleaned name, outside the working folder", [got?.name, got?.size, got?.type, dirname(dirname(got?.path ?? "/")), relative(cwd, got?.path ?? cwd).startsWith("..")], ["note.txt", 15, "text/plain", downloads, true]);
check("and its folder goes when the run ends", [existsSync(got?.path), readdirSync(downloads)], [false, []]);

const work = tmp("daemoncheck-team-attach-");
const outside = join(tmp("daemoncheck-team-outside-"), "secret.txt");
writeFileSync(outside, "not yours");
mkdirSync(join(work, "sub"));
const big = Buffer.alloc(5 * 1024 * 1024, "abc");
writeFileSync(join(work, "sub", "big.bin"), big);
writeFileSync(join(work, "a.txt"), "attached");
writeFileSync(join(work, "empty"), "");
writeFileSync(join(work, "over"), "");
truncateSync(join(work, "over"), 100 * 1024 * 1024 + 1);
symlinkSync(outside, join(work, "way-out"));
symlinkSync(dirname(outside), join(work, "dir-out"));
symlinkSync(join(work, "a.txt"), join(work, "way-in"));
execFileSync("mkfifo", [join(work, "pipe")]);

const revoke = desk.grant("s_files", { token: "rt_secret_files_qqqqqqqqqqqqqqqqqqqq", workspace: "w_7", task: "t_1", folder: work });
live.add("rt_secret_files_qqqqqqqqqqqqqqqqqqqq");
const call = async (name: string, args: Record<string, unknown>): Promise<any> => {
  const result = await desk.call("s_files", name, args);
  said.push(JSON.stringify(result));
  return result.ok ? result.answer : result.message;
};

const posted = await call("team_comment", { text: "", files: ["sub/big.bin", join(work, "way-in")] });
check("team_comment sends its files and names them in the comment", [uploaded.map((one) => one.name), uploaded[0]?.bytes.equals(big), String(uploaded[1]?.bytes), asked.at(-1)?.body, posted?.comment?.id], [["big.bin", "way-in"], true, "attached", { text: "", fileIds: ["f_1", "f_2"] }, "c_2"]);

const sentBefore = asked.length;
const refusals: unknown[] = [];
for (const path of ["way-out", "dir-out/secret.txt", relative(work, outside), outside, "sub", "pipe", "/dev/null", "nothing", "empty", "over"]) {
  refusals.push(String(await call("team_comment", { text: "x", files: ["a.txt", path] })).replace(`: ${path}: `, ": "));
}
const onlyUnder = "bad_request: only a file under your working folder can be attached";
check("what is not a file of the working folder is refused in words", refusals, [onlyUnder, onlyUnder, onlyUnder, onlyUnder, "bad_request: not a regular file", "bad_request: not a regular file", onlyUnder, "bad_request: there is no such file", "bad_request: is empty", "file_too_large: over 100 MiB"]);
check("and nothing is sent, the good file beside it neither", asked.length, sentBefore);

stored.set("f_same", { name: "same.txt", bytes: Buffer.from("one") });
const one = await call("team_file_get", { fileId: "f_same" });
writeFileSync(one.path, "changed by the agent");
const two = await call("team_file_get", { fileId: "f_same" });
check("an existing file is not written over", [readFileSync(one.path, "utf8"), readFileSync(two.path, "utf8"), two.name], ["changed by the agent", "one", "same-2.txt"]);
await call("team_comment", { text: "back", files: [two.path] });
check("a saved file can be attached", uploaded.at(-1)?.name, "same-2.txt");

const saved: unknown[] = [];
for (const name of ["..", "a/..", "x\\..\\y.md", "bad\u0000\nname", "я".repeat(300) + ".pdf"]) {
  stored.set("f_name", { name, bytes: Buffer.from("n") });
  const one_ = await call("team_file_get", { fileId: "f_name" });
  saved.push([Buffer.byteLength(one_.name) > 210 ? "long" : one_.name.replace(/я+/, "я"), dirname(one_.path) === dirname(one.path)]);
}
check("a name from the server cannot leave the folder", saved, [["file", true], ["file-2", true], ["y.md", true], ["badname", true], ["я.pdf", true]]);

check("a redirect is not followed", [await call("team_file_get", { fileId: "f_away" }), elsewhere], ["unreachable: the team server did not answer", 0]);
const kept = readdirSync(dirname(one.path)).length;
check("a download over the limit leaves nothing", [await call("team_file_get", { fileId: "f_huge" }), readdirSync(dirname(one.path)).length], ["file_too_large: over 100 MiB", kept]);
check("an id that would walk the path is not asked for", await call("team_file_get", { fileId: "../members" }), "bad_request: fileId is not an id");
revoke();
check("revoked, the downloads are gone and the tool refuses", [existsSync(one.path), await call("team_file_get", { fileId: "f_same" })], [false, "run_over: the run these tools were given for is over"]);

keptHome = true;
const sofar = asked.length;
check("a machine kept to its own computer asks nobody", [told(await run(command("team_read"))), asked.length], ["unreachable: this machine is kept to its owner's own computer", sofar]);
keptHome = false;

const chat = { task: null, chat: { id: "ch_1", number: 7, title: "a talk" }, agent: { id: "g_1", name: "helper" } };
const offeredInChat = ((answer(await run("fake:tool:list", chat))?.tools ?? []) as { name: string }[]).map((one) => one.name);
check("a chat's agent is offered the chat's tools as well", offeredInChat.filter((name) => name.startsWith("team_chat_")), ["team_chat_history", "team_chat_file"]);
check("which a task's run is not", names.filter((name) => name.startsWith("team_chat_")), []);
const history = await run(command("team_chat_history", { before: "m_9" }), chat);
check("team_chat_history reads its own chat", [asked.at(-1)?.path, (told(history) as any)?.messages?.length], ["/chats/ch_1/messages?before=m_9", 1]);
check("a chat's run names the task it speaks of", told(await run(command("team_read"), chat)), "bad_request: taskId is required");
writeFileSync(join(cwd, "answer.txt"), "for you");
const sentFile = await run(command("team_chat_file", { path: "answer.txt" }), chat);
check("team_chat_file sends a file with the answer", [asked.at(-1)?.path, String(uploaded.at(-1)?.bytes), (told(sentFile) as any)?.goes], ["/files?name=answer.txt&answer=1", "for you", "with your answer"]);
await run(command("team_task_create", { title: "from the chat", files: ["answer.txt"] }), chat);
check("a task made from a chat takes copies of files", [asked.at(-2)?.path, asked.at(-1)?.body], ["/files?name=answer.txt", { title: "from the chat", fileIds: [`f_${uploaded.length}`] }]);

const calls = async (name: string, args: Record<string, unknown> = {}): Promise<unknown[]> => {
  const from = asked.length;
  const done = await run(command(name, args));
  return [...asked.slice(from).map(wire), told(done)];
};
check("team_wakeup_set asks on the run's task", await calls("team_wakeup_set", { instruction: "look", inSeconds: 60 }), [["POST", "/tasks/t_1/wakeups", { instruction: "look", inSeconds: 60 }], { id: "wk_1" }]);
check("team_wakeups lists them", await calls("team_wakeups"), [["GET", "/tasks/t_1/wakeups", null], { wakeups: [] }]);
check("team_wakeup_off disables one", await calls("team_wakeup_off", { id: "wk_1" }), [["POST", "/wakeups/wk_1/disable", {}], { id: "wk_1", enabled: false }]);
check("team_wakeup_checkin takes an empty answer", await calls("team_wakeup_checkin", { note: "quiet" }), [["POST", "/wakeups/current/checkin", { note: "quiet" }], {}]);
check("team_autopilots lists them", await calls("team_autopilots"), [["GET", "/autopilots", null], { autopilots: [] }]);
check(
  "team_autopilot_save makes one and its trigger",
  await calls("team_autopilot_save", { title: "daily", prompt: "report", agentId: "g_2", mode: "create_task", trigger: { kind: "schedule", cron: "0 9 * * *" } }),
  [
    ["POST", "/autopilots", { title: "daily", prompt: "report", mode: "create_task", assignee: { type: "agent", id: "g_2" } }],
    ["POST", "/autopilots/ap_1/triggers", { kind: "schedule", cron: "0 9 * * *" }],
    { autopilot: { id: "ap_1", title: "daily" }, trigger: { id: "trg_1", kind: "schedule" } },
  ],
);
check("team_autopilot_read adds the firings", (await calls("team_autopilot_read", { id: "ap_1" })).at(-1), { autopilot: { id: "ap_1" }, triggers: [], firings: [] });
check("team_autopilot_run runs one", await calls("team_autopilot_run", { id: "ap_1" }), [["POST", "/autopilots/ap_1/run", {}], { id: "fire_1", status: "task_created" }]);
check("team_squads hands a mention ready to paste", (await calls("team_squads")).at(-1), { squads: [{ id: "sq_1", name: "Docs [team]", mention: "[@Docs  team](mention://squad/sq_1)" }] });
check(
  "team_squad_save makes one and adds a member",
  (await calls("team_squad_save", { name: "Docs", leaderId: "g_2", member: { type: "person", id: "u_1", role: "asks" } })).slice(0, 2),
  [
    ["POST", "/squads", { name: "Docs", leaderId: "g_2" }],
    ["POST", "/squads/sq_1/members", { type: "person", id: "u_1", role: "asks" }],
  ],
);
check("team_squad_decide records on the run's task", await calls("team_squad_decide", { action: "no_action", note: "nothing" }), [["POST", "/tasks/t_1/squad-decision", { action: "no_action", note: "nothing" }], {}]);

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
other.close();
