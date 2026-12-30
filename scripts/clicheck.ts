import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { Reemoat, ReemoatError } from "../packages/cli/src/index.js";
import { tmp } from "./tmp.js";

/** clicheck: `reemoat` against a stand-in server in this process. */

const BIN = fileURLToPath(new URL("../packages/cli/src/bin.ts", import.meta.url));
const TSX = import.meta.resolve("tsx");
const KEY = "rk_check";

let failures = 0;
function check(name: string, got: unknown, want: unknown): void {
  if (JSON.stringify(got) === JSON.stringify(want)) return void process.stdout.write(`  ok    ${name}\n`);
  failures += 1;
  process.stdout.write(`  FAIL  ${name}\n        got  ${JSON.stringify(got)}\n        want ${JSON.stringify(want)}\n`);
}

interface Asked {
  method: string;
  path: string;
  key: string | null;
  body: any;
  raw: Buffer;
}

const asked: Asked[] = [];
let spaces = [{ id: "w_1", name: "One", slug: "one", prefix: "ONE", role: "owner" }];
const run = (status: string, extra: object = {}): object => ({ id: "r_1", taskId: "t_1", chatId: null, agentId: "a_1", status, queuedAt: 0, text: "done it", error: null, lastEvent: 2, ...extra });
const task = (extra: object = {}): object => ({ id: "t_1", number: 12, key: "ONE-12", title: "Fix\u001b[31m it", description: "", status: "todo", priority: "none", agentId: "a_1", personId: null, squadId: null, projectId: "p_1", labelIds: [], dueOn: null, run: run("succeeded"), ...extra });
let chatRun = "succeeded";

function answer(one: Asked, url: URL): [number, unknown] {
  const route = `${one.method} ${url.pathname.replace("/team/v1/workspaces/w_1", "W")}`;
  if (one.key !== KEY) return [401, { error: { code: "invalid_api_key", message: "that credential is not valid", detail: null } }];
  switch (route) {
    case "GET /v1/me":
      return [200, { id: "u_1", name: "Ann" }];
    case "GET /team/v1/workspaces":
      return [200, { workspaces: spaces }];
    case "GET W/machines":
      return [200, { machines: [{ id: "m_1", name: "laptop", online: true }] }];
    case "GET W/agents":
      return [200, { agents: [{ id: "a_1", name: "helper", online: true, machineId: "m_1" }] }];
    case "GET W/squads":
      return [200, { squads: [] }];
    case "GET W/projects":
      return [200, { projects: [{ id: "p_1", name: "Site" }] }];
    case "GET W/members":
      return [200, { members: [{ userId: "u_1", name: "Ann", email: "ann@example.com", role: "owner" }] }];
    case "GET W/labels":
      return [200, { labels: [{ id: "l_1", name: "bug" }] }];
    case "GET W/tasks":
      return [200, { tasks: [task(), task({ id: "t_2", number: 13, key: "ONE-13", title: "Other", agentId: null, personId: "u_1" })], seq: 1 }];
    case "POST W/tasks":
      return [201, task({ title: one.body.title })];
    case "GET W/tasks/t_1":
      return [200, task({ runs: [run("succeeded")] })];
    case "PATCH W/tasks/t_1":
      return [200, task(one.body)];
    case "DELETE W/tasks/t_1":
      return [204, null];
    case "GET W/tasks/t_1/timeline":
      return [200, { entries: [{ at: 0, kind: "created" }] }];
    case "POST W/tasks/t_1/comments":
      return [201, { comment: { id: "c_1", text: one.body.text } }];
    case "GET W/runs/r_1":
      return [200, run("succeeded")];
    case "GET W/runs/r_1/events":
      return [200, { events: url.searchParams.get("after") === "0" ? [{ seq: 1, at: 0, kind: "text", data: { text: "working" } }] : [], last: 1 }];
    case "POST W/runs/r_1/cancel":
      return [409, { error: { code: "run_finished", message: "this run has already finished", detail: null } }];
    case "POST W/chats":
      return [201, { id: "h_1" }];
    case "POST W/chats/h_1/messages":
      return [201, { message: { id: "n_1", text: one.body.text }, run: run("queued", { id: "r_2", chatId: "h_1" }) }];
    case "GET W/runs/r_2":
      return [200, run(chatRun, { id: "r_2" })];
    case "GET W/chats/h_1/messages":
      return [200, { messages: [{ id: "n_2", by: "agent", runId: "r_2", text: "forty-two" }] }];
    case "GET W/docs":
      return [200, { folders: [], docs: [{ id: "doc_1", number: 1, title: "Notes", revision: 3 }] }];
    case "POST W/docs":
      return [201, { id: "doc_2", number: 2, title: one.body.title, revision: 1 }];
    case "GET W/docs/doc_1":
      return [200, { id: "doc_1", number: 1, title: "Notes", revision: 3, content: "hello\n" }];
    case "PATCH W/docs/doc_1":
      return [200, { id: "doc_1", number: 1, title: "Notes", revision: 4 }];
    case "POST W/files":
      return [201, { id: "f_1", name: url.searchParams.get("name"), size: one.raw.length }];
    case "POST W/tasks/t_1/files":
      return [200, { files: [] }];
    case "GET W/files/f_1":
      return [200, { id: "f_1", name: "../../.hidden-out.txt", size: 5 }];
    case "GET W/files/f_1/content":
      return [200, Buffer.from("bytes")];
    default:
      return [404, { error: { code: "not_found", message: "not found", detail: null } }];
  }
}

