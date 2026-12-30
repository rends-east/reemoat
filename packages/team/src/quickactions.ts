import type pg from "pg";
import { admits } from "./access.js";
import { held, sendIn, type Message } from "./chats.js";
import { postIn, type Posted } from "./comments.js";
import { mayStart } from "./dispatch.js";
import type { Feed, Unit } from "./feed.js";
import type { Tell } from "./members.js";
import { mentionsOf } from "./mentions.js";
import { badRequest, clean, newId, notFound, Refusal } from "./refusal.js";
import type { Run } from "./runs.js";
import { need, type Sight } from "./sight.js";
import { heldTask } from "./tasks.js";
import { own, read } from "./asmember.js";

/** Words kept to be sent again, by one person or for the whole workspace. */

const ACTIVE_MAX = 30;
const TITLE_MAX = 32;
const DESCRIPTION_MAX = 200;
const TEXT_MAX = 4_000;

type Body = Record<string, unknown>;
type Row = pg.QueryResultRow;

const shape = (row: Row): object => ({
  id: row.id,
  ownerId: row.owner_id,
  visibility: row.visibility,
  title: row.title,
  description: row.description,
  text: row.text,
  target: row.target_type === null ? null : { type: row.target_type, id: row.target_id },
  status: row.status,
  position: row.position,
  uses: row.uses,
  usedAt: row.used_at === null ? null : Number(row.used_at),
  createdAt: Number(row.created_at),
});

const SEEN = "workspace_id = $1 AND (visibility = 'public' OR owner_id = $2)";
const ORDER = "ORDER BY position, uses DESC, ord";

async function listed(db: pg.PoolClient, sight: Sight): Promise<{ actions: object[] }> {
  return { actions: (await db.query(`SELECT * FROM quick_actions WHERE ${SEEN} ${ORDER}`, [sight.workspaceId, sight.userId])).rows.map(shape) };
}

export const listQuickActions = (pool: pg.Pool, workspaceId: string, userId: string): Promise<{ actions: object[] }> =>
  read(pool, workspaceId, userId, async (db, sight) => {
    need(sight, "owner", "admin", "member");
    return listed(db, sight);
  });

async function seen(db: pg.PoolClient, sight: Sight, id: string): Promise<Row> {
  need(sight, "owner", "admin", "member");
  const row = (await db.query(`SELECT * FROM quick_actions WHERE id = $3 AND ${SEEN}`, [sight.workspaceId, sight.userId, id])).rows[0];
  if (row === undefined) throw notFound();
  return row;
}

const mayChange = (sight: Sight, visibility: string): void => {
  if (visibility === "public") need(sight, "owner", "admin");
  else need(sight, "owner", "admin", "member");
};

function words(value: unknown, what: string, min: number, max: number): string {
  if (typeof value !== "string") throw badRequest(`${what} must be a string`);
  const read = clean(value).trim();
  if (read.length < min || read.length > max) throw badRequest(`${what} is ${min} to ${max} characters`);
  return read;
}

function textOf(value: unknown): string {
  const text = words(value, "text", 1, TEXT_MAX);
  if (mentionsOf(text).length > 0 || /\{\{[\s\S]*?\}\}/.test(text)) throw badRequest("the text of a quick action mentions nobody and has no {{ }} places");
  return text;
}

