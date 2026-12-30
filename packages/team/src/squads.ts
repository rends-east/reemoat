import type pg from "pg";
import { actorSight, enterActor, type Actor } from "./actor.js";
import { announceAutopilot } from "./autopilots.js";
import { keepImage } from "./images.js";
import { transaction } from "./db.js";
import { mayStart } from "./dispatch.js";
import type { Feed, Unit } from "./feed.js";
import { squadGone } from "./processes.js";
import { record } from "./history.js";
import type { Mention } from "./mentions.js";
import type { Online } from "./agents.js";
import { badRequest, clean, newId, notFound, Refusal } from "./refusal.js";
import { need, taskCondition, type Sight } from "./sight.js";
import { announceTask } from "./thread.js";
import { longerThan, TEXT_MAX } from "./text.js";

/** Squads: who is in one, who leads it, what its runs are told, and how work passes inside it. */

const NAME_MAX = 120;
const DESCRIPTION_MAX = 2_000;
const ROLE_MAX = 200;
const NOTE_MAX = 2_000;
const PAIR_ROUNDS = 3;
const DAY_HANDOFFS = 20;
const DAY_MS = 24 * 60 * 60_000;
const UNSTABLE_MS = 5 * 60_000;
const MEMBERS_MAX = 50;
const EMOJI_MAX = 32;
const PURPOSE_MAX = 200;
const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";

export type SquadRole = "leader" | "member";

const isId = (value: unknown): value is string => typeof value === "string" && /^\w{1,100}$/.test(value);

/** The squad, unless it is archived or another workspace's. */
export async function liveSquad(db: pg.PoolClient, workspaceId: string, id: string): Promise<pg.QueryResultRow | undefined> {
  if (!isId(id)) return undefined;
  return (await db.query("SELECT * FROM squads WHERE id = $1 AND workspace_id = $2 AND archived_at IS NULL", [id, workspaceId])).rows[0];
}

export async function isMember(db: pg.PoolClient, squadId: string, agentId: string): Promise<boolean> {
  return (await db.query("SELECT 1 FROM squad_members WHERE squad_id = $1 AND type = 'agent' AND member_id = $2", [squadId, agentId])).rowCount !== 0;
}

/** What an agent is to a squad as it stands now; null for nothing. */
export async function roleIn(db: pg.PoolClient, squadId: string, agentId: string): Promise<SquadRole | null> {
  const squad = (await db.query("SELECT leader_id FROM squads WHERE id = $1 AND archived_at IS NULL", [squadId])).rows[0];
  if (squad === undefined) return null;
  if (squad.leader_id === agentId) return "leader";
  return (await isMember(db, squadId, agentId)) ? "member" : null;
}

/** The live squad a task is assigned to. */
export async function taskSquad(db: pg.PoolClient, taskId: string): Promise<pg.QueryResultRow | undefined> {
  return (await db.query("SELECT s.* FROM tasks t JOIN squads s ON s.id = t.squad_id WHERE t.id = $1 AND s.archived_at IS NULL", [taskId])).rows[0];
}

/** At the claim: a lead run is one whose squad's leader is its agent now; one queued to lead and no longer leading is an ordinary run. */
export async function judgeRole(db: pg.PoolClient, row: pg.QueryResultRow): Promise<void> {
  if (row.squad_id === null) return;
  const now = await roleIn(db, row.squad_id, row.agent_id);
  const role = now === "member" && row.squad_role === "leader" ? null : now;
  if (role === row.squad_role) return;
  await db.query("UPDATE runs SET squad_role = $2 WHERE id = $1", [row.id, role]);
  row.squad_role = role;
}

/** A squad mention stands for its leader; one that names no live squad stays as it is and is refused like a missing agent. */
export async function expanded(db: pg.PoolClient, workspaceId: string, mentions: Mention[]): Promise<{ mentions: Mention[]; squads: Map<string, string> }> {
  const squads = new Map<string, string>();
  const out: Mention[] = [];
  for (const one of mentions) {
    if (one.type !== "squad") {
      out.push(one);
      continue;
    }
    const squad = await liveSquad(db, workspaceId, one.id);
    if (squad !== undefined) squads.set(squad.leader_id, squad.id);
    out.push({ type: "agent", id: squad?.leader_id ?? one.id, name: one.name });
  }
  return { mentions: out, squads };
}

