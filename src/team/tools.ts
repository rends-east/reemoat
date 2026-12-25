import { randomUUID } from "node:crypto";
import { constants, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { lstat, open, realpath, unlink, type FileHandle } from "node:fs/promises";
import { basename, extname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** What one run may do on the team server. The token stays in this object: nothing here writes, logs or answers it. */
export interface TeamGrant {
  token: string;
  workspace: string;
  /** Null for a turn of a chat. */
  task: string | null;
  chat?: string;
  /** The agent's working folder: what it may attach lies under it. */
  folder: string;
}

export type TeamToolResult = { ok: true; answer: Record<string, unknown> } | { ok: false; message: string };

const TIMEOUT_MS = 30_000;
const ANSWER_BYTES = 8 * 1024 * 1024;
const TRANSFER_MS = 10 * 60_000;
const FILE_BYTES = 100 * 1024 * 1024;
const FILES_MAX = 20;
const LIST_MAX = 100;
const NAMED_MAX = 30;
const PRIORITIES = ["urgent", "high", "medium", "low", "none"];
/** A file system takes 255 bytes of a name, and a suffix is still to be added. */
const NAME_BYTES = 200;
const STATUSES = ["backlog", "todo", "in_progress", "in_review", "done", "blocked", "cancelled"];
const ALWAYS_LOAD = { "anthropic/alwaysLoad": true };

const text = (description: string): Record<string, unknown> => ({ type: "string", description });
const TASK = text("A task's id; left out, the task you are working on. In a chat there is none, so give it.");

function tool(name: string, description: string, properties: Record<string, unknown>, required: string[] = [], readOnly = false): Record<string, unknown> {
  return {
    name,
    description,
    inputSchema: { type: "object", properties, required, additionalProperties: false },
    ...(readOnly ? { annotations: { readOnlyHint: true } } : {}),
    _meta: ALWAYS_LOAD,
  };
}

const PLACE = {
  priority: { type: "string", enum: PRIORITIES },
  parentId: { type: ["string", "null"], description: "The task this is a part of." },
  stage: { type: ["integer", "null"], description: "Its step under the parent; a lower one is done first." },
  blockedBy: { type: "array", items: { type: "string" }, description: "Ids of the tasks it waits for; replaces the list." },
  labels: { type: "array", items: { type: "string" }, description: "Label names; replaces the list." },
};

export const TEAM_TOOLS = [
  tool(
    "team_read",
    "Read a task of your team's workspace: the task with its runs, and its comments, oldest first.",
    { taskId: TASK, thread: text("Only the thread of this top-level comment."), since: { type: "integer", description: "Only comments since this time, in milliseconds." } },
    [],
    true,
  ),
  tool(
    "team_search",
    "Find tasks by words in their title, description or comments.",
    { q: { type: "string" }, closed: { type: "boolean", description: "Also done and cancelled ones." }, projectId: { type: "string" }, limit: { type: "integer" } },
    ["q"],
    true,
  ),
  tool("team_people", "List the workspace's members and agents, each with the `mention` to paste into a comment or a description to name them.", {}, [], true),
  tool("team_file_get", "Save a file of a task or comment to a private folder of this run and answer its path. The folder goes when the run ends.", { fileId: text("The file's id.") }, [
    "fileId",
  ]),
  tool(
    "team_comment",
    "Write a comment on a task. Mentioning an agent starts it, so mention one only when you want it to act. `progress: true` marks a note on work still going on.",
    {
      text: text("The comment, in Markdown; may be empty when files are attached."),
      replyTo: text("The id of the comment this answers."),
      taskId: TASK,
      progress: { type: "boolean" },
      files: { type: "array", items: { type: "string" }, maxItems: FILES_MAX, description: "Paths of files to attach, each a file under your working folder or one team_file_get saved." },
    },
    ["text"],
  ),
  tool("team_task_update", "Change a task.", {
    taskId: TASK,
    title: { type: "string" },
    description: { type: "string" },
    status: { type: "string", enum: STATUSES },
    ...PLACE,
  }),
  tool(
    "team_task_create",
    "Make a new task in the workspace. Given an agentId and a status that is not parked or finished, that agent starts on it.",
    {
      title: { type: "string" },
      description: { type: "string" },
      status: { type: "string", enum: STATUSES },
      agentId: text("An agent's id, from team_people."),
      projectId: { type: "string" },
      files: { type: "array", items: { type: "string" }, maxItems: FILES_MAX, description: "Paths of files to copy to the task." },
      ...PLACE,
    },
    ["title"],
  ),
];

const CHAT_TOOLS = [
  tool("team_chat_history", "Read earlier messages of this chat, newest first; `next` of an answer is the `before` for older ones.", { before: { type: "string" } }, [], true),
  tool("team_chat_file", "Send a file to your user: it goes with your answer in this chat.", { path: text("A file under your working folder or one team_file_get saved.") }, ["path"]),
];

export const teamTools = (chat: boolean): Record<string, unknown>[] => (chat ? [...TEAM_TOOLS, ...CHAT_TOOLS] : TEAM_TOOLS);

export const TEAM_TOOL_NAMES: readonly string[] = teamTools(true).map((one) => one["name"] as string);

export const teamInstructions = (chat: boolean): string =>
  (chat
    ? "You are in a chat with a person of a team's workspace: what you say is the answer to them. team_chat_history reads earlier messages, team_chat_file sends " +
      "them a file, and team_task_create makes a task when they ask for one. team_read, team_comment and team_task_update need a taskId here. "
    : "You are working on a task of a team's workspace. The team_ tools read and write it: team_read for the task and its comments, team_people for who " +
      "can be mentioned, team_comment to answer or report, team_task_update and team_task_create for tasks. ") + "They work only while this run lasts.";

class Refused extends Error {}

type Args = Record<string, unknown>;

function string(args: Args, name: string): string | undefined {
  const value = args[name];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new Refused(`bad_request: ${name} must be a string`);
  return value;
}

/** An id goes into a path, so it is held to the characters ids are made of. */
function id(args: Args, name: string): string | undefined {
  const value = string(args, name);
  if (value !== undefined && !/^[A-Za-z0-9_-]{1,100}$/.test(value)) throw new Refused(`bad_request: ${name} is not an id`);
  return value;
}

function required(value: string | undefined, name: string): string {
  if (value === undefined) throw new Refused(`bad_request: ${name} is required`);
  return value;
}

const given = (args: Args, names: string[]): Args => Object.fromEntries(names.flatMap((name) => (string(args, name) === undefined ? [] : [[name, args[name]]])));

function ids(value: unknown, name: string): string[] {
  if (!Array.isArray(value) || value.length > LIST_MAX || !value.every((one) => typeof one === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(one))) {
    throw new Refused(`bad_request: ${name} must be a list of ids`);
  }
  return value as string[];
}

function whole(args: Args, name: string): number | null | undefined {
  const value = args[name];
  if (value === undefined || value === null) return value;
  if (typeof value !== "number" || !Number.isSafeInteger(value)) throw new Refused(`bad_request: ${name} must be a whole number`);
  return value;
}

/** A mention is a link whose name may not close it early. */
const mention = (kind: "member" | "agent", name: string, to: string): string => `[@${name.replace(/[[\]\\\r\n]+/g, " ").trim() || to}](mention://${kind}/${to})`;

const rows = (value: unknown): Args[] => (Array.isArray(value) ? (value as Args[]) : []);

async function bounded(response: Response): Promise<string> {
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for await (const chunk of response.body ?? []) {
    bytes += chunk.length;
    if (bytes > ANSWER_BYTES) throw new Refused("too_large: the answer is too long; ask for one thread, or for what is newer than `since`");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function inside(folder: string, path: string): boolean {
  const way = relative(folder, path);
  return way !== "" && way !== ".." && !way.startsWith(`..${sep}`) && !isAbsolute(way);
}

/** The last part of a name from elsewhere: it may not leave the folder it is put in. */
function safeName(name: unknown): string {
  const last = (String(name ?? "").split(/[/\\]/).pop() ?? "").replace(/[\p{Cc}\p{Cs}]/gu, "");
  if (last === "." || last === ".." || last === "") return "file";
  const kept = extname(last);
  const end = Buffer.byteLength(kept) <= 20 ? kept : "";
  let stem = Array.from(last.slice(0, last.length - end.length));
  while (Buffer.byteLength(stem.join("") + end) > NAME_BYTES) stem = stem.slice(0, -1);
  return stem.join("") + end;
}

interface Opened {
  handle: FileHandle;
  name: string;
  size: number;
}

/** What is checked is the file that was opened, not the path that led to it. */
async function attachable(path: string, working: string, folders: string[]): Promise<Opened> {
  const refused = (why: string): Refused => new Refused(`bad_request: ${path}: ${why}`);
  const named = resolve(working, path);
  const real = await realpath(named).catch(() => {
    throw refused("there is no such file");
  });
  if (!folders.some((folder) => inside(folder, real))) throw refused("only a file under your working folder can be attached");
  // Unblocking, so that a pipe with no writer is refused and not waited for.
  const handle = await open(real, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW).catch(() => {
    throw refused("cannot be read");
  });
  try {
    const held = await handle.stat();
    if (!held.isFile()) throw refused("not a regular file");
    const still = (await realpath(real)) === real ? await lstat(real) : null;
    if (still === null || still.ino !== held.ino || still.dev !== held.dev) throw refused("was changed while it was being opened");
    if (held.size === 0) throw refused("is empty");
    if (held.size > FILE_BYTES) throw new Refused(`file_too_large: ${path}: over 100 MiB`);
    return { handle, name: safeName(basename(named)), size: held.size };
  } catch (error) {
    await handle.close();
    throw error instanceof Refused ? error : refused("cannot be read");
  }
}

/** A new file of this name, or of the next free one: nothing already there is written over. */
async function create(folder: string, name: string): Promise<{ path: string; handle: FileHandle }> {
  const end = extname(name);
  const stem = name.slice(0, name.length - end.length);
  for (let n = 1; ; n += 1) {
    const path = join(folder, n === 1 ? name : `${stem}-${n}${end}`);
    try {
      return { path, handle: await open(path, "wx", 0o600) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" || n >= 100) throw new Refused("failed: the file could not be saved on this machine");
    }
  }
}

interface Held {
  grant: TeamGrant;
  over: AbortController;
  /** Where this run's downloads go, made at the first one. */
  folder: string | null;
}

export class TeamDesk {
  private readonly held = new Map<string, Held>();

  private constructor(
    private readonly url: string,
    private readonly files: string,
    private readonly localOnly: () => boolean,
  ) {}

  /** While `localOnly` answers true the machine calls nobody outside, so every tool refuses. */
  static open(options: { url: string; files: string; localOnly?: () => boolean }): TeamDesk {
    // A daemon that died left its runs' downloads here.
    rmSync(options.files, { recursive: true, force: true });
    return new TeamDesk(options.url.trim().replace(/\/+$/, ""), resolve(options.files), options.localOnly ?? (() => false));
  }

  /** The session's tools work for this run until the returned function is called. */
  grant(sessionId: string, grant: TeamGrant): () => void {
    const mine: Held = { grant, over: new AbortController(), folder: null };
    this.held.get(sessionId)?.over.abort();
    this.held.set(sessionId, mine);
    return () => {
      mine.over.abort();
      if (mine.folder !== null) rmSync(mine.folder, { recursive: true, force: true });
      mine.folder = null;
      if (this.held.get(sessionId) === mine) this.held.delete(sessionId);
    };
  }

  async call(sessionId: string, name: string, args: Args): Promise<TeamToolResult> {
    const held = this.held.get(sessionId);
    if (held === undefined) return { ok: false, message: "run_over: the run these tools were given for is over" };
    try {
      if (this.localOnly()) return { ok: false, message: "unreachable: this machine is kept to its owner's own computer" };
      return { ok: true, answer: await this.run(held, name, args) };
    } catch (error) {
      if (held.over.signal.aborted) return { ok: false, message: "run_over: the run these tools were given for is over" };
      // Only our own words: a fetch's error is not repeated to the agent.
      const message = error instanceof Refused ? error.message : "unreachable: the team server did not answer";
      return { ok: false, message: message.replaceAll(held.grant.token, "[hidden]") };
    }
  }

  private async run(held: Held, name: string, args: Args): Promise<Record<string, unknown>> {
    const task = (): string => required(id(args, "taskId") ?? held.grant.task ?? undefined, "taskId");
    const chat = (): string => {
      if (held.grant.chat === undefined) throw new Refused(`bad_request: no tool called ${name}`);
      return held.grant.chat;
    };
    switch (name) {
      case "team_read": {
        const query = new URLSearchParams();
        const thread = id(args, "thread");
        if (thread !== undefined) query.set("thread", thread);
        const since = args["since"];
        if (since !== undefined && since !== null) {
          if (typeof since !== "number" || !Number.isSafeInteger(since) || since < 0) throw new Refused("bad_request: since must be a time in milliseconds");
          query.set("since", String(since));
        }
        const at = `/tasks/${task()}`;
        const [read, said] = await Promise.all([this.ask(held, "GET", at), this.ask(held, "GET", `${at}/comments${query.size === 0 ? "" : `?${query}`}`)]);
        return { task: read, comments: said["comments"], truncated: said["truncated"] };
      }
      case "team_search": {
        const query = new URLSearchParams({ q: required(string(args, "q"), "q") });
        const closed = args["closed"];
        if (closed !== undefined && closed !== null && typeof closed !== "boolean") throw new Refused("bad_request: closed must be true or false");
        if (closed === true) query.set("closed", "1");
        const project = id(args, "projectId");
        if (project !== undefined) query.set("projectId", project);
        const limit = whole(args, "limit");
        if (typeof limit === "number") query.set("limit", String(limit));
        const found = await this.ask(held, "GET", `/search?${query}`);
        const tasks = rows(found["tasks"]).map(({ task: one, where, excerpt }) => {
          const { key, id: taskId, title, status } = (one ?? {}) as Args;
          return { key, id: taskId, title, status, where, excerpt };
        });
        return { tasks, more: found["more"] };
      }
      case "team_people": {
        const [members, agents] = await Promise.all([this.ask(held, "GET", "/members"), this.ask(held, "GET", "/agents")]);
        return {
          members: rows(members["members"]).map((one) => ({ name: one["name"], mention: mention("member", String(one["name"]), String(one["userId"])) })),
          agents: rows(agents["agents"]).map((one) => ({ id: one["id"], name: one["name"], mention: mention("agent", String(one["name"]), String(one["id"])) })),
        };
      }
      case "team_chat_history": {
        const at = `/chats/${chat()}/messages`;
        const before = args["before"];
        if (before === undefined || before === null) return this.ask(held, "GET", at);
        if (!/^[A-Za-z0-9_.:-]{1,100}$/.test(String(before))) throw new Refused("bad_request: before must be the `next` of an earlier answer");
        return this.ask(held, "GET", `${at}?before=${encodeURIComponent(String(before))}`);
      }
      case "team_chat_file": {
        chat();
        const [fileId] = await this.upload(held, [required(string(args, "path"), "path")], "&answer=1");
        return { fileId, goes: "with your answer" };
      }
      case "team_file_get":
        return this.fetchFile(held, required(id(args, "fileId"), "fileId"));
      case "team_comment": {
        const progress = args["progress"];
        if (progress !== undefined && progress !== null && typeof progress !== "boolean") throw new Refused("bad_request: progress must be true or false");
        const body = { text: required(string(args, "text"), "text"), parentId: id(args, "replyTo"), kind: progress === true ? "progress_update" : undefined };
        const at = `/tasks/${task()}/comments`;
        const fileIds = await this.upload(held, args["files"]);
        return this.ask(held, "POST", at, fileIds.length === 0 ? body : { ...body, fileIds }, { "idempotency-key": randomUUID() });
      }
      case "team_task_update": {
        const at = `/tasks/${task()}`;
        const change = { ...given(args, ["title", "description", "status"]), ...(await this.placed(held, args)) };
        const { outcome, ...changed } = await this.ask(held, "PATCH", at, change);
        return { task: changed, outcome: outcome ?? null };
      }
      case "team_task_create": {
        required(string(args, "title"), "title");
        const wanted = { ...given(args, ["title", "description", "status", "agentId", "projectId"]), ...(await this.placed(held, args)) };
        const fileIds = await this.upload(held, args["files"]);
        const { outcome, ...made } = await this.ask(held, "POST", "/tasks", fileIds.length === 0 ? wanted : { ...wanted, fileIds });
        return { task: made, outcome: outcome ?? null };
      }
      default:
        throw new Refused(`bad_request: no tool called ${name}`);
    }
  }

  /** Where a task stands among the others; a null clears, and labels go as the ids their names have. */
  private async placed(held: Held, args: Args): Promise<Args> {
    const out: Args = {};
    const priority = string(args, "priority");
    if (priority !== undefined) out["priority"] = priority;
    if (args["parentId"] !== undefined) out["parentId"] = id(args, "parentId") ?? null;
    const stage = whole(args, "stage");
    if (stage !== undefined) out["stage"] = stage;
    if (args["blockedBy"] !== undefined && args["blockedBy"] !== null) out["blockedBy"] = ids(args["blockedBy"], "blockedBy");
    const labels = args["labels"];
    if (labels === undefined || labels === null) return out;
    if (!Array.isArray(labels) || labels.length > LIST_MAX || !labels.every((one) => typeof one === "string")) throw new Refused("bad_request: labels must be a list of names");
    const known = labels.length === 0 ? [] : rows((await this.ask(held, "GET", "/labels"))["labels"]);
    out["labelIds"] = (labels as string[]).map((name) => {
      const label = known.find((one) => String(one["name"]).toLowerCase() === name.trim().toLowerCase());
      if (label !== undefined) return label["id"];
      const some = known.slice(0, NAMED_MAX).map((one) => String(one["name"])).join(", ");
      throw new Refused(`bad_request: there is no label called ${JSON.stringify(name)}; ${some === "" ? "there are none" : `there are: ${some}`}`);
    });
    return out;
  }

  private async upload(held: Held, files: unknown, more = ""): Promise<string[]> {
    if (files === undefined || files === null) return [];
    if (!Array.isArray(files) || files.length > FILES_MAX || !files.every((one) => typeof one === "string" && one !== "")) {
      throw new Refused(`bad_request: files must be at most ${FILES_MAX} paths`);
    }
    const working = await realpath(held.grant.folder);
    const folders = held.folder === null ? [working] : [working, await realpath(held.folder)];
    const opened: Opened[] = [];
    try {
      // All are opened before any is sent, so one that is refused sends nothing.
      for (const path of files as string[]) opened.push(await attachable(path, working, folders));
      const ids: string[] = [];
      for (const one of opened) {
        const body = one.handle.createReadStream({ start: 0, end: one.size - 1, autoClose: false });
        try {
          const headers = { "content-type": "application/octet-stream", "content-length": String(one.size) };
          const made = await this.answer(held, await this.send(held, "POST", `/files?name=${encodeURIComponent(one.name)}${more}`, { body, headers, ms: TRANSFER_MS }));
          if (typeof made["id"] !== "string") throw new Refused("failed: the team server named no file");
          ids.push(made["id"]);
        } finally {
          body.destroy();
        }
      }
      return ids;
    } finally {
      for (const one of opened) await one.handle.close().catch(() => undefined);
    }
  }

  private async fetchFile(held: Held, fileId: string): Promise<Record<string, unknown>> {
    const file = await this.ask(held, "GET", `/files/${fileId}`);
    const response = await this.send(held, "GET", `/files/${fileId}/content?download=1`, { ms: TRANSFER_MS });
    if (!response.ok || response.body === null) return this.answer(held, response);
    held.over.signal.throwIfAborted();
    if (held.folder === null) {
      mkdirSync(this.files, { recursive: true, mode: 0o700 });
      held.folder = mkdtempSync(join(this.files, "run-"));
    }
    const made = await create(held.folder, safeName(file["name"]));
    let size = 0;
    let whole = false;
    try {
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > FILE_BYTES) throw new Refused("file_too_large: over 100 MiB");
        await made.handle.writeFile(chunk);
      }
      whole = true;
    } finally {
      await made.handle.close();
      if (!whole) await unlink(made.path).catch(() => undefined);
    }
    return { path: made.path, name: basename(made.path), size, type: file["type"] };
  }

  private async ask(held: Held, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Args> {
    const json = body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json", ...headers } };
    return this.answer(held, await this.send(held, method, path, { ...json, ms: TIMEOUT_MS }));
  }

  /** The only place the token leaves from, and it goes to the team server alone. */
  private send(held: Held, method: string, path: string, more: { body?: string | NodeJS.ReadableStream; headers?: Record<string, string>; ms: number }): Promise<Response> {
    const { grant, over } = held;
    return fetch(`${this.url}/team/v1/workspaces/${encodeURIComponent(grant.workspace)}${path}`, {
      method,
      headers: { authorization: `Bearer ${grant.token}`, ...more.headers },
      body: (more.body ?? null) as string | null,
      ...(more.body === undefined || typeof more.body === "string" ? {} : { duplex: "half" }),
      // Followed, the token would go wherever the answer points.
      redirect: "error",
      signal: AbortSignal.any([over.signal, AbortSignal.timeout(more.ms)]),
    });
  }

  private async answer(held: Held, response: Response): Promise<Args> {
    const said = (await bounded(response)).replaceAll(held.grant.token, "[hidden]");
    let read: unknown = null;
    try {
      read = JSON.parse(said);
    } catch {
      // Not the team server's own answer, which is always JSON.
    }
    const answer = typeof read === "object" && read !== null && !Array.isArray(read) ? (read as Args) : null;
    if (response.ok && answer !== null) return answer;
    const error = answer?.["error"] as { code?: unknown; message?: unknown } | undefined;
    if (typeof error?.code === "string") throw new Refused(`${error.code}: ${String(error.message ?? "")}`);
    throw new Refused(`failed: the team server answered ${response.status}`);
  }
}