/** A shared action's target is one every member may call. */
async function targetOf(db: pg.PoolClient, workspaceId: string, userId: string, visibility: string, value: unknown): Promise<[string | null, string | null]> {
  if (value === null || value === undefined) return [null, null];
  const { type, id } = value as { type?: unknown; id?: unknown };
  if ((type !== "agent" && type !== "squad") || typeof id !== "string" || !/^\w{1,100}$/.test(id)) throw badRequest("target is null or {type: agent|squad, id}");
  // A squad is called through its leader, so it is judged by it.
  let agentId = id;
  if (type === "squad") {
    const squad = (await db.query("SELECT leader_id, archived_at FROM squads WHERE id = $1 AND workspace_id = $2", [id, workspaceId])).rows[0];
    if (squad === undefined) throw notFound();
    if (squad.archived_at !== null) throw new Refusal(409, "squad_archived", "that squad is archived");
    agentId = squad.leader_id;
  }
  const agent = (await db.query("SELECT a.archived, a.access_mode, a.access_targets, h.owner_id, h.removed_at FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1 AND a.workspace_id = $2 AND NOT a.builder", [agentId, workspaceId])).rows[0];
  if (agent === undefined) throw notFound();
  if (agent.archived) {
    if (type === "squad") throw new Refusal(409, "agent_archived", "the squad's leader is archived");
    throw notFound();
  }
  if (agent.removed_at !== null) throw new Refusal(403, "agent_runtime_required", "the machine of that agent was removed");
  const access = { ownerId: agent.owner_id, mode: agent.access_mode, targets: agent.access_targets };
  const people = visibility === "private" ? [userId] : (await db.query("SELECT user_id FROM members WHERE workspace_id = $1 AND role <> 'guest'", [workspaceId])).rows.map((row) => row.user_id as string);
  if (!people.every((person) => admits(access, person))) throw new Refusal(403, "invocation_not_allowed", "not everybody who has this action may call that agent");
  return [type, id];
}

async function room(db: pg.PoolClient, workspaceId: string): Promise<void> {
  const held = await db.query("SELECT count(*)::int AS n FROM quick_actions WHERE workspace_id = $1 AND status = 'active'", [workspaceId]);
  if (held.rows[0].n >= ACTIVE_MAX) throw new Refusal(409, "too_many_actions", `a workspace has at most ${ACTIVE_MAX} active quick actions`);
}

const KEYS = ["title", "description", "text", "target", "visibility", "status", "position"];

function known(body: Body): void {
  if (!Object.keys(body).every((key) => KEYS.includes(key))) throw badRequest("that is not a quick action");
}

export async function createQuickAction(feed: Feed, workspaceId: string, userId: string, body: Body): Promise<object> {
  known(body);
  const visibility = body["visibility"] ?? "public";
  if (visibility !== "public" && visibility !== "private") throw badRequest("visibility is public or private");
  const title = words(body["title"], "title", 1, TITLE_MAX);
  const description = words(body["description"] ?? "", "description", 0, DESCRIPTION_MAX);
  const text = textOf(body["text"]);
  return own(feed, workspaceId, userId, async (unit, sight) => {
    mayChange(sight, visibility);
    await room(unit.db, workspaceId);
    const [type, id] = await targetOf(unit.db, workspaceId, userId, visibility, body["target"]);
    const { rows } = await unit.db.query(
      "INSERT INTO quick_actions (id, workspace_id, owner_id, visibility, title, description, text, target_type, target_id, position, created_at) " +
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, (SELECT COALESCE(max(position), 0) + 1 FROM quick_actions WHERE workspace_id = $2), $10) RETURNING *",
      [newId("q"), workspaceId, userId, visibility, title, description, text, type, id, Date.now()],
    );
    return shape(rows[0]);
  });
}

export async function changeQuickAction(feed: Feed, workspaceId: string, userId: string, actionId: string, body: Body): Promise<object> {
  known(body);
  return own(feed, workspaceId, userId, async (unit, sight) => {
    const row = await seen(unit.db, sight, actionId);
    mayChange(sight, row.visibility);
    const visibility = (body["visibility"] ?? row.visibility) as string;
    if (visibility !== "public" && visibility !== "private") throw badRequest("visibility is public or private");
    mayChange(sight, visibility);
    const status = body["status"] ?? row.status;
    if (status !== "active" && status !== "archived") throw badRequest("status is active or archived");
    if (status === "active" && row.status !== "active") await room(unit.db, workspaceId);
    const position = body["position"] ?? row.position;
    if (typeof position !== "number" || !Number.isFinite(position)) throw badRequest("position is a number");
    const target = body["target"] === undefined && visibility === row.visibility ? [row.target_type, row.target_id] : await targetOf(unit.db, workspaceId, userId, visibility, body["target"] === undefined ? (row.target_type === null ? null : { type: row.target_type, id: row.target_id }) : body["target"]);
    const { rows } = await unit.db.query(
      "UPDATE quick_actions SET visibility = $2, title = $3, description = $4, text = $5, target_type = $6, target_id = $7, status = $8, position = $9 WHERE id = $1 RETURNING *",
      [actionId, visibility, body["title"] === undefined ? row.title : words(body["title"], "title", 1, TITLE_MAX), body["description"] === undefined ? row.description : words(body["description"], "description", 0, DESCRIPTION_MAX),
        body["text"] === undefined ? row.text : textOf(body["text"]), target[0], target[1], status, position],
    );
    return shape(rows[0]);
  });
}