const server = createServer((request: IncomingMessage, response: ServerResponse) => {
  const parts: Buffer[] = [];
  request.on("data", (part: Buffer) => parts.push(part));
  request.on("end", () => {
    const url = new URL(request.url ?? "/", "http://stand-in");
    const raw = Buffer.concat(parts);
    let body: unknown = null;
    if (request.headers["content-type"] === "application/json") body = JSON.parse(raw.toString("utf8"));
    const one = { method: request.method ?? "", path: request.url ?? "", key: request.headers.authorization?.replace("Bearer ", "") ?? null, body, raw };
    asked.push({ ...one, body: request.headers["idempotency-key"] === undefined ? body : { ...(body as object), idempotency: request.headers["idempotency-key"] } });
    const [status, sent] = answer(one, url);
    if (Buffer.isBuffer(sent)) return void response.writeHead(status).end(sent);
    response.writeHead(status, { "content-type": "application/json" }).end(sent === null ? undefined : JSON.stringify(sent));
  });
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const cwd = tmp("clicheck-");

interface Ran {
  code: number | null;
  out: string;
  err: string;
}

function cli(args: string[], env: Record<string, string> = {}, input = ""): Promise<Ran> {
  const child = spawn(process.execPath, ["--import", TSX, BIN, ...args], { cwd, env: { PATH: process.env["PATH"] ?? "", REEMOAT_SERVER: url, REEMOAT_API_KEY: KEY, ...env } });
  let out = "";
  let err = "";
  child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => (err += chunk.toString()));
  child.stdin.end(input);
  return new Promise((resolve) => child.on("close", (code) => resolve({ code, out, err })));
}

const last = (method: string): Asked | undefined => asked.findLast((one) => one.method === method);
const parsed = (ran: Ran): any => JSON.parse(ran.out);

process.stdout.write("\nwho, where and how it is refused\n");
check("no command is a usage error", (await cli([])).code, 2);
check("an unknown flag is one too", (await cli(["machines", "--nope", "x"])).code, 2);
check("no server is one too", (await cli(["machines"], { REEMOAT_SERVER: "" })).code, 2);
const bad = await cli(["machines", "--json"], { REEMOAT_API_KEY: "rk_wrong" });
check("a refused key is exit 1, in the envelope with --json", [bad.code, parsed(bad).error.code], [1, "invalid_api_key"]);
check("a server that is not there is exit 5", (await cli(["machines"], { REEMOAT_SERVER: "http://127.0.0.1:1" })).code, 5);
const listed = await cli(["machines"]);
check("the only workspace needs no naming", [listed.code, listed.out.trim()], [0, "m_1  online  laptop"]);
check("and the key goes as a bearer, to nothing but the one address", asked.every((one) => one.key === KEY || one.key === "rk_wrong"), true);
spaces = [...spaces, { id: "w_2", name: "Two", slug: "two", prefix: "TWO", role: "member" }];
check("of two, one has to be named", (await cli(["machines"])).code, 1);
check("by --workspace", (await cli(["machines", "--workspace", "one"])).code, 0);
check("or by the environment", (await cli(["agents"], { REEMOAT_WORKSPACE: "w_1" })).out.trim(), "a_1  online  helper");
spaces = spaces.slice(0, 1);
check("workspaces, projects and members list", [(await cli(["workspaces"])).out.trim(), (await cli(["projects"])).out.trim(), (await cli(["members"])).out.trim()], ["one  w_1  owner  One", "p_1  Site", "u_1  owner  Ann  ann@example.com"]);

process.stdout.write("\ntasks\n");
const added = await cli(["task", "add", "--title", "New", "--brief", "Do it", "--project", "site", "--assignee", "helper", "--label", "bug", "--priority", "high", "--parent", "ONE-12", "--due", "2030-01-02", "--key", "ci-1", "--json"]);
check("task add sends names as ids, the key in its header", [added.code, last("POST")?.body], [0, { title: "New", description: "Do it", priority: "high", projectId: "p_1", parentId: "t_1", dueOn: "2030-01-02", labelIds: ["l_1"], agentId: "a_1", idempotency: "ci-1" }]);
const mine = await cli(["task", "list", "--mine", "--json"]);
check("task list --mine", parsed(mine).tasks.map((one: any) => one.key), ["ONE-13"]);
const plainList = await cli(["task", "list", "--assignee", "helper"]);
check("a title cannot steer the terminal", plainList.out.trim(), "ONE-12  todo  none  Fix [31m it");
check("a key, a number and an id name one task", [(await cli(["task", "get", "one-12"])).code, (await cli(["task", "get", "12"])).code, (await cli(["task", "get", "t_1"])).code, (await cli(["task", "get", "TWO-12"])).code], [0, 0, 0, 1]);
await cli(["task", "move", "ONE-12", "--to", "done"]);
check("move", last("PATCH")?.body, { status: "done" });
await cli(["task", "assign", "12", "me"]);
check("assign me", last("PATCH")?.body, { personId: "u_1" });
await cli(["task", "assign", "12", "none"]);
check("assign none", last("PATCH")?.body, { agentId: null, personId: null, squadId: null });
await cli(["task", "edit", "12", "--brief-file", "-", "--due", "none"], {}, "from stdin");
check("edit, the brief from stdin", last("PATCH")?.body, { description: "from stdin", dueOn: null });
await cli(["task", "comment", "12", "well", "done", "--reply", "c_0"]);
check("comment and reply", last("POST")?.body, { text: "well done", parentId: "c_0" });
check("history and rm", [(await cli(["task", "history", "12"])).out.trim(), (await cli(["task", "rm", "12"])).out.trim()], ["1970-01-01T00:00:00.000Z  created", "deleted t_1"]);
check("wait is met by a status", (await cli(["task", "wait", "12", "--until", "todo"])).code, 0);
check("or by the run having finished", (await cli(["task", "wait", "12", "--until", "run finished"])).code, 0);
check("and times out with 6", (await cli(["task", "wait", "12", "--until", "done", "--timeout", "1", "--interval", "1"])).code, 6);

process.stdout.write("\nruns, chat, documents, files\n");
check("run list", (await cli(["run", "list", "12"])).out.trim(), "r_1  succeeded  a_1  1970-01-01T00:00:00.000Z");
check("run show --follow prints what happens, then how it ended", (await cli(["run", "show", "r_1", "--follow"])).out.trim(), "1  text  working\nr_1  succeeded");
check("a refused cancel is exit 1", (await cli(["run", "cancel", "r_1"])).code, 1);
const said = await cli(["chat", "helper", "what", "is", "it", "--wait"]);
check("chat --wait prints the answer", [said.code, said.out.trim(), last("POST")?.body], [0, "forty-two", { text: "what is it" }]);
chatRun = "failed";
check("a failed run is exit 1", (await cli(["chat", "helper", "again", "--wait"])).code, 1);
check("doc list and get", [(await cli(["doc", "list"])).out.trim(), (await cli(["doc", "get", "1"])).out.trim()], ["1  doc_1  Notes", "hello"]);
writeFileSync(join(cwd, "page.md"), "# Page\n");
await cli(["doc", "put", "page.md"]);
check("doc put makes one named after the file", last("POST")?.body, { title: "page", content: "# Page\n" });
await cli(["doc", "put", "-", "--doc", "1"], {}, "new text");
check("doc put --doc writes over the revision read", last("PATCH")?.body, { content: "new text", baseRevision: 3 });
const put = await cli(["file", "put", "12", "page.md"]);
check("file put uploads and attaches", [put.code, asked.findLast((one) => one.path.includes("name=page.md"))?.raw.toString(), last("POST")?.body], [0, "# Page\n", { fileIds: ["f_1"] }]);
const got = await cli(["file", "get", "f_1"]);
check("file get keeps the server's name to this folder", [got.out.trim(), readFileSync(join(cwd, "hidden-out.txt"), "utf8")], ["hidden-out.txt", "bytes"]);
check("and never writes over a file unasked", (await cli(["file", "get", "f_1"])).code, 1);
check("-o - is stdout", (await cli(["file", "get", "f_1", "-o", "-"])).out, "bytes");

process.stdout.write("\nthe library\n");
const workspace = await Reemoat.create({ server: url, apiKey: KEY }).workspace();
check("typed and the same", [(await workspace.tasks.list({ personId: "u_1" })).map((one) => one.key), (await workspace.agents()).map((one) => one.name)], [["ONE-13"], ["helper"]]);
const thrown = await workspace.runs.cancel("r_1").catch((error: unknown) => error);
check("a refusal is a ReemoatError", thrown instanceof ReemoatError && [thrown.status, thrown.code], [409, "run_finished"]);

server.closeAllConnections();
server.close();
process.stdout.write(failures === 0 ? "\nclicheck: all passed\n" : `\nclicheck: ${failures} failed\n`);
process.exit(failures === 0 ? 0 : 1);
