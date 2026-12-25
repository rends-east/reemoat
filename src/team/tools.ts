import { randomUUID } from "node:crypto";

/** What one run may do on the team server. The token stays in this object: nothing here writes, logs or answers it. */
export interface TeamGrant {
  token: string;
  workspace: string;
  task: string;
}

export type TeamToolResult = { ok: true; answer: Record<string, unknown> } | { ok: false; message: string };

const TIMEOUT_MS = 30_000;
const ANSWER_BYTES = 8 * 1024 * 1024;
const STATUSES = ["backlog", "todo", "in_progress", "in_review", "done", "blocked", "cancelled"];
const ALWAYS_LOAD = { "anthropic/alwaysLoad": true };

const text = (description: string): Record<string, unknown> => ({ type: "string", description });
const TASK = text("A task's id; left out, the task you are working on.");

function tool(name: string, description: string, properties: Record<string, unknown>, required: string[] = [], readOnly = false): Record<string, unknown> {
  return {
    name,
    description,
    inputSchema: { type: "object", properties, required, additionalProperties: false },
    ...(readOnly ? { annotations: { readOnlyHint: true } } : {}),
    _meta: ALWAYS_LOAD,
  };
}

export const TEAM_TOOLS = [
  tool(
    "team_read",
    "Read a task of your team's workspace: the task with its runs, and its comments, oldest first.",
    { taskId: TASK, thread: text("Only the thread of this top-level comment."), since: { type: "integer", description: "Only comments since this time, in milliseconds." } },
    [],
    true,
  ),
  tool("team_people", "List the workspace's members and agents, each with the `mention` to paste into a comment or a description to name them.", {}, [], true),
  tool(
    "team_comment",
    "Write a comment on a task. Mentioning an agent starts it, so mention one only when you want it to act. `progress: true` marks a note on work still going on.",
    { text: text("The comment, in Markdown."), replyTo: text("The id of the comment this answers."), taskId: TASK, progress: { type: "boolean" } },
    ["text"],
  ),
  tool("team_task_update", "Change a task's title, description or status.", {
    taskId: TASK,
    title: { type: "string" },
    description: { type: "string" },
    status: { type: "string", enum: STATUSES },
  }),
  tool(
    "team_task_create",
    "Make a new task in the workspace. Given an agentId and a status that is not parked or finished, that agent starts on it.",
    { title: { type: "string" }, description: { type: "string" }, status: { type: "string", enum: STATUSES }, agentId: text("An agent's id, from team_people."), projectId: { type: "string" } },
    ["title"],
  ),
];

export const TEAM_TOOL_NAMES: readonly string[] = TEAM_TOOLS.map((one) => one["name"] as string);

export const TEAM_INSTRUCTIONS =
  "You are working on a task of a team's workspace. The team_ tools read and write it: team_read for the task and its comments, team_people for who " +
  "can be mentioned, team_comment to answer or report, team_task_update and team_task_create for tasks. They work only while this run lasts.";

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

interface Held {
  grant: TeamGrant;
  over: AbortController;
}

export class TeamDesk {
  private readonly held = new Map<string, Held>();

  private constructor(
    private readonly url: string,
    private readonly localOnly: () => boolean,
  ) {}

  /** While `localOnly` answers true the machine calls nobody outside, so every tool refuses. */
  static open(options: { url: string; localOnly?: () => boolean }): TeamDesk {
    return new TeamDesk(options.url.trim().replace(/\/+$/, ""), options.localOnly ?? (() => false));
  }

  /** The session's tools work for this run until the returned function is called. */
  grant(sessionId: string, grant: TeamGrant): () => void {
    const mine: Held = { grant, over: new AbortController() };
    this.held.get(sessionId)?.over.abort();
    this.held.set(sessionId, mine);
    return () => {
      mine.over.abort();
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
    const task = (): string => id(args, "taskId") ?? held.grant.task;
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
      case "team_people": {
        const [members, agents] = await Promise.all([this.ask(held, "GET", "/members"), this.ask(held, "GET", "/agents")]);
        return {
          members: rows(members["members"]).map((one) => ({ name: one["name"], mention: mention("member", String(one["name"]), String(one["userId"])) })),
          agents: rows(agents["agents"]).map((one) => ({ id: one["id"], name: one["name"], mention: mention("agent", String(one["name"]), String(one["id"])) })),
        };
      }
      case "team_comment": {
        const progress = args["progress"];
        if (progress !== undefined && progress !== null && typeof progress !== "boolean") throw new Refused("bad_request: progress must be true or false");
        const body = { text: required(string(args, "text"), "text"), parentId: id(args, "replyTo"), kind: progress === true ? "progress_update" : undefined };
        return this.ask(held, "POST", `/tasks/${task()}/comments`, body, { "idempotency-key": randomUUID() });
      }
      case "team_task_update": {
        const { outcome, ...changed } = await this.ask(held, "PATCH", `/tasks/${task()}`, given(args, ["title", "description", "status"]));
        return { task: changed, outcome: outcome ?? null };
      }
      case "team_task_create": {
        required(string(args, "title"), "title");
        const { outcome, ...made } = await this.ask(held, "POST", "/tasks", given(args, ["title", "description", "status", "agentId", "projectId"]));
        return { task: made, outcome: outcome ?? null };
      }
      default:
        throw new Refused(`bad_request: no tool called ${name}`);
    }
  }

  private async ask(held: Held, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Args> {
    const { grant, over } = held;
    const response = await fetch(`${this.url}/team/v1/workspaces/${encodeURIComponent(grant.workspace)}${path}`, {
      method,
      headers: { authorization: `Bearer ${grant.token}`, ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
      body: body === undefined ? null : JSON.stringify(body),
      // Followed, the token would go wherever the answer points.
      redirect: "error",
      signal: AbortSignal.any([over.signal, AbortSignal.timeout(TIMEOUT_MS)]),
    });
    const said = (await bounded(response)).replaceAll(grant.token, "[hidden]");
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