export async function removeQuickAction(feed: Feed, workspaceId: string, userId: string, actionId: string): Promise<void> {
  await own(feed, workspaceId, userId, async (unit, sight) => {
    mayChange(sight, (await seen(unit.db, sight, actionId)).visibility);
    await unit.db.query("DELETE FROM quick_actions WHERE id = $1", [actionId]);
  });
}

async function runnable(unit: Unit, sight: Sight, actionId: string): Promise<Row> {
  const row = await seen(unit.db, sight, actionId);
  if (row.status !== "active") throw badRequest("this action is archived");
  return row;
}

const used = (unit: Unit, id: string): Promise<unknown> => unit.db.query("UPDATE quick_actions SET uses = uses + 1, used_at = $2 WHERE id = $1", [id, Date.now()]);

/** In a chat the words go to the chat's own agent, so an action that calls another is refused. */
export async function runInChat(feed: Feed, workspaceId: string, userId: string, chatId: string, actionId: string, tell: Tell): Promise<{ message: Message; run: Run; waiting: boolean }> {
  return own(feed, workspaceId, userId, async (unit, sight) => {
    const row = await runnable(unit, sight, actionId);
    if (row.target_type !== null) {
      const chat = await held(unit.db, sight, chatId);
      if (row.target_type !== "agent" || row.target_id !== chat.agent_id) throw new Refusal(409, "other_target", "this action calls somebody else than the agent of this chat");
    }
    const sent = await sendIn(unit, sight, chatId, { text: row.text, files: [], said: JSON.stringify([row.text, []]), key: null }, tell);
    await used(unit, actionId);
    return sent;
  });
}

/** An ordinary comment of whoever pressed it, with its target mentioned. */
export async function runOnTask(feed: Feed, workspaceId: string, userId: string, taskId: string, actionId: string, tell: Tell): Promise<Posted> {
  return own(feed, workspaceId, userId, async (unit, sight) => {
    const row = await runnable(unit, sight, actionId);
    const task = await heldTask(unit.db, sight, taskId);
    let mention = "";
    if (row.target_type !== null) {
      const sql = row.target_type === "agent" ? "SELECT name, id AS agent_id FROM agents WHERE id = $1 AND NOT archived" : "SELECT name, leader_id AS agent_id FROM squads WHERE id = $1 AND archived_at IS NULL";
      const found = (await unit.db.query(sql, [row.target_id])).rows[0];
      if (found === undefined) throw new Refusal(409, "target_gone", "what this action calls is gone");
      const may = await mayStart(unit.db, workspaceId, found.agent_id, userId, task.project_id);
      if ("reason" in may) throw new Refusal(403, may.reason, "that agent cannot be started");
      mention = `[@${String(found.name).replace(/[[\]\\\r\n]+/g, " ").trim()}](mention://${row.target_type}/${row.target_id}) `;
    }
    const posted = await postIn(unit, sight, { userId, run: null }, taskId, { text: `${mention}${row.text}`, parentId: null, kind: "comment", suppress: [], key: null, fileIds: [] }, tell);
    await used(unit, actionId);
    return posted;
  });
}
