import { createHash } from "node:crypto";
import { propertyWords, type PropertyValues, type TeamProperty } from "@reemoat/protocol";
import { Refusal } from "./refusal.js";

/** The tools and resources. Each one asks the page's own routes, as the person; nothing here reads the database. */

/** The most a tool's answer takes, in bytes. */
export const ANSWER_MAX = 60_000;
const BUDGET = 56_000;
const TEXT_BUDGET = 30_000;
const COMMENT_CHARS = 4_000;
const PINNED_CHARS = 1_000;
const EXCERPT_CHARS = 300;

/** A request of the page's, made within this process. */
export type Inner = (path: string, init: RequestInit) => Response | Promise<Response>;

export class ToolError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly detail: unknown = null,
  ) {
    super(message);
  }
}

type Json = Record<string, any>;

interface Property {
  type: "string" | "integer" | "boolean" | "array" | "object";
  description?: string;
  items?: object;
  enum?: string[];
  /** `null` takes the value away. */
  clears?: boolean;
}

export interface Done {
  value: unknown;
  /** The id of what was read or written, for the log. */
  target: string | null;
}

export interface Tool {
  name: string;
  write: boolean;
  description: string;
  input: { type: "object"; properties: Record<string, object>; required: string[]; additionalProperties: false };
  fields: Record<string, Property>;
  required: string[];
  run(tools: Tools, args: Json): Promise<Done>;
}

const bytes = (value: unknown): number => Buffer.byteLength(JSON.stringify(value) ?? "");

export function toolResult(value: unknown, error = false): { content: { type: "text"; text: string }[]; isError?: true } {
  let text = JSON.stringify(value);
  if (Buffer.byteLength(text) > ANSWER_MAX) {
    text = JSON.stringify({ error: { code: "result_too_large", message: "the answer does not fit; ask for less" } });
    error = true;
  }
  return { content: [{ type: "text", text }], ...(error ? { isError: true as const } : {}) };
}

/** Not between the two halves of a character. */
const whole = (text: string, end: number): number => (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1] ?? "") ? end - 1 : end);

function clip(text: string, chars: number): { text: string; truncated?: true } {
  return text.length <= chars ? { text } : { text: text.slice(0, whole(text, chars)), truncated: true };
}

const digestOf = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 16);

/** A part of a long text from `offset`, at most `budget` bytes as written; `digest` tells whether it changed between parts. */
function part(text: string, args: Json, budget = TEXT_BUDGET): { content: string; offset: number; digest: string; next_offset?: number } {
  const offset = Math.min(Math.max(0, (args["offset"] as number | undefined) ?? 0), text.length);
  const digest = digestOf(text);
  if (offset > 0 && args["digest"] !== undefined && args["digest"] !== digest) throw new ToolError("text_changed", "the text changed since the first part; read it again from the start");
  let end = whole(text, Math.min(text.length, offset + budget));
  while (bytes(text.slice(offset, end)) > budget) end = whole(text, offset + Math.floor(((end - offset) * budget * 0.95) / bytes(text.slice(offset, end))));
  return { content: text.slice(offset, end), offset, digest, ...(end < text.length ? { next_offset: end } : {}) };
}

/** As many of `items` as the limit and the room allow. */
function fill<T>(items: T[], limit: number, room: number): T[] {
  const taken: T[] = [];
  let used = 0;
  for (const item of items.slice(0, limit)) {
    used += bytes(item) + 1;
    if (used > room && taken.length > 0) break;
    taken.push(item);
  }
  return taken;
}

function page<T>(items: T[], args: Json, limit: number): { items: T[]; total: number; next_offset?: number } {
  const offset = Math.max(0, (args["offset"] as number | undefined) ?? 0);
  const taken = fill(items.slice(offset), limit, BUDGET);
  return { items: taken, total: items.length, ...(offset + taken.length < items.length ? { next_offset: offset + taken.length } : {}) };
}

/** What comes after the one `cursor` names. */
function after<T extends { id: string }>(items: T[], cursor: unknown): T[] {
  if (cursor === undefined) return items;
  const at = items.findIndex((one) => one.id === cursor);
  if (at < 0) throw new ToolError("bad_cursor", "there is no such place to continue from; read again from the start");
  return items.slice(at + 1);
}

const limitOf = (args: Json, otherwise: number, max: number): number => Math.min(max, Math.max(1, (args["limit"] as number | undefined) ?? otherwise));

/** An id goes into a path, so nothing but an id does. */
function idOf(value: string, what: string): string {
  if (!/^\w{1,100}$/.test(value)) throw new ToolError("not_found", `there is no such ${what}`);
  return value;
}

