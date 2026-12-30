import { createHash, randomBytes } from "node:crypto";
import type pg from "pg";
import { enter, lockWorkspaces, type Unit } from "./feed.js";
import { causedBy } from "./wakeevents.js";
import { notFound, Refusal } from "./refusal.js";
import { guest, requireSight, ROLES, sightOf, type Sight } from "./sight.js";

/** Who asks: a person, or an agent working for one with the token of its run. */
export interface Actor {
  userId: string;
  run: { id: string; agentId: string; taskId: string | null; chatId: string | null; docId: string | null; workspaceId: string; ownerId: string; hash: string; /** A run a messenger's group asked for. */ group?: boolean; /** A lead's own run: it only advises. */ advisory?: boolean; /** The builder's session this run talks in: it may fill that draft and nothing else. */ builder?: string } | null;
  /** A person acting through a program outside, under the name it goes by. */
  via?: { client: string };
}

const through = new WeakMap<Unit, { userId: string; client: string }>();

/** What a comment or a history line of `by` made in this write says it came through; null for anything else. */
export function viaOf(unit: Unit, by: { type: string; id: string }): string | null {
  const mark = through.get(unit);
  return mark !== undefined && by.type === "person" && by.id === mark.userId ? mark.client : null;
}

/** An agent, or a program outside: it reads a person's words as typed, not as Markdown's source. */
export const readsTyped = (actor: Actor): boolean => actor.run !== null || actor.via !== undefined;
export const personActor = (userId: string): Actor => ({ userId, run: null });
export const authorOf = (actor: Actor): { type: "person" | "agent"; id: string } =>
  actor.run === null ? { type: "person", id: actor.userId } : { type: "agent", id: actor.run.agentId };

const TOKEN = "rt_";
const hashed = (token: string): string => createHash("sha256").update(token).digest("hex");
export const isRunToken = (credential: string): boolean => credential.startsWith(TOKEN);

export function newRunToken(): { token: string; hash: string } {
  const token = TOKEN + randomBytes(32).toString("base64url");
  return { token, hash: hashed(token) };
}

const expired = (): Refusal => new Refusal(401, "run_token_expired", "this run's token is no longer valid");
const LIVE = "r.status IN ('claimed', 'waiting_folder', 'running') AND NOT r.cancelling";

export async function runActor(pool: pg.Pool, token: string): Promise<Actor> {
  const hash = hashed(token);
  const { rows } = await pool.query(
    `SELECT r.id, r.agent_id, r.task_id, r.chat_id, r.doc_id, r.workspace_id, r.started_by, h.owner_id, COALESCE((SELECT c.bot_group FROM chats c WHERE c.id = r.chat_id), false) AS grp, r.lead_project IS NOT NULL AS advisory, (SELECT b.id FROM builder_sessions b WHERE b.chat_id = r.chat_id) AS builder FROM runs r JOIN machines h ON h.id = r.machine_id WHERE r.token_hash = $1 AND ${LIVE}`,
    [hash],
  );
  const row = rows[0];
  if (row === undefined) throw expired();
  return { userId: row.started_by, run: { id: row.id, agentId: row.agent_id, taskId: row.task_id, chatId: row.chat_id, docId: row.doc_id, workspaceId: row.workspace_id, ownerId: row.owner_id, hash, group: row.grp, advisory: row.advisory, ...(row.builder === null ? {} : { builder: row.builder }) } };
}

/** For an agent, what both the person it works for and its machine's owner see, with the lower of their roles. */
export async function actorSight(db: pg.PoolClient, workspaceId: string, actor: Actor): Promise<Sight> {
  if (actor.run === null) return requireSight(db, workspaceId, actor.userId);
  if (workspaceId !== actor.run.workspaceId) throw notFound();
  const person = await sightOf(db, workspaceId, actor.userId);
  const owner = await sightOf(db, workspaceId, actor.run.ownerId);
  if (person === null || owner === null || guest(person) || guest(owner)) throw expired();
  const role = ROLES.indexOf(person.role) > ROLES.indexOf(owner.role) ? person.role : owner.role;
  return { ...person, role, listed: new Set([...person.listed].filter((id) => owner.listed.has(id))) };
}