export type Over = "round_limit" | "daily_limit";

const counted = async (db: pg.PoolClient, taskId: string, commentId: string, to: string): Promise<boolean> =>
  (await db.query("SELECT 1 FROM squad_handoffs WHERE task_id = $1 AND comment_id = $2 AND to_agent = $3", [taskId, commentId, to])).rowCount !== 0;

/** Why `from` may not pass the task on to `to` once more. */
export async function handoffLimit(db: pg.PoolClient, taskId: string, commentId: string, from: string, to: string, now: number): Promise<Over | null> {
  if (await counted(db, taskId, commentId, to)) return null;
  const { rows } = await db.query("SELECT from_agent, to_agent, broken FROM squad_handoffs WHERE task_id = $1 ORDER BY id DESC LIMIT $2", [taskId, PAIR_ROUNDS]);
  const pair = (row: pg.QueryResultRow): boolean => !row.broken && [row.from_agent, row.to_agent].sort().join() === [from, to].sort().join();
  if (rows.length === PAIR_ROUNDS && rows.every(pair)) return "round_limit";
  const day = await db.query("SELECT count(*)::int AS n FROM squad_handoffs WHERE task_id = $1 AND at > $2", [taskId, now - DAY_MS]);
  return day.rows[0].n >= DAY_HANDOFFS ? "daily_limit" : null;
}

/** An edit or a retry of the same comment is not counted again. */
export async function handedOff(unit: Unit, workspaceId: string, taskId: string, commentId: string, from: string, to: string): Promise<void> {
  if (await counted(unit.db, taskId, commentId, to)) return;
  const last = (await unit.db.query("SELECT from_agent, to_agent, broken FROM squad_handoffs WHERE task_id = $1 ORDER BY id DESC LIMIT $2", [taskId, PAIR_ROUNDS])).rows;
  let round = 1;
  for (const row of last) {
    if (row.broken || [row.from_agent, row.to_agent].sort().join() !== [from, to].sort().join()) break;
    round += 1;
  }
  await unit.db.query("INSERT INTO squad_handoffs (workspace_id, task_id, from_agent, to_agent, comment_id, at) VALUES ($1, $2, $3, $4, $5, $6)", [
    workspaceId,
    taskId,
    from,
    to,
    commentId,
    Date.now(),
  ]);
  await record(unit, workspaceId, taskId, { type: "agent", id: from }, "squad_handoff", { to, round });
}

export async function leaderStepped(db: pg.PoolClient, taskId: string): Promise<void> {
  await db.query("UPDATE squad_handoffs SET broken = true WHERE task_id = $1 AND NOT broken", [taskId]);
}

/** The one place that says who keeps a task's status. */
export function statusLine(who: "leader_own" | "leader_other" | "member"): string {
  if (who === "leader_own") return "The task is your squad's: set it in_progress with team_task_update when the work begins, and in_review when its goal is reached.";
  if (who === "leader_other") return "The task is assigned to somebody else: do not change its status.";
  return "The leader keeps the task's status.";
}