const query = (values: Record<string, string | number | null | undefined>): string => {
  const read = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value !== null && value !== undefined) read.set(key, String(value));
  const text = read.toString();
  return text === "" ? "" : `?${text}`;
};

export interface Workspace {
  id: string;
  slug: string;
  name: string;
  prefix: string;
  role: string;
}

export class Tools {
  /** The workspace this call worked in, for the log. */
  used: string | null;

  private constructor(
    private readonly inner: Inner,
    readonly pinned: string | null,
    readonly userId: string,
    private readonly bound: boolean,
  ) {
    this.used = pinned;
  }

  static create(inner: Inner, pinned: string | null, userId: string, bound = false): Tools {
    return new Tools(inner, pinned, userId, bound);
  }

  async ask(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Json> {
    const response = await this.inner(path, {
      method,
      headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (response.ok) return response.status === 204 ? {} : ((await response.json()) as Json);
    const read = (await response.json().catch(() => ({}))) as { error?: { code?: string; message?: string; detail?: unknown } };
    let detail = read.error?.detail ?? null;
    // A conflict carries the whole text back; the revision is what is needed.
    const current = (detail as Json | null)?.["current"] as Json | undefined;
    if (current !== undefined) detail = { ...(detail as Json), current: { revision: current["revision"], title: current["title"] } };
    if (bytes(detail) > 4_000) detail = null;
    throw new Refusal(response.status as 400, read.error?.code ?? "failed", read.error?.message ?? "the request failed", detail);
  }

  async workspaces(): Promise<Workspace[]> {
    const all = (await this.ask("GET", "/workspaces"))["workspaces"] as Workspace[];
    return this.pinned === null ? all : all.filter((one) => one.id === this.pinned);
  }

  /** The workspace named, else the one held to, else the only one. */
  async workspace(args: Json): Promise<Workspace> {
    const all = await this.workspaces();
    const wanted = args["workspace"] as string | undefined;
    const found = wanted === undefined ? (all.length === 1 ? all[0] : undefined) : all.find((one) => one.id === wanted || one.slug === wanted);
    if (found === undefined) {
      const list = all.map(({ id, slug, name }) => ({ id, slug, name }));
      if (wanted === undefined) throw new ToolError("workspace_required", "name the workspace", { workspaces: list });
      throw new ToolError(this.pinned === null ? "not_found" : this.bound ? "key_workspace" : "wrong_workspace", "there is no such workspace here", { workspaces: list });
    }
    this.used = found.id;
    return found;
  }

  /** The arguments, each as its tool says it is. */
  checked(tool: Tool, args: Json): Json {
    for (const [key, value] of Object.entries(args)) {
      const field = tool.fields[key];
      const bad = (why: string): ToolError => new ToolError("bad_request", `${key} ${why}`);
      if (field === undefined) throw bad("is not an argument of this tool");
      if (value === null) {
        if (field.clears !== true) throw bad("may not be null");
        continue;
      }
      const fits =
        field.type === "array"
          ? Array.isArray(value)
          : field.type === "integer"
            ? Number.isSafeInteger(value)
            : field.type === "object"
              ? typeof value === "object" && !Array.isArray(value)
              : typeof value === (field.type === "boolean" ? "boolean" : "string");
      if (!fits) throw bad(`must be ${field.type === "array" ? "a list" : field.type === "integer" ? "a whole number" : field.type === "object" ? "an object" : `a ${field.type}`}`);
      if (field.enum !== undefined && !field.enum.includes(value as string)) throw bad(`is one of ${field.enum.join(", ")}`);
    }
    for (const key of tool.required) if (args[key] === undefined) throw new ToolError("bad_request", `${key} is required`);
    return args;
  }

  /** A task by id, key like ID-12, or number. */
  async taskId(w: Workspace, ref: string): Promise<string> {
    const named = /^(?:[A-Za-z0-9]{1,10}-)?(\d{1,9})$/.exec(ref.trim());
    if (named === null) return idOf(ref, "task");
    const key = /^\d+$/.test(ref.trim()) ? `${w.prefix}-${named[1]}` : ref.trim();
    const found = (await this.ask("GET", `/workspaces/${w.id}/search${query({ q: key, closed: 1 })}`))["tasks"] as Json[];
    const hit = found.find((one) => String(one["task"]["key"]).toLowerCase() === key.toLowerCase());
    if (hit === undefined) throw new ToolError("not_found", "there is no such task");
    return hit["task"]["id"] as string;
  }

  async project(w: Workspace, ref: string): Promise<Json> {
    const all = (await this.ask("GET", `/workspaces/${w.id}/projects`))["projects"] as Json[];
    const byId = all.find((one) => one["id"] === ref);
    if (byId !== undefined) return byId;
    const named = all.filter((one) => String(one["name"]).toLowerCase() === ref.trim().toLowerCase());
    if (named.length > 1) throw new ToolError("ambiguous", "several projects have that name; use the id", { ids: named.map((one) => one["id"]) });
    if (named[0] === undefined) throw new ToolError("not_found", "there is no such project");
    return named[0];
  }
}

/** Turns a task's values, kept by id, into values by name; asks nothing where no task has any. */
async function propertyNames(tools: Tools, w: Workspace, tasks: Json[]): Promise<(task: Json) => Json> {
  if (tasks.every((task) => Object.keys(task["properties"] ?? {}).length === 0)) return () => ({});
  const all = (await tools.ask("GET", `/workspaces/${w.id}/properties`))["properties"] as TeamProperty[];
  const members = all.some((one) => one.type === "person") ? ((await tools.ask("GET", `/workspaces/${w.id}/members`))["members"] as Json[]) : [];
  const people = members.map((one) => ({ id: one["userId"] as string, name: one["name"] as string, email: one["email"] as string | null }));
  return (task) =>
    Object.fromEntries(
      all.flatMap((property) => {
        const value = (task["properties"] as PropertyValues | undefined)?.[property.id];
        if (value === undefined) return [];
        // A number, a date and a yes or no stay as they are sent.
        return [[property.name, property.type === "select" || property.type === "person" ? propertyWords(property, value, people) : value]];
      }),
    );
}

const brief = (task: Json): Json => ({
  id: task["id"],
  key: task["key"],
  title: task["title"],
  status: task["status"],
  category: task["category"],
  priority: task["priority"],
  projectId: task["projectId"],
  agentId: task["agentId"],
  personId: task["personId"],
  squadId: task["squadId"],
  dueOn: task["dueOn"],
  updatedAt: task["updatedAt"],
});

const open = (task: Json): boolean => task["category"] !== "done" && task["category"] !== "closed";
const newest = (tasks: Json[]): Json[] => [...tasks].sort((a, b) => (b["updatedAt"] as number) - (a["updatedAt"] as number) || (b["number"] as number) - (a["number"] as number));

const comment = (one: Json, chars: number): Json => ({
  id: one["id"],
  parentId: one["parentId"],
  author: one["author"],
  kind: one["kind"],
  createdAt: one["createdAt"],
  ...(one["via"] === undefined ? {} : { via: one["via"] }),
  ...clip(one["text"] as string, chars),
  ...(one["deleted"] === true ? { deleted: true } : {}),
});

/** What a write answers: enough to find it again. */
const receipt = (task: Json): Json => ({
  id: task["id"],
  key: task["key"],
  status: task["status"],
  agentId: task["agentId"],
  updatedAt: task["updatedAt"],
  ...(task["outcome"] == null ? {} : { outcome: { status: task["outcome"]["status"] } }),
  ...(task["replayed"] === true ? { replayed: true } : {}),
});

const docReceipt = (doc: Json): Json => ({ id: doc["id"], title: clip(doc["title"] as string, 300).text, revision: doc["revision"], visibility: doc["visibility"], folderId: doc["folderId"] });

/** A header takes no character a key may hold. */
const keyed = (value: unknown): Record<string, string> => {
  if (value === undefined) return {};
  const key = value as string;
  if (key.length < 1 || key.length > 255) throw new ToolError("bad_request", "idempotency_key is 1 to 255 characters");
  return { "idempotency-key": `mcp:${createHash("sha256").update(key).digest("hex")}` };
};

const text = (description: string): Property => ({ type: "string", description });
const count = (description: string): Property => ({ type: "integer", description });
const flag = (description: string): Property => ({ type: "boolean", description });
const clearable = (description: string): Property => ({ type: "string", description, clears: true });
const EDITS: Property = {
  type: "array",
  description: "exact replacements, in turn: {old, new, all?}; `old` must be found once unless `all`",
  items: { type: "object", properties: { old: { type: "string" }, new: { type: "string" }, all: { type: "boolean" } }, required: ["old", "new"] },
};
const WORKSPACE = text("workspace id or address; needed only where there is more than one");

function tool(name: string, write: boolean, description: string, fields: Record<string, Property>, required: string[], run: Tool["run"]): Tool {
  const all: Record<string, Property> = name === "list_workspaces" ? fields : { ...fields, workspace: WORKSPACE };
  const properties = Object.fromEntries(Object.entries(all).map(([key, { clears, type, ...rest }]) => [key, { type: clears === true ? [type, "null"] : type, ...rest }]));
  return { name, write, description, fields: all, required, input: { type: "object", properties, required, additionalProperties: false }, run };
}

/** What making and changing a task take alike, in the page's names. */
async function taskBody(tools: Tools, w: Workspace, args: Json): Promise<Json> {
  const body: Json = {};
  for (const [from, to] of [["title", "title"], ["description", "description"], ["status", "status"], ["priority", "priority"]] as const) if (args[from] !== undefined) body[to] = args[from];
  for (const [from, to] of [["agent_id", "agentId"], ["person_id", "personId"], ["squad_id", "squadId"], ["start_on", "startOn"], ["due_on", "dueOn"], ["stage", "stage"]] as const) {
    if (args[from] !== undefined) body[to] = args[from];
  }
  if (args["project"] !== undefined) body["projectId"] = args["project"] === null ? null : (await tools.project(w, args["project"] as string))["id"];
  if (args["properties"] !== undefined) body["properties"] = args["properties"];
  if (args["parent"] !== undefined) body["parentId"] = args["parent"] === null ? null : await tools.taskId(w, args["parent"] as string);
  return body;
}

const TASK_FIELDS: Record<string, Property> = {
  status: text("a status key, as list_workspaces names them"),
  priority: { type: "string", enum: ["urgent", "high", "medium", "low", "none"] },
  project: clearable("project id or name"),
  parent: clearable("parent task: id or key"),
  agent_id: clearable("give it to this agent, which starts it"),
  person_id: clearable("give it to this person"),
  squad_id: clearable("give it to this squad"),
  start_on: clearable("YYYY-MM-DD"),
  due_on: clearable("YYYY-MM-DD"),
  stage: { type: "integer", description: "its stage under the parent", clears: true },
  properties: { type: "object", description: 'values by property name, as list_workspaces names them, like {"Severity": "High"}; null clears one' },
};

export const TOOLS: Tool[] = [
  tool("list_workspaces", false, "The workspaces you can work in, with the statuses their tasks take and their properties.", {}, [], async (tools) => {
    const workspaces = [];
    for (const one of await tools.workspaces()) {
      const statuses = ((await tools.ask("GET", `/workspaces/${one.id}/statuses`))["statuses"] as Json[])
        .filter((status) => status["archived"] !== true)
        .map(({ key, name, category }) => ({ key, name, category }));
      const properties = ((await tools.ask("GET", `/workspaces/${one.id}/properties`))["properties"] as TeamProperty[])
        .filter((property) => !property.archived)
        .map(({ name, type, options }) => ({ name, type, ...(type === "select" ? { options: options.map((option) => option.name) } : {}) }));
      workspaces.push({ id: one.id, slug: one.slug, name: one.name, role: one.role, prefix: one.prefix, statuses, properties });
    }
    return { value: { workspaces: fill(workspaces, 100, BUDGET) }, target: null };
  }),
  tool(
    "search",
    false,
    "Find tasks, documents and projects by their words.",
    {
      query: text("1 to 200 characters"),
      types: { type: "array", items: { type: "string", enum: ["task", "doc", "project"] }, description: "which kinds; all by default" },
      include_closed: flag("also finished and cancelled tasks"),
      limit: count("of each kind: 10, at most 25"),
    },
    ["query"],
    async (tools, args) => {
      const w = await tools.workspace(args);
      const q = (args["query"] as string).trim();
      if (q === "" || q.length > 200) throw new ToolError("bad_request", "query is 1 to 200 characters");
      const limit = limitOf(args, 10, 25);
      const types = (args["types"] as unknown[] | undefined) ?? ["task", "doc", "project"];
      const results: Json[] = [];
      if (types.includes("task")) {
        const found = (await tools.ask("GET", `/workspaces/${w.id}/search${query({ q, limit, closed: args["include_closed"] === true ? 1 : null })}`))["tasks"] as Json[];
        for (const hit of found) results.push({ type: "task", id: hit["task"]["id"], key: hit["task"]["key"], title: hit["task"]["title"], status: hit["task"]["status"], where: hit["where"], excerpt: hit["excerpt"] });
      }
      // A guest has no documents.
      if (types.includes("doc") && (w.role !== "guest" || args["types"] !== undefined)) {
        const found = (await tools.ask("GET", `/workspaces/${w.id}/docs/search${query({ q, limit })}`))["docs"] as Json[];
        for (const doc of found) results.push({ type: "doc", id: doc["id"], title: doc["title"], where: doc["where"], excerpt: doc["excerpt"] });
      }
      if (types.includes("project")) {
        const needle = q.toLowerCase();
        const all = (await tools.ask("GET", `/workspaces/${w.id}/projects`))["projects"] as Json[];
        const found = all.filter((one) => `${one["name"]}\n${one["description"] ?? ""}`.toLowerCase().includes(needle)).slice(0, limit);
        for (const one of found) results.push({ type: "project", id: one["id"], title: one["name"], excerpt: clip(String(one["description"] ?? ""), EXCERPT_CHARS).text });
      }
      const shown = fill(results, results.length, BUDGET);
      return { value: { results: shown, ...(shown.length < results.length ? { truncated: true } : {}) }, target: null };
    },
  ),
  tool(
    "get_project",
    false,
    "One project: its description, the documents it names and its tasks.",
    { project: text("project id or name"), include_closed: flag("also finished and cancelled tasks"), max_tasks: count("25, at most 50"), offset: count("continue the description from next_offset"), digest: text("the digest of the first part") },
    ["project"],
    async (tools, args) => {
      const w = await tools.workspace(args);
      const project = await tools.project(w, args["project"] as string);
      const description = part(String(project["description"] ?? ""), args, 12_000);
      const all = (await tools.ask("GET", `/workspaces/${w.id}/tasks`))["tasks"] as Json[];
      const mine = newest(all.filter((one) => one["projectId"] === project["id"] && (args["include_closed"] === true || open(one))));
      const tasks = fill(mine.map(brief), Math.min(50, Math.max(1, (args["max_tasks"] as number | undefined) ?? 25)), 30_000);
      const docs: Json[] = [];
      const named = w.role === "guest" ? [] : [...new Set(String(project["description"] ?? "").match(/doc_[0-9a-f]{16}/g) ?? [])].slice(0, 5);
      for (const id of named) {
        try {
          const doc = await tools.ask("GET", `/workspaces/${w.id}/docs/${id}`);
          docs.push({ id, title: doc["title"], revision: doc["revision"], ...clip(doc["content"] as string, 1_000) });
        } catch (error) {
          if (!(error instanceof Refusal) || error.status !== 404) throw error;
        }
      }
      const { description: _description, ...rest } = project;
      return {
        value: {
          project: rest,
          description: description.content,
          digest: description.digest,
          ...(description.next_offset === undefined ? {} : { next_offset: description.next_offset }),
          docs,
          tasks,
          total_tasks: mine.length,
        },
        target: project["id"],
      };
    },
  ),
  tool(
    "list_tasks",
    false,
    "Tasks, the most recently changed first.",
    {
      project_id: text("of this project"),
      status: text("of this status key"),
      priority: { type: "string", enum: ["urgent", "high", "medium", "low", "none"] },
      assignee_id: text("of this agent, person or squad"),
      open_only: flag("without finished and cancelled ones"),
      limit: count("25, at most 50"),
      offset: count("continue from next_offset"),
    },
    [],
    async (tools, args) => {
      const w = await tools.workspace(args);
      const all = (await tools.ask("GET", `/workspaces/${w.id}/tasks`))["tasks"] as Json[];
      const wanted = args["assignee_id"];
      const found = newest(all).filter(
        (one) =>
          (args["project_id"] === undefined || one["projectId"] === args["project_id"]) &&
          (args["status"] === undefined || one["status"] === args["status"]) &&
          (args["priority"] === undefined || one["priority"] === args["priority"]) &&
          (wanted === undefined || one["agentId"] === wanted || one["personId"] === wanted || one["squadId"] === wanted) &&
          (args["open_only"] !== true || open(one)),
      );
      const named = await propertyNames(tools, w, found);
      const shown = found.map((one) => (Object.keys(one["properties"] ?? {}).length === 0 ? brief(one) : { ...brief(one), properties: named(one) }));
      const { items, ...rest } = page(shown, args, limitOf(args, 25, 50));
      return { value: { tasks: items, ...rest }, target: null };
    },
  ),
  tool(
    "get_task",
    false,
    "One task: its description, pinned comments and comments, newest first.",
    {
      task: text("task id, key like ID-12, or number"),
      include_comments: flag("true by default"),
      thread_id: text("only the thread under this comment"),
      comment_limit: count("20, at most 50"),
      cursor: text("continue comments from next_cursor"),
      pinned_cursor: text("continue pinned comments from pinned_next_cursor"),
      content_of: text("the whole text of this comment, in parts"),
      offset: count("continue the description, or content_of, from next_offset"),
      digest: text("the digest of the first part"),
    },
    ["task"],
    async (tools, args) => {
      const w = await tools.workspace(args);
      const taskId = await tools.taskId(w, args["task"] as string);
      const task = await tools.ask("GET", `/workspaces/${w.id}/tasks/${taskId}`);
      const thread = args["thread_id"] === undefined ? null : idOf(args["thread_id"] as string, "comment");
      const read = await tools.ask("GET", `/workspaces/${w.id}/tasks/${taskId}/comments${query({ thread })}`);
      const all = [...(read["comments"] as { id: string; [key: string]: any }[])].reverse();
      if (args["content_of"] !== undefined) {
        const one = all.find((each) => each.id === args["content_of"]);
        if (one === undefined) throw new ToolError("not_found", "there is no such comment on this task");
        return { value: { comment_id: one.id, ...part(one["text"] as string, args) }, target: one.id };
      }
      const description = part(String(task["description"]), args, 20_000);
      const { description: _description, runs: _runs, run, ...rest } = task;
      const named = await propertyNames(tools, w, [task]);
      const value: Json = {
        task: { ...rest, properties: named(task), run: run === null ? null : { id: run["id"], status: run["status"], agentId: run["agentId"] } },
        description: description.content,
        digest: description.digest,
        ...(description.next_offset === undefined ? {} : { next_offset: description.next_offset }),
      };
      if (args["include_comments"] !== false) {
        const pinned = after(all.filter((one) => one["pinned"] !== null), args["pinned_cursor"]);
        const pins = fill(pinned.map((one) => comment(one, PINNED_CHARS)), 10, 8_000);
        value["pinned"] = pins;
        if (pins.length < pinned.length) value["pinned_next_cursor"] = pins.at(-1)?.["id"];
        const older = after(all, args["cursor"]);
        const wanted = Math.min(50, Math.max(1, (args["comment_limit"] as number | undefined) ?? 20));
        const comments = fill(older.map((one) => comment(one, COMMENT_CHARS)), wanted, Math.max(4_000, BUDGET - bytes(value)));
        value["comments"] = comments;
        if (comments.length < older.length) value["next_cursor"] = comments.at(-1)?.["id"];
      }
      return { value, target: taskId };
    },
  ),
  tool("list_docs", false, "Documents and their folders.", { scope: { type: "string", enum: ["all", "workspace", "private"] }, offset: count("continue from next_offset") }, [], async (tools, args) => {
    const w = await tools.workspace(args);
    const read = await tools.ask("GET", `/workspaces/${w.id}/docs${query({ scope: (args["scope"] as string | undefined) ?? "all" })}`);
    const docs = (read["docs"] as Json[]).map((one) => ({ ...docReceipt(one), updatedAt: one["updatedAt"] }));
    const folders = fill((read["folders"] as Json[]).map(({ id, parentId, name, visibility }) => ({ id, parentId, name, visibility })), 500, 20_000);
    const offset = Math.max(0, (args["offset"] as number | undefined) ?? 0);
    const taken = fill(docs.slice(offset), 100, 32_000);
    return {
      value: { ...(offset === 0 ? { folders } : {}), docs: taken, total: docs.length, ...(offset + taken.length < docs.length ? { next_offset: offset + taken.length } : {}) },
      target: null,
    };
  }),
  tool("get_doc", false, "One document's text and revision.", { doc_id: text("document id"), offset: count("continue from next_offset"), digest: text("the digest of the first part") }, ["doc_id"], async (tools, args) => {
    const w = await tools.workspace(args);
    const doc = await tools.ask("GET", `/workspaces/${w.id}/docs/${idOf(args["doc_id"] as string, "document")}`);
    return { value: { ...docReceipt(doc), updatedAt: doc["updatedAt"], ...part(doc["content"] as string, args, 50_000) }, target: doc["id"] };
  }),
  tool("list_agents", false, "The agents and squads a task can be given to.", { offset: count("continue from next_offset") }, [], async (tools, args) => {
    const w = await tools.workspace(args);
    const agents = ((await tools.ask("GET", `/workspaces/${w.id}/agents`))["agents"] as Json[]).map((one) => ({
      id: one["id"],
      name: one["name"],
      description: clip(String(one["description"] ?? ""), EXCERPT_CHARS).text,
      online: one["online"],
      busy: one["busy"],
      ...((one["whyNot"] ?? null) === null ? {} : { cannot_start: one["whyNot"] }),
    }));
    let squads: Json[] = [];
    if (w.role !== "guest") {
      squads = ((await tools.ask("GET", `/workspaces/${w.id}/squads`))["squads"] as Json[]).map((one) => ({ id: one["id"], name: one["name"], leaderId: one["leaderId"] }));
    }
    const { items, ...rest } = page(agents, args, 100);
    return { value: { agents: items, ...rest, squads: fill(squads, 100, Math.max(0, BUDGET - bytes(items))) }, target: null };
  }),
  tool("list_members", false, "The workspace's people.", { query: text("part of a name or address"), limit: count("50, at most 100"), offset: count("continue from next_offset") }, [], async (tools, args) => {
    const w = await tools.workspace(args);
    const needle = ((args["query"] as string | undefined) ?? "").trim().toLowerCase();
    const all = (await tools.ask("GET", `/workspaces/${w.id}/members`))["members"] as Json[];
    const found = all.filter((one) => needle === "" || `${one["name"]}\n${one["email"] ?? ""}`.toLowerCase().includes(needle));
    const { items, ...rest } = page(found.map(({ userId, name, email, role }) => ({ id: userId, name, email, role })), args, limitOf(args, 50, 100));
    return { value: { you: tools.userId, members: items, ...rest }, target: null };
  }),
  tool(
    "create_task",
    true,
    "Make a task. Giving it to an agent or a squad starts work on it.",
    { title: text("1 to 500 characters"), description: text("markdown"), ...TASK_FIELDS, idempotency_key: text("the same key makes the task once") },
    ["title"],
    async (tools, args) => {
      const w = await tools.workspace(args);
      const made = await tools.ask("POST", `/workspaces/${w.id}/tasks`, await taskBody(tools, w, args), keyed(args["idempotency_key"]));
      return { value: receipt(made), target: made["id"] };
    },
  ),
  tool(
    "update_task",
    true,
    "Change a task's fields, or edit its description in places. All of it happens or none.",
    { task: text("task id, key like ID-12, or number"), title: text("1 to 500 characters"), description: text("the whole new description"), description_edits: EDITS, ...TASK_FIELDS },
    ["task"],
    async (tools, args) => {
      const w = await tools.workspace(args);
      const taskId = await tools.taskId(w, args["task"] as string);
      const body = await taskBody(tools, w, args);
      if (args["description_edits"] !== undefined) body["descriptionEdits"] = args["description_edits"];
      if (Object.keys(body).length === 0) throw new ToolError("bad_request", "say what to change");
      const changed = await tools.ask("PATCH", `/workspaces/${w.id}/tasks/${taskId}`, body);
      return { value: receipt(changed), target: taskId };
    },
  ),
  tool(
    "add_comment",
    true,
    "Comment on a task, or answer a comment. Mentioning an agent starts it.",
    { task: text("task id, key like ID-12, or number"), content: text("markdown"), parent_comment_id: text("the comment answered"), idempotency_key: text("the same key comments once") },
    ["task", "content"],
    async (tools, args) => {
      const w = await tools.workspace(args);
      const taskId = await tools.taskId(w, args["task"] as string);
      const body = { text: args["content"], ...(args["parent_comment_id"] === undefined ? {} : { parentId: args["parent_comment_id"] }) };
      const posted = await tools.ask("POST", `/workspaces/${w.id}/tasks/${taskId}/comments`, body, keyed(args["idempotency_key"]));
      const outcomes = fill((posted["outcomes"] as Json[]).map(({ id, status }) => ({ id, status })), 50, 4_000);
      return { value: { id: posted["comment"]["id"], taskId, outcomes, ...(posted["replayed"] === true ? { replayed: true } : {}) }, target: posted["comment"]["id"] };
    },
  ),
  tool(
    "create_doc",
    true,
    "Make a document.",
    { title: text("at most 300 characters"), content: text("markdown"), folder_id: text("in this folder"), visibility: { type: "string", enum: ["workspace", "private"] }, message: text("what the version is") },
    ["title"],
    async (tools, args) => {
      const w = await tools.workspace(args);
      const body = { title: args["title"], content: args["content"], folderId: args["folder_id"], visibility: args["visibility"], message: args["message"] };
      const made = await tools.ask("POST", `/workspaces/${w.id}/docs`, body);
      return { value: docReceipt(made), target: made["id"] };
    },
  ),
  tool(
    "edit_doc",
    true,
    "Edit a document in places (`edits`), or replace its title or text against the revision you read (`base_revision`).",
    { doc_id: text("document id"), edits: EDITS, title: text("new title"), content: text("the whole new text"), base_revision: count("the revision get_doc answered"), message: text("what the version is") },
    ["doc_id"],
    async (tools, args) => {
      const w = await tools.workspace(args);
      const path = `/workspaces/${w.id}/docs/${idOf(args["doc_id"] as string, "document")}`;
      const replacing = args["title"] !== undefined || args["content"] !== undefined;
      if ((args["edits"] !== undefined) === replacing) throw new ToolError("bad_request", "send edits, or title and content with base_revision");
      const saved = replacing
        ? await tools.ask("PATCH", path, { title: args["title"], content: args["content"], baseRevision: args["base_revision"], message: args["message"] })
        : await tools.ask("POST", `${path}/edits`, { edits: args["edits"], message: args["message"] });
      return { value: docReceipt(saved), target: saved["id"] };
    },
  ),
];

export const RESOURCE_TEMPLATES = [
  { uriTemplate: "reemoat://w/{slug}/tasks/{key}", name: "task", description: "A task and its comments", mimeType: "text/markdown" },
  { uriTemplate: "reemoat://w/{slug}/docs/{id}", name: "doc", description: "A document", mimeType: "text/markdown" },
  { uriTemplate: "reemoat://w/{slug}/projects/{id}", name: "project", description: "A project and its open tasks", mimeType: "text/markdown" },
];

const resource = (w: Workspace, kind: string, id: string, name: string): Json => ({ uri: `reemoat://w/${w.slug}/${kind}/${id}`, name, mimeType: "text/markdown" });

/** A few of each, of the one workspace; nothing where it is not clear which. */
export async function listResources(tools: Tools): Promise<Json[]> {
  const all = await tools.workspaces();
  const w = all.length === 1 ? all[0] : undefined;
  if (w === undefined) return [];
  const tasks = newest(((await tools.ask("GET", `/workspaces/${w.id}/tasks`))["tasks"] as Json[]).filter(open)).slice(0, 10);
  const docs = w.role === "guest" ? [] : ((await tools.ask("GET", `/workspaces/${w.id}/docs`))["docs"] as Json[]).sort((a, b) => b["updatedAt"] - a["updatedAt"]).slice(0, 5);
  const projects = ((await tools.ask("GET", `/workspaces/${w.id}/projects`))["projects"] as Json[]).filter((one) => one["archived"] !== true).slice(0, 5);
  return [
    ...tasks.map((one) => resource(w, "tasks", one["key"], `${one["key"]} ${one["title"]}`)),
    ...docs.map((one) => resource(w, "docs", one["id"], one["title"] || "Untitled")),
    ...projects.map((one) => resource(w, "projects", one["id"], one["name"])),
  ];
}

const CUT = "\n\n[truncated: read the rest with the tools]";

const bounded = (value: string): string => {
  if (Buffer.byteLength(value) <= BUDGET) return value;
  return part(value, {}, BUDGET).content + CUT;
};

export async function readResource(tools: Tools, uri: string): Promise<{ text: string; target: string }> {
  const match = /^reemoat:\/\/w\/([\w-]{1,100})\/(tasks|docs|projects)\/([\w-]{1,100})$/.exec(uri);
  if (match === null) throw new ToolError("not_found", "there is no such resource");
  const [, slug, kind, ref] = match as unknown as [string, string, string, string];
  const w = await tools.workspace({ workspace: slug });
  if (kind === "docs") {
    const doc = await tools.ask("GET", `/workspaces/${w.id}/docs/${idOf(ref, "document")}`);
    return { text: bounded(`# ${doc["title"]}\n\n${doc["content"]}`), target: doc["id"] };
  }
  if (kind === "projects") {
    const project = await tools.project(w, ref);
    const tasks = newest(((await tools.ask("GET", `/workspaces/${w.id}/tasks`))["tasks"] as Json[]).filter((one) => one["projectId"] === project["id"] && open(one)));
    const lines = tasks.map((one) => `- ${one["key"]} [${one["status"]}] ${one["title"]}`).join("\n");
    return { text: bounded(`# ${project["name"]}\n\n${project["description"] ?? ""}\n\n## Open tasks\n\n${lines}`), target: project["id"] };
  }
  const taskId = await tools.taskId(w, ref);
  const task = await tools.ask("GET", `/workspaces/${w.id}/tasks/${taskId}`);
  const comments = (await tools.ask("GET", `/workspaces/${w.id}/tasks/${taskId}/comments`))["comments"] as Json[];
  const said = comments
    .filter((one) => one["deleted"] !== true)
    .map((one) => `### ${one["author"]["type"]} ${one["author"]["id"]}, ${new Date(one["createdAt"] as number).toISOString()}\n\n${one["text"]}`)
    .join("\n\n");
  return { text: bounded(`# ${task["key"]} ${task["title"]}\n\nStatus: ${task["status"]}. Priority: ${task["priority"]}.\n\n${task["description"]}\n\n## Comments\n\n${said}`), target: taskId };
}