/** `enter` for either kind: an agent's token is asked about again under the lock. */
export async function enterActor(unit: Unit, workspaceId: string, actor: Actor): Promise<Sight> {
  if (actor.run === null) {
    if (actor.via !== undefined) through.set(unit, { userId: actor.userId, client: actor.via.client });
    return enter(unit, workspaceId, actor.userId);
  }
  if ((await lockWorkspaces(unit.db, [workspaceId])).length === 0) throw notFound();
  const live = await unit.db.query(`SELECT 1 FROM runs r WHERE r.id = $1 AND r.token_hash = $2 AND ${LIVE}`, [actor.run.id, actor.run.hash]);
  if (live.rowCount === 0) throw expired();
  causedBy(unit, actor.run.id);
  return actorSight(unit.db, workspaceId, actor);
}

/** Everything an agent's token may call, under its workspace, and the fields it may send. */
const AGENT_MAY: { method: string; path: RegExp; fields?: string[] }[] = [
  { method: "GET", path: /^\/tasks\/\w+$/ },
  { method: "GET", path: /^\/tasks\/\w+\/launches$/ },
  { method: "POST", path: /^\/tasks\/\w+\/launches\/\w+\/logs$/ },
  { method: "GET", path: /^\/launch-commands\/\w+$/ },
  { method: "GET", path: /^\/tasks\/\w+\/comments$/ },
  { method: "GET", path: /^\/runs\/\w+$/ },
  { method: "POST", path: /^\/runs\/\w+\/github$/, fields: [] },
  { method: "GET", path: /^\/members$/ },
  { method: "GET", path: /^\/skills(\/\w+)?$/ },
  { method: "POST", path: /^\/skills$/, fields: ["name", "description", "text", "files"] },
  { method: "PATCH", path: /^\/skills\/\w+$/, fields: ["name", "description", "text", "files", "baseRevision"] },
  { method: "PUT", path: /^\/skills\/\w+\/files$/, fields: ["path", "content", "baseRevision"] },
  { method: "DELETE", path: /^\/skills\/\w+\/files\/\w+$/ },
  { method: "GET", path: /^\/runs\/\w+\/skills\/\w+$/ },
  { method: "POST", path: /^\/gateway\/\w+$/ },
  { method: "POST", path: /^\/connect-requests$/, fields: ["serverId", "note"] },
  { method: "GET", path: /^\/agents$/ },
  { method: "GET", path: /^\/agents\/\w+$/ },
  // An import's run alone: the route asks which run it is.
  { method: "POST", path: /^\/agents$/, fields: ["name", "description", "instructions", "emoji", "starters", "skillIds", "machineId", "harness", "model", "effort"] },
  { method: "POST", path: /^\/tasks\/\w+\/comments$/, fields: ["text", "parentId", "kind", "suppressAgentIds", "fileIds"] },
  { method: "POST", path: /^\/files$/ },
  { method: "GET", path: /^\/files\/\w+$/ },
  { method: "GET", path: /^\/files\/\w+\/content$/ },
  { method: "GET", path: /^\/tasks\/\w+\/files$/ },
  { method: "PATCH", path: /^\/tasks\/\w+$/, fields: ["title", "description", "status", "priority", "parentId", "stage", "blockedBy", "labelIds", "squadId", "properties", "prAutoCompleteDisabled"] },
  { method: "POST", path: /^\/tasks$/, fields: ["title", "description", "status", "agentId", "squadId", "projectId", "priority", "parentId", "stage", "blockedBy", "labelIds", "fileIds", "prAutoCompleteDisabled", "allowDuplicate", "properties"] },
  { method: "POST", path: /^\/(tasks|comments)\/\w+\/reactions$/, fields: ["emoji"] },
  { method: "DELETE", path: /^\/(tasks|comments)\/\w+\/reactions$/ },
  { method: "POST", path: /^\/questions$/, fields: ["text", "questions", "question", "options", "multiple", "note"] },
  { method: "POST", path: /^\/questions\/\w+\/close$/, fields: [] },
  { method: "GET", path: /^\/chats\/\w+\/messages$/ },
  { method: "GET", path: /^\/chats\/\w+\/channel-history$/ },
  { method: "GET", path: /^\/chats\/\w+\/wakeups$/ },
  { method: "POST", path: /^\/chats\/\w+\/wakeups(\/silent|\/\w+\/cancel)?$/ },
  { method: "PATCH", path: /^\/chats\/\w+\/wakeups\/\w+$/ },
  { method: "GET", path: /^\/search$/ },
  { method: "GET", path: /^\/labels$/ },
  { method: "GET", path: /^\/properties$/ },
  { method: "GET", path: /^\/statuses$/ },
  { method: "POST", path: /^\/projects\/\w+\/checkin\/silent$/, fields: ["note"] },
  { method: "GET", path: /^\/processes(\/\w+)?$/ },
  { method: "GET", path: /^\/views(\/\w+(\/tasks)?)?$/ },
  { method: "GET", path: /^\/pins$/ },
  { method: "POST", path: /^\/pins$/, fields: ["type", "id"] },
  { method: "DELETE", path: /^\/pins\/\w+\/\w+$/ },
  { method: "POST", path: /^\/comments\/\w+\/pin$/ },
  { method: "DELETE", path: /^\/comments\/\w+\/pin$/ },
  { method: "GET", path: /^\/docs$/ },
  { method: "GET", path: /^\/docs\/\w+$/ },
  { method: "GET", path: /^\/docs\/\w+\/versions(\/\w+)?$/ },
  { method: "GET", path: /^\/docs\/\w+\/(comments|runs)$/ },
  { method: "POST", path: /^\/docs$/ },
  { method: "PATCH", path: /^\/docs\/\w+$/ },
  { method: "POST", path: /^\/docs\/\w+\/edits$/ },
  { method: "POST", path: /^\/docs\/reorder$/ },
  { method: "POST", path: /^\/docs\/\w+\/move$/, fields: ["folderId"] },
  { method: "POST", path: /^\/docs\/\w+\/comments$/, fields: ["text", "parentId"] },
  { method: "GET", path: /^\/project-folders$/ },
  { method: "POST", path: /^\/project-folders$/, fields: ["name", "parentId"] },
  { method: "PATCH", path: /^\/project-folders\/\w+$/, fields: ["name"] },
  { method: "POST", path: /^\/project-folders\/\w+\/move$/, fields: ["parentId"] },
  { method: "DELETE", path: /^\/project-folders\/\w+$/ },
  { method: "POST", path: /^\/project-folders\/file$/, fields: ["projectId", "folderId"] },
  { method: "POST", path: /^\/doc-folders$/ },
  { method: "PATCH", path: /^\/doc-folders\/\w+$/ },
  { method: "POST", path: /^\/doc-folders\/\w+\/move$/, fields: ["parentId"] },
  { method: "GET", path: /^\/autopilots(\/cron-preview|\/\w+(\/(firings|deliveries)(\/\w+)?)?)?$/ },
  { method: "POST", path: /^\/autopilots(\/\w+\/(triggers|run|deliveries\/\w+\/replay))?$/ },
  { method: "PATCH", path: /^\/autopilots\/\w+(\/triggers\/\w+)?$/ },
  { method: "DELETE", path: /^\/autopilots\/\w+(\/triggers\/\w+)?$/ },
  { method: "GET", path: /^\/tasks\/\w+\/pull-requests$/ },
  { method: "POST", path: /^\/tasks\/\w+\/pull-requests$/, fields: ["url", "pullId"] },
  { method: "DELETE", path: /^\/tasks\/\w+\/pull-requests\/\w+$/ },
  { method: "PUT", path: /^\/tasks\/\w+\/pr-auto-complete$/, fields: ["disabled"] },
  { method: "GET", path: /^\/pull-requests$/ },
  { method: "GET", path: /^\/git\/connections$/ },
  { method: "GET", path: /^\/git\/installations$/ },
  { method: "GET", path: /^\/tasks\/\w+\/wakeups$/ },
  { method: "POST", path: /^\/tasks\/\w+\/wakeups$/ },
  { method: "PUT", path: /^\/wakeups\/\w+$/ },
  { method: "PATCH", path: /^\/wakeups\/\w+\/instruction$/ },
  { method: "POST", path: /^\/wakeups\/\w+\/(disable|trigger|checkin)$/ },
  { method: "DELETE", path: /^\/wakeups\/\w+$/ },
  { method: "GET", path: /^\/wakeups\/\w+\/runs$/ },
  { method: "GET", path: /^\/squads(\/\w+(\/(status|briefs))?)?$/ },
  { method: "POST", path: /^\/squads(\/\w+\/members)?$/ },
  { method: "PATCH", path: /^\/squads\/\w+(\/members)?$/ },
  { method: "DELETE", path: /^\/squads\/\w+(\/members)?$/ },
  { method: "POST", path: /^\/tasks\/\w+\/squad-decision$/ },
];