async function roster(db: pg.PoolClient, squad: pg.QueryResultRow, agentId: string): Promise<string[]> {
  const { rows } = await db.query(
    "SELECT m.type, m.member_id, m.role, COALESCE(a.name, p.name, '') AS name, a.archived, a.description, " +
      "(SELECT array_agg(s.name ORDER BY s.name, s.id) FROM agent_skills l JOIN skills s ON s.id = l.skill_id WHERE l.agent_id = a.id AND l.enabled) AS skills FROM squad_members m " +
      "LEFT JOIN agents a ON m.type = 'agent' AND a.id = m.member_id LEFT JOIN people p ON m.type = 'person' AND p.id = m.member_id WHERE m.squad_id = $1 ORDER BY m.ord",
    [squad.id],
  );
  const lead = agentId === squad.leader_id;
  const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();
  return rows
    .filter((row) => row.archived !== true)
    .map((row) => {
      const name = String(row.name || row.member_id).replace(/[[\]\\\r\n]+/g, " ").trim();
      const link = `[@${name}](mention://${row.type === "agent" ? "agent" : "member"}/${row.member_id})`;
      const notes = [row.member_id === squad.leader_id ? "leader" : "", row.type === "person" ? "a person" : "", row.member_id === agentId ? "you" : ""].filter((note) => note !== "");
      const said = `- ${link}${row.role === "" || row.role === "leader" ? "" : `: ${row.role}`}${notes.length === 0 ? "" : ` (${notes.join(", ")})`}`;
      if (!lead || row.type !== "agent") return said;
      const purpose = [...oneLine(row.description ?? "")].slice(0, PURPOSE_MAX).join("");
      const skills = ((row.skills as string[] | null) ?? []).map(oneLine).join(", ");
      return [said, ...(purpose === "" ? [] : [`  For: ${purpose}`]), ...(skills === "" ? [] : [`  Skills: ${skills}`])].join("\n");
    });
}

/** What a run of a squad is told on top of its own instructions. `task` false has none; `statuses` false leaves the status to the process. */
export async function squadBlock(db: pg.PoolClient, squadId: string, agentId: string, role: SquadRole, own: boolean, task = true, statuses = true): Promise<string> {
  const squad = (await db.query("SELECT * FROM squads WHERE id = $1", [squadId])).rows[0];
  if (squad === undefined) return "";
  const parts: string[] = [];
  if (role === "leader") {
    parts.push(`You lead the squad "${squad.name}".`);
    if (task) {
      parts.push(
        "Choose a member for the work and hand it over with one short comment that mentions them (team_comment). Then record your decision with team_squad_decide " +
          "(action, no_action when nothing has to be done, or failed) and stop. Do not do the work yourself.",
        ...(statuses ? [statusLine(own ? "leader_own" : "leader_other")] : []),
      );
    }
  } else {
    const mine = (await db.query("SELECT role FROM squad_members WHERE squad_id = $1 AND type = 'agent' AND member_id = $2", [squadId, agentId])).rows[0]?.role ?? "";
    parts.push(`You are a member of the squad "${squad.name}".${mine === "" ? "" : ` Your role: ${mine}.`}`);
  }
  parts.push(["Members (paste a mention to call one):", ...(await roster(db, squad, agentId))].join("\n"));
  if (squad.instructions !== "") parts.push(`The squad's instructions:\n${squad.instructions}`);
  if (role === "member") {
    parts.push(
      squad.routing === "direct"
        ? "When your part is done, mention whoever is next in your comment. If you are stuck, mention nobody."
        : "When your part is done, leave one comment with the result. The leader decides what comes next.",
      ...(statuses ? [statusLine("member")] : []),
    );
  }
  return parts.join("\n\n");
}

async function membersOf(db: pg.PoolClient, ids: string[]): Promise<pg.QueryResultRow[]> {
  return (await db.query("SELECT * FROM squad_members WHERE squad_id = ANY($1) ORDER BY ord", [ids])).rows;
}

const SQUADS = "SELECT q.*, v.etag FROM squads q LEFT JOIN squad_avatars v ON v.squad_id = q.id";

function squadOf(sight: Sight, row: pg.QueryResultRow, members: pg.QueryResultRow[]): Record<string, unknown> {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    instructions: row.instructions,
    routing: row.routing,
    leaderId: row.leader_id,
    members: members.filter((one) => one.squad_id === row.id).map((one) => ({ type: one.type, id: one.member_id, role: one.role })),
    emoji: row.emoji,
    avatar: row.etag !== null ? { image: row.etag } : row.emoji !== null ? { emoji: row.emoji } : null,
    createdBy: row.created_by,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at ?? row.created_at),
    archivedAt: row.archived_at === null ? null : Number(row.archived_at),
    may: { change: manages(sight, row) },
  };
}

export const manages = (sight: Sight, row: pg.QueryResultRow): boolean => row.created_by === sight.userId || sight.role === "owner" || sight.role === "admin";

/** Guests are turned away before anything is looked up. */
const inside = (sight: Sight): void => need(sight, "owner", "admin", "member");

async function held(db: pg.PoolClient, sight: Sight, id: string): Promise<pg.QueryResultRow> {
  const row = (await db.query(`${SQUADS} WHERE q.id = $1 AND q.workspace_id = $2`, [id, sight.workspaceId])).rows[0];
  if (row === undefined) throw notFound();
  return row;
}

const shown = async (db: pg.PoolClient, sight: Sight, id: string): Promise<Record<string, unknown>> => squadOf(sight, await held(db, sight, id), await membersOf(db, [id]));

function read<T>(pool: pg.Pool, workspaceId: string, actor: Actor, work: (db: pg.PoolClient, sight: Sight) => Promise<T>): Promise<T> {
  return transaction(
    pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      inside(sight);
      return work(db, sight);
    },
    reading,
  );
}

function write<T>(feed: Feed, workspaceId: string, actor: Actor, work: (unit: Unit, sight: Sight) => Promise<T>): Promise<T> {
  return feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    inside(sight);
    return work(unit, sight);
  });
}

/** A change of one squad, for who may make it. */
function change<T>(feed: Feed, workspaceId: string, actor: Actor, id: string, work: (unit: Unit, sight: Sight, row: pg.QueryResultRow) => Promise<T>): Promise<T> {
  return write(feed, workspaceId, actor, async (unit, sight) => {
    const row = await held(unit.db, sight, id);
    if (!manages(sight, row)) throw new Refusal(403, "forbidden", "you may not change this squad");
    return work(unit, sight, row);
  });
}

async function announce(unit: Unit, workspaceId: string, id: string, kind: "squad.changed" | "squad.deleted" = "squad.changed"): Promise<void> {
  await unit.db.query("UPDATE squads SET updated_at = $2 WHERE id = $1", [id, Date.now()]);
  await unit.emit(workspaceId, kind, { id }, { staff: true });
}

export const listSquads = (pool: pg.Pool, workspaceId: string, actor: Actor): Promise<{ squads: Record<string, unknown>[] }> =>
  read(pool, workspaceId, actor, async (db, sight) => {
    const { rows } = await db.query(`${SQUADS} WHERE q.workspace_id = $1 AND q.archived_at IS NULL ORDER BY q.ord`, [workspaceId]);
    const members = await membersOf(db, rows.map((row) => row.id as string));
    return { squads: rows.map((row) => squadOf(sight, row, members)) };
  });

export const readSquad = (pool: pg.Pool, workspaceId: string, actor: Actor, id: string): Promise<Record<string, unknown>> => read(pool, workspaceId, actor, (db, sight) => shown(db, sight, id));

export const squadStatus = (pool: pg.Pool, workspaceId: string, actor: Actor, id: string, online: Online): Promise<{ agents: Record<string, unknown>[] }> =>
  read(pool, workspaceId, actor, async (db, sight) => {
    await held(db, sight, id);
    const agents = (
      await db.query(
        "SELECT a.id, a.archived, a.machine_id, h.lost_at FROM squad_members m JOIN agents a ON a.id = m.member_id JOIN machines h ON h.id = a.machine_id WHERE m.squad_id = $1 AND m.type = 'agent' ORDER BY m.ord",
        [id],
      )
    ).rows;
    const ids = agents.map((row) => row.id as string);
    const busy = await db.query("SELECT agent_id, task_id FROM runs WHERE agent_id = ANY($1) AND status IN ('claimed', 'running')", [ids]);
    const params: unknown[] = [busy.rows.map((row) => row.task_id), workspaceId];
    const tasks = await db.query(`SELECT t.id, t.number, t.title, t.status FROM tasks t WHERE t.id = ANY($1) AND t.workspace_id = $2 AND ${taskCondition(sight, params, "t.project_id")} ORDER BY t.number`, params);
    const last = await db.query("SELECT agent_id, max(GREATEST(COALESCE(finished_at, 0), COALESCE(started_at, 0))) AS at FROM runs WHERE agent_id = ANY($1) GROUP BY agent_id", [ids]);
    const now = Date.now();
    return {
      agents: agents.map((agent) => {
        const own = busy.rows.filter((run) => run.agent_id === agent.id);
        let status = "offline";
        if (agent.archived) status = "archived";
        else if (own.length > 0) status = "working";
        else if (online(agent.machine_id)) status = "idle";
        else if (agent.lost_at !== null && now - Number(agent.lost_at) < UNSTABLE_MS) status = "unstable";
        const at = Number(last.rows.find((row) => row.agent_id === agent.id)?.at ?? 0);
        return {
          agentId: agent.id,
          status,
          tasks: tasks.rows.filter((task) => own.some((run) => run.task_id === task.id)).map((task) => ({ id: task.id, key: `${sight.prefix}-${task.number}`, title: task.title, status: task.status })),
          lastWorkAt: at === 0 ? null : at,
        };
      }),
    };
  });