/** All that the run of a group's chat may call: its own chat, that chat's files, and what its agent was given. */
const GROUP_MAY = [/^GET \/chats\/\w+\/(messages|channel-history)$/, /^GET \/files\/\w+(\/content)?$/, /^POST \/files$/, /^GET \/runs\/\w+\/skills\/\w+$/, /^POST \/gateway\/\w+$/];

const forbidden = (): Refusal => new Refusal(403, "run_forbidden", "an agent may not do this");

/** What a lead running of its own accord may not do: make tasks, or touch what starts or instructs agents. */
const NOT_ADVICE = [/^POST \/(tasks|agents)$/, /^(POST|PUT|PATCH|DELETE) \/(autopilots|wakeups|squads|skills)(\/|$)/, /^POST \/tasks\/\w+\/wakeups$/, /^(POST|PATCH) \/chats\/\w+\/wakeups(\/(?!silent)|$)/];

/** `workspaces` are the names the run's own workspace goes by. */
export async function requireAgentMay(method: string, path: string, workspaces: string[], body: () => Promise<Record<string, unknown>>, group = false, advisory = false, builder: string | null = null): Promise<void> {
  const match = /^\/team\/v1\/workspaces\/([^/]+)(\/.*)?$/.exec(path);
  if (match === null || !workspaces.includes(match[1] as string)) throw forbidden();
  if (builder !== null) {
    if (method !== "POST" || match[2] !== `/agent-builder/sessions/${builder}/agent-draft` || Object.keys(await body()).some((key) => key !== "fields" && key !== "models")) throw forbidden();
    return;
  }
  const rule = AGENT_MAY.find((one) => one.method === method && one.path.test(match[2] ?? ""));
  if (rule === undefined || (group && !GROUP_MAY.some((one) => one.test(`${method} ${match[2] ?? ""}`)))) throw forbidden();
  if (advisory && NOT_ADVICE.some((one) => one.test(`${method} ${match[2] ?? ""}`))) throw new Refusal(403, "checkin_advisory_only", "this run only advises: propose it in your answer");
  const fields = rule.fields;
  const extra = fields === undefined ? undefined : Object.keys(await body()).find((key) => !fields.includes(key));
  if (extra !== undefined) throw new Refusal(403, "run_forbidden", `an agent may not send ${extra.slice(0, 64)}`, { field: extra.slice(0, 64) });
}