export const squadBriefs = (pool: pg.Pool, workspaceId: string, actor: Actor, id: string): Promise<{ briefs: { agentId: string; text: string }[] }> =>
  read(pool, workspaceId, actor, async (db, sight) => {
    const squad = await held(db, sight, id);
    if (!manages(sight, squad)) throw new Refusal(403, "forbidden", "you may not read this squad's briefs");
    const { rows } = await db.query("SELECT a.id FROM squad_members m JOIN agents a ON a.id = m.member_id WHERE m.squad_id = $1 AND m.type = 'agent' AND NOT a.archived ORDER BY m.ord", [id]);
    const briefs: { agentId: string; text: string }[] = [];
    for (const row of rows) briefs.push({ agentId: row.id, text: await squadBlock(db, id, row.id, row.id === squad.leader_id ? "leader" : "member", true) });
    return { briefs };
  });

function sized(value: unknown, what: string, max: number, empty = true): string {
  if (typeof value !== "string") throw badRequest(`${what} must be a string`);
  const text = clean(value);
  if (longerThan(text, max)) throw new Refusal(413, "field_too_long", `${what} is at most ${max} characters`);
  if (!empty && text.trim() === "") throw badRequest(`${what} must not be empty`);
  return text;
}

function routingOf(value: unknown): string {
  if (value !== "leader" && value !== "direct") throw badRequest("routing must be leader or direct");
  return value;
}

/** An agent of this workspace the person may start; an archived one is refused. */
async function startable(db: pg.PoolClient, sight: Sight, agentId: unknown): Promise<string> {
  const found = isId(agentId) ? (await db.query("SELECT archived FROM agents WHERE id = $1 AND workspace_id = $2", [agentId, sight.workspaceId])).rows[0] : undefined;
  if (found === undefined) throw badRequest("there is no such agent");
  if (found.archived) throw new Refusal(409, "agent_archived", "that agent is archived");
  const may = await mayStart(db, sight.workspaceId, agentId as string, sight.userId, null, false);
  if ("reason" in may) throw new Refusal(403, may.reason, "that agent cannot be started by you");
  return agentId as string;
}

/** A change of what the squad's agents are told is for who may start the leader and every one of them. */
async function needAll(db: pg.PoolClient, sight: Sight, squadId: string, leaderId: string): Promise<void> {
  const { rows } = await db.query("SELECT a.id FROM squad_members m JOIN agents a ON a.id = m.member_id WHERE m.squad_id = $1 AND m.type = 'agent' AND NOT a.archived", [squadId]);
  for (const agentId of new Set([leaderId, ...rows.map((one) => one.id as string)])) {
    const may = await mayStart(db, sight.workspaceId, agentId, sight.userId, null, false);
    if (!("reason" in may)) continue;
    if (may.reason === "agent_runtime_required") throw new Refusal(403, may.reason, "an agent of this squad was on a machine that has been removed");
    throw new Refusal(403, "invocation_not_allowed", "you may not start every agent of this squad");
  }
}

async function join(db: pg.PoolClient, squadId: string, type: "agent" | "person", memberId: string, role: string): Promise<boolean> {
  const made = await db.query("INSERT INTO squad_members (squad_id, type, member_id, role) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", [squadId, type, memberId, role]);
  return made.rowCount !== 0;
}

function emojiOf(value: unknown): string | null {
  return value === null ? null : sized(value, "emoji", EMOJI_MAX) || null;
}

function memberList(value: unknown): Record<string, unknown>[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MEMBERS_MAX || !value.every((one) => typeof one === "object" && one !== null && !Array.isArray(one))) throw badRequest(`members are at most ${MEMBERS_MAX}`);
  return value as Record<string, unknown>[];
}

/** One member as it is judged wherever it comes in. */
async function enlist(db: pg.PoolClient, sight: Sight, squadId: string, body: Record<string, unknown>): Promise<void> {
  const type = memberType(body["type"]);
  const role = body["role"] === undefined ? "" : sized(body["role"], "role", ROLE_MAX);
  let memberId: string;
  if (type === "agent") memberId = await startable(db, sight, body["id"]);
  else {
    const found = isId(body["id"]) ? await db.query("SELECT 1 FROM members WHERE workspace_id = $1 AND user_id = $2 AND role <> 'guest'", [sight.workspaceId, body["id"]]) : null;
    if (found === null || found.rowCount === 0) throw badRequest("there is no such member");
    memberId = body["id"] as string;
  }
  if (!(await join(db, squadId, type, memberId, role))) throw new Refusal(409, "already_member", "already in the squad");
}

/** An agent just made joins a squad, for who may change that squad. */
export async function joinNew(unit: Unit, sight: Sight, squadId: string, agentId: string): Promise<void> {
  const squad = await liveSquad(unit.db, sight.workspaceId, squadId);
  if (squad === undefined) throw badRequest("there is no such squad");
  if (!manages(sight, squad)) throw new Refusal(403, "forbidden", "you may not change this squad");
  await join(unit.db, squadId, "agent", agentId, "");
  await needAll(unit.db, sight, squadId, squad.leader_id);
  await announce(unit, sight.workspaceId, squadId);
}

export const createSquad = (feed: Feed, workspaceId: string, actor: Actor, body: Record<string, unknown>): Promise<Record<string, unknown>> =>
  write(feed, workspaceId, actor, async (unit, sight) => {
    const name = sized(body["name"], "name", NAME_MAX, false);
    const description = body["description"] === undefined ? "" : sized(body["description"], "description", DESCRIPTION_MAX);
    const instructions = body["instructions"] === undefined ? "" : sized(body["instructions"], "instructions", TEXT_MAX);
    const routing = body["routing"] === undefined ? "leader" : routingOf(body["routing"]);
    const emoji = body["emoji"] === undefined ? null : emojiOf(body["emoji"]);
    const members = memberList(body["members"]);
    const leader = await startable(unit.db, sight, body["leaderId"]);
    const id = newId("sq");
    await unit.db.query("INSERT INTO squads (id, workspace_id, name, description, instructions, routing, leader_id, created_by, created_at, emoji) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)", [
      id,
      workspaceId,
      name,
      description,
      instructions,
      routing,
      leader,
      actor.userId,
      Date.now(),
      emoji,
    ]);
    await join(unit.db, id, "agent", leader, "leader");
    for (const member of members) await enlist(unit.db, sight, id, member);
    await announce(unit, workspaceId, id);
    return shown(unit.db, sight, id);
  });

/** Gives the squad's tasks and autopilots to `agentId`; with `release` they stop being the squad's. Nothing is started. */
async function handOver(unit: Unit, workspaceId: string, squadId: string, agentId: string, release: boolean): Promise<void> {
  const keep = release ? "NULL" : "squad_id";
  const tasks = await unit.db.query(`UPDATE tasks SET agent_id = $2, squad_id = ${keep} WHERE squad_id = $1 RETURNING id`, [squadId, agentId]);
  for (const row of tasks.rows) await announceTask(unit, workspaceId, row.id);
  const autopilots = await unit.db.query(`UPDATE autopilots SET agent_id = $2, squad_id = ${keep}, revision = revision + 1 WHERE squad_id = $1 RETURNING *`, [squadId, agentId]);
  for (const row of autopilots.rows) await announceAutopilot(unit, row);
}

export const changeSquad = (feed: Feed, workspaceId: string, actor: Actor, id: string, body: Record<string, unknown>): Promise<Record<string, unknown>> =>
  change(feed, workspaceId, actor, id, async (unit, sight, row) => {
    const name = body["name"] === undefined ? row.name : sized(body["name"], "name", NAME_MAX, false);
    const description = body["description"] === undefined ? row.description : sized(body["description"], "description", DESCRIPTION_MAX);
    const instructions = body["instructions"] === undefined ? row.instructions : sized(body["instructions"], "instructions", TEXT_MAX);
    const routing = body["routing"] === undefined ? row.routing : routingOf(body["routing"]);
    const leader = body["leaderId"] === undefined || body["leaderId"] === row.leader_id ? (row.leader_id as string) : await startable(unit.db, sight, body["leaderId"]);
    const emoji = body["emoji"] === undefined ? row.emoji : emojiOf(body["emoji"]);
    await unit.db.query("UPDATE squads SET name = $2, description = $3, instructions = $4, routing = $5, leader_id = $6, emoji = $7 WHERE id = $1", [id, name, description, instructions, routing, leader, emoji]);
    if (body["emoji"] !== undefined && emoji !== null) await unit.db.query("DELETE FROM squad_avatars WHERE squad_id = $1", [id]);
    if (leader !== row.leader_id) {
      await join(unit.db, id, "agent", leader, "leader");
      // The default word moves with the lead; a role somebody typed stays.
      await unit.db.query("UPDATE squad_members SET role = CASE WHEN member_id = $2 THEN 'leader' ELSE '' END WHERE squad_id = $1 AND type = 'agent' AND ((member_id = $2 AND role = '') OR (member_id = $3 AND role = 'leader'))", [id, leader, row.leader_id]);
      await handOver(unit, workspaceId, id, leader, false);
    }
    if (instructions !== row.instructions || routing !== row.routing || leader !== row.leader_id) await needAll(unit.db, sight, id, leader);
    await announce(unit, workspaceId, id);
    return shown(unit.db, sight, id);
  });

export const deleteSquad = (feed: Feed, workspaceId: string, actor: Actor, id: string): Promise<void> =>
  change(feed, workspaceId, actor, id, async (unit, _sight, row) => {
    if (row.archived_at !== null) throw new Refusal(400, "bad_request", "this squad is already archived");
    await unit.db.query("UPDATE squads SET archived_at = $2 WHERE id = $1", [id, Date.now()]);
    await handOver(unit, workspaceId, id, row.leader_id, true);
    await squadGone(unit, workspaceId, id, row.leader_id);
    await announce(unit, workspaceId, id, "squad.deleted");
  });

function memberType(value: unknown): "agent" | "person" {
  if (value !== "agent" && value !== "person") throw badRequest("type must be agent or person");
  return value;
}

export const addMember = (feed: Feed, workspaceId: string, actor: Actor, id: string, body: Record<string, unknown>): Promise<Record<string, unknown>> =>
  change(feed, workspaceId, actor, id, async (unit, sight, row) => {
    await enlist(unit.db, sight, id, body);
    if (body["type"] === "agent") await needAll(unit.db, sight, id, row.leader_id);
    await announce(unit, workspaceId, id);
    return shown(unit.db, sight, id);
  });

/** Null takes the picture away. */
export const setSquadAvatar = (feed: Feed, workspaceId: string, actor: Actor, id: string, bytes: Buffer | null): Promise<void> =>
  change(feed, workspaceId, actor, id, async (unit) => {
    if (bytes === null) await unit.db.query("DELETE FROM squad_avatars WHERE squad_id = $1", [id]);
    else {
      await keepImage(unit.db, "squad_avatars", "squad_id", id, bytes);
      await unit.db.query("UPDATE squads SET emoji = NULL WHERE id = $1", [id]);
    }
    await announce(unit, workspaceId, id);
  });

export const readSquadAvatar = (pool: pg.Pool, workspaceId: string, actor: Actor, id: string): Promise<{ type: string; etag: string; bytes: Buffer }> =>
  read(pool, workspaceId, actor, async (db, sight) => {
    await held(db, sight, id);
    const found = (await db.query("SELECT type, etag, bytes FROM squad_avatars WHERE squad_id = $1", [id])).rows[0];
    if (found === undefined) throw notFound();
    return found;
  });

export const changeMember = (feed: Feed, workspaceId: string, actor: Actor, id: string, body: Record<string, unknown>): Promise<Record<string, unknown>> =>
  change(feed, workspaceId, actor, id, async (unit, sight, row) => {
    const type = memberType(body["type"]);
    const role = sized(body["role"], "role", ROLE_MAX);
    if (!isId(body["id"])) throw notFound();
    const before = await unit.db.query("SELECT role FROM squad_members WHERE squad_id = $1 AND type = $2 AND member_id = $3", [id, type, body["id"]]);
    if (type === "agent" && before.rows[0] !== undefined && before.rows[0].role !== role) await needAll(unit.db, sight, id, row.leader_id);
    const made = await unit.db.query("UPDATE squad_members SET role = $4 WHERE squad_id = $1 AND type = $2 AND member_id = $3", [id, type, body["id"], role]);
    if (made.rowCount === 0) throw notFound();
    await announce(unit, workspaceId, id);
    return shown(unit.db, sight, id);
  });

export const removeSquadMember = (feed: Feed, workspaceId: string, actor: Actor, id: string, wanted: { type: unknown; id: unknown }): Promise<Record<string, unknown>> =>
  change(feed, workspaceId, actor, id, async (unit, sight, row) => {
    const type = memberType(wanted.type);
    if (!isId(wanted.id)) throw notFound();
    if (type === "agent" && wanted.id === row.leader_id) throw badRequest("the leader stays until another one is named");
    const made = await unit.db.query("DELETE FROM squad_members WHERE squad_id = $1 AND type = $2 AND member_id = $3", [id, type, wanted.id]);
    if (made.rowCount === 0) throw notFound();
    await announce(unit, workspaceId, id);
    return shown(unit.db, sight, id);
  });

/** A person who leaves, or becomes a guest, is in no squad. */
export async function leaveSquads(unit: Unit, workspaceId: string, userId: string): Promise<void> {
  const { rows } = await unit.db.query(
    "DELETE FROM squad_members m USING squads s WHERE s.id = m.squad_id AND s.workspace_id = $1 AND m.type = 'person' AND m.member_id = $2 RETURNING s.id",
    [workspaceId, userId],
  );
  for (const row of rows) await announce(unit, workspaceId, row.id);
}

/** The leader's own word on what it did with a task, from inside its lead run. */
export const decide = (feed: Feed, workspaceId: string, actor: Actor, taskId: string, body: Record<string, unknown>): Promise<void> =>
  write(feed, workspaceId, actor, async (unit) => {
    if (actor.run === null) throw new Refusal(403, "not_leader", "only the squad's leader records a decision");
    const run = (await unit.db.query("SELECT task_id, agent_id, squad_id, squad_role FROM runs WHERE id = $1", [actor.run.id])).rows[0];
    if (run === undefined || run.task_id !== taskId || run.squad_role !== "leader") throw badRequest("only a leader's run records a decision, on its own task");
    if ((await roleIn(unit.db, run.squad_id, run.agent_id)) !== "leader") throw new Refusal(403, "not_leader", "you no longer lead this squad");
    const action = body["action"];
    if (action !== "action" && action !== "no_action" && action !== "failed") throw badRequest("action must be action, no_action or failed");
    const note = body["note"] === undefined ? "" : sized(body["note"], "note", NOTE_MAX);
    if (action === "no_action") await unit.db.query("UPDATE runs SET silent = true WHERE id = $1", [actor.run.id]);
    await record(unit, workspaceId, taskId, { type: "agent", id: run.agent_id }, "squad_decision", { squadId: run.squad_id, action, note });
  });
