import { randomBytes } from "node:crypto";
import type pg from "pg";
import { actorSight, enterActor, type Actor } from "./actor.js";
import { CronError, isZone, parse, wallOf } from "./cron.js";
import { chainAfter, mayStart } from "./dispatch.js";
import { transaction } from "./db.js";
import { lockWorkspaces, type Feed, type Unit } from "./feed.js";
import { failedToFire, fire, firingOf, type Env } from "./firings.js";
import { filtersOf } from "./hooks.js";
import { hint } from "./notify.js";
import { badRequest, clean, newId, notFound, Refusal } from "./refusal.js";
import { announceRun, runOf } from "./runs.js";
import { guest, need, seesProject, sightOf, taskCondition, visibleProjects, type Sight } from "./sight.js";
import { longerThan } from "./text.js";
import type { Vault } from "./secrets.js";

/** Autopilots and their triggers: who reads and changes them, when a schedule falls due and when one is stopped. */

const TITLE_MAX = 200;
const PROMPT_MAX = 65_536;
const AUTOPILOTS_MAX = 100;
const TRIGGERS_MAX = 20;
const LABEL_MAX = 200;
const KEY_MAX = 255;
const LATE_MS = 5 * 60_000;
const RETRY_MINUTES = [1, 5, 15];
const START_GRACE_MS = 60_000;
const WEEK_MS = 7 * 24 * 60 * 60_000;
const FAILING_MIN = 50;
const FAILING_SHARE = 0.9;
const KEPT_MS = 30 * 24 * 60 * 60_000;
const DUE_MAX = 100;
const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";

export interface Quiet {
  off?: true;
  start?: string;
  end?: string;
  timezone?: string;
}

const time = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const word = (value: unknown): value is string => typeof value === "string" && /^\w{1,100}$/.test(value);

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Null for none; `off` turns the workspace's window off for one autopilot. */
export function quietOf(value: unknown): Quiet | null {
  if (value === null) return null;
  const bad = badRequest("quiet is null, {off: true} or {start, end, timezone} with HH:MM times that differ");
  if (!isObject(value)) throw bad;
  if (value["off"] === true && Object.keys(value).length === 1) return { off: true };
  const { start, end, timezone } = value;
  if (typeof start !== "string" || typeof end !== "string" || !HH_MM.test(start) || !HH_MM.test(end) || start === end || typeof timezone !== "string" || !isZone(timezone)) throw bad;
  return { start, end, timezone };
}

export function inQuiet(at: number, quiet: Quiet): boolean {
  const shown = new Date(wallOf(at, quiet.timezone as string)).toISOString().slice(11, 16);
  const [start, end] = [quiet.start as string, quiet.end as string];
  return start < end ? shown >= start && shown < end : shown >= start || shown < end;
}

export function windowEnd(at: number, quiet: Quiet): number {
  const [hour, minute] = (quiet.end as string).split(":").map(Number);
  return parse(`${minute} ${hour} * * *`).next(at, quiet.timezone as string) as number;
}

/** The next time a schedule will be run, as it is shown. */
function nextOf(trigger: pg.QueryResultRow, now: number): number | null {
  if (trigger.kind !== "schedule" || !trigger.enabled) return null;
  const held = time(trigger.next_run_at);
  return held !== null && held > now ? held : parse(trigger.cron).next(now, trigger.timezone);
}

async function collaboratorsOf(db: pg.PoolClient, ids: string[]): Promise<Map<string, { userId: string; addedBy: string }[]>> {
  const { rows } = await db.query("SELECT autopilot_id, user_id, added_by FROM autopilot_collaborators WHERE autopilot_id = ANY($1) ORDER BY added_at, user_id", [ids]);
  const found = new Map<string, { userId: string; addedBy: string }[]>(ids.map((id) => [id, []]));
  for (const row of rows) found.get(row.autopilot_id)?.push({ userId: row.user_id, addedBy: row.added_by });
  return found;
}

const boss = (sight: Sight): boolean => sight.role === "owner" || sight.role === "admin";

function autopilotOf(sight: Sight, row: pg.QueryResultRow, collaborators: { userId: string; addedBy: string }[]): Record<string, unknown> {
  const manages = sight.userId === row.created_by || boss(sight);
  return {
    id: row.id,
    title: row.title,
    prompt: row.prompt,
    projectId: row.project_id,
    assignee: row.squad_id === null ? { type: "agent", id: row.agent_id } : { type: "squad", id: row.squad_id },
    mode: row.mode,
    status: row.status,
    pauseReason: row.pause_reason,
    quiet: row.quiet,
    taskTitle: row.task_title,
    subscribers: row.subscribers,
    collaborators,
    createdBy: row.created_by,
    createdAt: Number(row.created_at),
    lastRunAt: time(row.last_run_at),
    revision: row.revision,
    may: { change: manages || collaborators.some((one) => one.userId === sight.userId), collaborate: manages },
  };
}

/** Who may not start the agent may not have it do anything, whatever else they may change. */
export async function needStart(db: pg.PoolClient, sight: Sight, agentId: string, projectId: string | null): Promise<void> {
  const may = await mayStart(db, sight.workspaceId, agentId, sight.userId, projectId);
  if (!("reason" in may)) return;
  if (may.reason === "agent_runtime_required") throw new Refusal(403, may.reason, "the machine of that agent was removed");
  throw new Refusal(403, "invocation_not_allowed", "you may not start that agent here");
}

/** A webhook's address starts the agent, so it is told only to who may do that themselves. */
async function seesAddress(db: pg.PoolClient, sight: Sight, actor: Actor, row: pg.QueryResultRow): Promise<boolean> {
  if (actor.run !== null || !(await mayChange(db, sight, row))) return false;
  return "agent" in (await mayStart(db, sight.workspaceId, row.agent_id, sight.userId, row.project_id));
}

function triggerOf(row: pg.QueryResultRow, mayChange: boolean, now: number): Record<string, unknown> {
  return {
    id: row.id,
    kind: row.kind,
    label: row.label,
    enabled: row.enabled,
    createdBy: row.created_by,
    cron: row.cron,
    timezone: row.timezone,
    nextRunAt: nextOf(row, now),
    source: row.source,
    filters: row.filters,
    path: mayChange && row.key !== null ? `/team/v1/hooks/${row.key}` : null,
    signed: row.secret !== null,
    secretLast4: row.secret_last4 ?? null,
  };
}

/** Guests are turned away before anything is looked up. */
export function needMember(sight: Sight): void {
  need(sight, "owner", "admin", "member");
}

/** The autopilot, if `sight` sees its project. */
export async function heldAutopilot(db: pg.PoolClient, sight: Sight, id: string, locked = false): Promise<pg.QueryResultRow> {
  needMember(sight);
  const params: unknown[] = [id, sight.workspaceId];
  const sql = `SELECT a.* FROM autopilots a WHERE a.id = $1 AND a.workspace_id = $2 AND ${taskCondition(sight, params, "a.project_id")}${locked ? " FOR UPDATE" : ""}`;
  const row = (await db.query(sql, params)).rows[0];
  if (row === undefined) throw notFound();
  return row;
}

/** Whether `sight` may change an autopilot it sees. */
export async function mayChange(db: pg.PoolClient, sight: Sight, row: pg.QueryResultRow): Promise<boolean> {
  if (row.created_by === sight.userId || boss(sight)) return true;
  return (await db.query("SELECT 1 FROM autopilot_collaborators WHERE autopilot_id = $1 AND user_id = $2", [row.id, sight.userId])).rowCount !== 0;
}

export async function needChange(db: pg.PoolClient, sight: Sight, row: pg.QueryResultRow, code = "autopilot_forbidden"): Promise<void> {
  if (!(await mayChange(db, sight, row))) throw new Refusal(403, code, "you may not change this autopilot");
}

export async function announceAutopilot(unit: Unit, row: pg.QueryResultRow, kind: "autopilot.changed" | "autopilot.deleted" = "autopilot.changed"): Promise<void> {
  await unit.emit(row.workspace_id, kind, { id: row.id }, { project: row.project_id });
}

async function read<T>(pool: pg.Pool, workspaceId: string, actor: Actor, work: (db: pg.PoolClient, sight: Sight) => Promise<T>): Promise<T> {
  return transaction(
    pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      needMember(sight);
      return work(db, sight);
    },
    reading,
  );
}

export async function write<T>(feed: Feed, workspaceId: string, actor: Actor, work: (unit: Unit, sight: Sight) => Promise<T>): Promise<T> {
  return feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    needMember(sight);
    return work(unit, sight);
  });
}

export const listAutopilots = (pool: pg.Pool, workspaceId: string, actor: Actor, now: number): Promise<{ autopilots: Record<string, unknown>[] }> =>
  read(pool, workspaceId, actor, async (db, sight) => {
    const params: unknown[] = [workspaceId];
    const { rows } = await db.query(`SELECT a.* FROM autopilots a WHERE a.workspace_id = $1 AND a.status <> 'archived' AND ${taskCondition(sight, params, "a.project_id")} ORDER BY a.ord`, params);
    const ids = rows.map((row) => row.id as string);
    const collaborators = await collaboratorsOf(db, ids);
    const triggers = (await db.query("SELECT * FROM triggers WHERE autopilot_id = ANY($1) ORDER BY ord", [ids])).rows;
    const last = await db.query("SELECT DISTINCT ON (autopilot_id) autopilot_id, status FROM firings WHERE autopilot_id = ANY($1) ORDER BY autopilot_id, ord DESC", [ids]);
    const statuses = new Map(last.rows.map((row) => [row.autopilot_id as string, row.status as string]));
    return {
      autopilots: rows.map((row) => {
        const own = triggers.filter((one) => one.autopilot_id === row.id);
        const times = row.status === "active" ? own.map((one) => nextOf(one, now)).filter((one): one is number => one !== null) : [];
        return {
          ...autopilotOf(sight, row, collaborators.get(row.id) ?? []),
          triggerKinds: [...new Set(own.map((one) => one.kind as string))],
          schedules: own.filter((one) => one.kind === "schedule").map((one) => ({ cron: one.cron, timezone: one.timezone, enabled: one.enabled })),
          nextRunAt: times.length === 0 ? null : Math.min(...times),
          lastStatus: statuses.get(row.id) ?? null,
        };
      }),
    };
  });

async function shown(db: pg.PoolClient, sight: Sight, id: string): Promise<Record<string, unknown>> {
  const row = await heldAutopilot(db, sight, id);
  return autopilotOf(sight, row, (await collaboratorsOf(db, [id])).get(id) ?? []);
}

export const readAutopilot = (pool: pg.Pool, workspaceId: string, actor: Actor, id: string, now: number): Promise<{ autopilot: Record<string, unknown>; triggers: Record<string, unknown>[] }> =>
  read(pool, workspaceId, actor, async (db, sight) => {
    const row = await heldAutopilot(db, sight, id);
    const may = await seesAddress(db, sight, actor, row);
    const { rows } = await db.query("SELECT * FROM triggers WHERE autopilot_id = $1 ORDER BY ord", [id]);
    return { autopilot: await shown(db, sight, id), triggers: rows.map((one) => triggerOf(one, may, now)) };
  });

/** A `{{…}}` other than the date is a placeholder that would never be filled. */
function placeholders(value: string, what: string): void {
  if ((value.match(/\{\{[^{}]*\}\}/g) ?? []).some((one) => one !== "{{date}}")) throw badRequest(`${what} knows no placeholder but {{date}}`);
}

function sized(value: unknown, what: string, max: number): string {
  if (typeof value !== "string") throw badRequest(`${what} must be a string`);
  const read = clean(value);
  if (longerThan(read, max)) throw new Refusal(413, "field_too_long", `${what} is at most ${max} characters`);
  if (read.trim() === "") throw badRequest(`${what} must not be empty`);
  return read;
}

interface Fields {
  title: string;
  prompt: string;
  projectId: string | null;
  agentId: string;
  squadId: string | null;
  mode: string;
  quiet: Quiet | null;
  taskTitle: string | null;
  subscribers: string[];
}

const fieldsOfRow = (row: pg.QueryResultRow): Fields => ({
  title: row.title,
  prompt: row.prompt,
  projectId: row.project_id,
  agentId: row.agent_id,
  squadId: row.squad_id,
  mode: row.mode,
  quiet: row.quiet,
  taskTitle: row.task_title,
  subscribers: row.subscribers,
});

async function requireAgent(db: pg.PoolClient, workspaceId: string, agentId: string): Promise<void> {
  const row = (await db.query("SELECT archived FROM agents WHERE id = $1 AND workspace_id = $2 AND NOT builder", [agentId, workspaceId])).rows[0];
  if (row === undefined) throw badRequest("there is no such assignee");
  if (row.archived) throw new Refusal(422, "agent_archived", "that agent is archived");
}

/** The squad's leader, who has to be one the writer may start. */
async function requireSquad(db: pg.PoolClient, sight: Sight, squadId: string, projectId: string | null): Promise<string> {
  const squad = (await db.query("SELECT leader_id, archived_at FROM squads WHERE id = $1 AND workspace_id = $2", [squadId, sight.workspaceId])).rows[0];
  if (squad === undefined) throw badRequest("there is no such assignee");
  if (squad.archived_at !== null) throw new Refusal(409, "squad_archived", "that squad is archived");
  await requireAgent(db, sight.workspaceId, squad.leader_id);
  const may = await mayStart(db, sight.workspaceId, squad.leader_id, sight.userId, projectId);
  if ("reason" in may) throw new Refusal(403, may.reason, "the squad's leader cannot be started here");
  return squad.leader_id;
}

async function requireOpenProject(db: pg.PoolClient, sight: Sight, projectId: string | null): Promise<void> {
  if (projectId === null) return;
  const row = (await db.query("SELECT id, access, archived FROM projects WHERE id = $1 AND workspace_id = $2", [projectId, sight.workspaceId])).rows[0];
  if (row === undefined || !seesProject(sight, { id: row.id, access: row.access })) throw notFound();
  if (row.archived) throw new Refusal(409, "project_archived", "that project is archived");
}

/** Only what was sent, over what there is. */
async function fieldsOf(db: pg.PoolClient, sight: Sight, body: Record<string, unknown>, before: Fields | null): Promise<Fields> {
  const sent = (key: string): boolean => body[key] !== undefined;
  const out: Fields = before === null ? { title: "", prompt: "", projectId: null, agentId: "", squadId: null, mode: "", quiet: null, taskTitle: null, subscribers: [] } : { ...before };
  if (before === null || sent("title")) {
    out.title = sized(body["title"], "title", TITLE_MAX);
    placeholders(out.title, "title");
  }
  if (before === null || sent("prompt")) out.prompt = sized(body["prompt"], "prompt", PROMPT_MAX);
  if (before === null || sent("mode")) {
    if (body["mode"] !== "create_task" && body["mode"] !== "run_only") throw new Refusal(400, "bad_request", "mode must be create_task or run_only");
    out.mode = body["mode"];
  }
  if (before === null || sent("assignee")) {
    const assignee = body["assignee"];
    if (!isObject(assignee) || (assignee["type"] !== "agent" && assignee["type"] !== "squad") || !word(assignee["id"])) throw badRequest("assignee is {type: \"agent\" or \"squad\", id}");
    if (assignee["type"] === "squad") out.squadId = assignee["id"];
    else {
      if (before === null || before.squadId !== null || assignee["id"] !== before.agentId) await requireAgent(db, sight.workspaceId, assignee["id"]);
      out.agentId = assignee["id"];
      out.squadId = null;
    }
  }
  if (sent("projectId")) {
    const projectId = body["projectId"];
    if (projectId !== null && !word(projectId)) throw notFound();
    if (before === null || projectId !== before.projectId) await requireOpenProject(db, sight, projectId);
    out.projectId = projectId;
  }
  // After the project: a leader is asked about there.
  if (out.squadId !== null && out.squadId !== (before?.squadId ?? null)) out.agentId = await requireSquad(db, sight, out.squadId, out.projectId);
  if (sent("quiet")) out.quiet = quietOf(body["quiet"]);
  if (sent("taskTitle")) {
    out.taskTitle = body["taskTitle"] === null || body["taskTitle"] === "" ? null : sized(body["taskTitle"], "taskTitle", TITLE_MAX);
    if (out.taskTitle !== null) placeholders(out.taskTitle, "taskTitle");
  }
  if (sent("subscribers")) {
    const list = body["subscribers"];
    if (!Array.isArray(list) || list.length > 100 || !list.every(word)) throw badRequest("subscribers must be a list of at most 100 members");
    const wanted = [...new Set(list)];
    const found = await db.query("SELECT user_id FROM members WHERE workspace_id = $1 AND user_id = ANY($2)", [sight.workspaceId, wanted]);
    // A page sends back whoever it read, so a change drops those who have left since.
    if (before === null && found.rows.length !== wanted.length) throw badRequest("subscribers must be members");
    out.subscribers = wanted.filter((one) => found.rows.some((row) => row.user_id === one));
  }
  return out;
}

/** Whether what a firing would say, or who would hear it, is another than before. */
const rewritten = (before: Fields, after: Fields): boolean =>
  (["title", "prompt", "taskTitle", "mode", "projectId", "agentId", "squadId"] as const).some((key) => before[key] !== after[key]);

/** The triggers become the writer's, and what still waits to say the old words for another is called off. */
async function takeOver(unit: Unit, sight: Sight, row: pg.QueryResultRow): Promise<void> {
  await unit.db.query("UPDATE triggers SET created_by = $2 WHERE autopilot_id = $1", [row.id, sight.userId]);
  const { rows } = await unit.db.query(
    "UPDATE runs r SET status = 'cancelled', finished_at = $4 FROM firings f WHERE f.id = r.fire_id AND f.autopilot_id = $1 AND r.task_id IS NULL AND r.status = 'queued' AND (r.started_by <> $2 OR r.agent_id <> $3) RETURNING r.*",
    [row.id, sight.userId, row.agent_id, unit.now()],
  );
  for (const run of rows) await announceRun(unit, row.workspace_id, runOf(run));
}

async function capacity(db: pg.PoolClient, workspaceId: string): Promise<void> {
  const { rows } = await db.query("SELECT count(*)::int AS n FROM autopilots WHERE workspace_id = $1 AND status <> 'archived'", [workspaceId]);
  if (rows[0].n >= AUTOPILOTS_MAX) throw new Refusal(409, "too_many_autopilots", `a workspace has at most ${AUTOPILOTS_MAX} autopilots`);
}

const values = (f: Fields): unknown[] => [f.title, f.prompt, f.projectId, f.agentId, f.mode, f.quiet === null ? null : JSON.stringify(f.quiet), f.taskTitle, f.subscribers, f.squadId];

export const createAutopilot = (feed: Feed, workspaceId: string, actor: Actor, body: Record<string, unknown>): Promise<Record<string, unknown>> =>
  write(feed, workspaceId, actor, async (unit, sight) => {
    const fields = await fieldsOf(unit.db, sight, body, null);
    await needStart(unit.db, sight, fields.agentId, fields.projectId);
    await capacity(unit.db, workspaceId);
    const id = newId("ap");
    await unit.db.query(
      "INSERT INTO autopilots (title, prompt, project_id, agent_id, mode, quiet, task_title, subscribers, squad_id, id, workspace_id, created_by, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)",
      [...values(fields), id, workspaceId, actor.userId, unit.now()],
    );
    const autopilot = await heldAutopilot(unit.db, sight, id);
    // In the same write, so a trigger that is refused makes no autopilot.
    const trigger = body["trigger"] ?? null;
    if (trigger === null) {
      await announceAutopilot(unit, autopilot);
      return shown(unit.db, sight, id);
    }
    if (!isObject(trigger)) throw badRequest("trigger must be an object");
    const made = await makeTrigger(unit, sight, actor, autopilot, trigger);
    return { ...(await shown(unit.db, sight, id)), trigger: made };
  });

export const changeAutopilot = (feed: Feed, workspaceId: string, actor: Actor, id: string, body: Record<string, unknown>, listed = false): Promise<Record<string, unknown>> =>
  write(feed, workspaceId, actor, async (unit, sight) => {
    const before = await heldAutopilot(unit.db, sight, id, true);
    await needChange(unit.db, sight, before);
    if (listed && before.status === "archived") throw new Refusal(409, "autopilot_archived", "that autopilot is deleted");
    // Pausing what is paused would drop why it was.
    if (listed && before.status === body["status"]) return shown(unit.db, sight, id);
    if (body["revision"] !== undefined && body["revision"] !== null && body["revision"] !== before.revision) {
      throw new Refusal(409, "autopilot_update_conflict", "the autopilot has changed since it was read");
    }
    const fields = await fieldsOf(unit.db, sight, body, fieldsOfRow(before));
    const changed = rewritten(fieldsOfRow(before), fields);
    // Resuming makes the triggers the resumer's, as new words do.
    const resumed = body["status"] === "active" && before.status !== "active";
    if (changed) await needStart(unit.db, sight, fields.agentId, fields.projectId);
    await unit.db.query("DELETE FROM autopilot_collaborators c WHERE c.autopilot_id = $1 AND NOT EXISTS (SELECT 1 FROM members m WHERE m.workspace_id = $2 AND m.user_id = c.user_id AND m.role <> 'guest')", [id, workspaceId]);
    let status = before.status as string;
    let reason = before.pause_reason as string | null;
    if (body["status"] !== undefined) {
      const wanted = body["status"];
      if (wanted !== "active" && wanted !== "paused" && wanted !== "archived") throw badRequest("status must be active, paused or archived");
      if (wanted === "active") {
        if (fields.squadId === null) await requireAgent(unit.db, workspaceId, fields.agentId);
        else await requireSquad(unit.db, sight, fields.squadId, fields.projectId);
        await requireOpenProject(unit.db, sight, fields.projectId);
        if (resumed) await needStart(unit.db, sight, fields.agentId, fields.projectId);
      }
      if (before.status === "archived" && wanted !== "archived") await capacity(unit.db, workspaceId);
      status = wanted;
      reason = null;
    }
    const { rows } = await unit.db.query(
      "UPDATE autopilots SET title = $1, prompt = $2, project_id = $3, agent_id = $4, mode = $5, quiet = $6, task_title = $7, subscribers = $8, squad_id = $9, status = $10, pause_reason = $11, revision = revision + 1 WHERE id = $12 RETURNING *",
      [...values(fields), status, reason, id],
    );
    if (changed || resumed) await takeOver(unit, sight, rows[0]);
    await announceAutopilot(unit, rows[0]);
    if (before.project_id !== rows[0].project_id) await announceAutopilot(unit, before);
    unit.due();
    return shown(unit.db, sight, id);
  });

export const archiveAutopilot = (feed: Feed, workspaceId: string, actor: Actor, id: string): Promise<void> =>
  write(feed, workspaceId, actor, async (unit, sight) => {
    const row = await heldAutopilot(unit.db, sight, id, true);
    await needChange(unit.db, sight, row);
    if (row.status === "archived") return;
    await unit.db.query("UPDATE autopilots SET status = 'archived', pause_reason = NULL, revision = revision + 1 WHERE id = $1", [id]);
    await announceAutopilot(unit, row, "autopilot.deleted");
  });

const BATCH_MAX = 100;
const BATCH_STATUS: Record<string, string> = { pause: "paused", resume: "active" };

/** Each in a write of its own and by its own rights, so that one refused stops nobody. */
export async function batchAutopilots(feed: Feed, pool: pg.Pool, workspaceId: string, actor: Actor, body: Record<string, unknown>): Promise<{ done: string[]; refused: { id: string; code: string }[] }> {
  await read(pool, workspaceId, actor, async () => {});
  const { ids, action } = body;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > BATCH_MAX || !ids.every(word)) throw badRequest(`ids must be a list of 1 to ${BATCH_MAX} autopilots`);
  if (action !== "pause" && action !== "resume" && action !== "archive") throw badRequest("action must be pause, resume or archive");
  const done: string[] = [];
  const refused: { id: string; code: string }[] = [];
  for (const id of new Set(ids)) {
    try {
      if (action === "archive") await archiveAutopilot(feed, workspaceId, actor, id);
      else await changeAutopilot(feed, workspaceId, actor, id, { status: BATCH_STATUS[action] }, true);
      done.push(id);
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      refused.push({ id, code: error.code });
    }
  }
  return { done, refused };
}

export const setCollaborator = (feed: Feed, workspaceId: string, actor: Actor, id: string, userId: string, add: boolean): Promise<void> =>
  write(feed, workspaceId, actor, async (unit, sight) => {
    const row = await heldAutopilot(unit.db, sight, id, true);
    if (row.created_by !== sight.userId && !boss(sight)) throw new Refusal(403, "autopilot_forbidden", "you may not choose who changes this autopilot");
    if (add) {
      const member = await sightOf(unit.db, workspaceId, userId);
      if (member === null || guest(member)) throw badRequest("a collaborator is a member and no guest");
      await unit.db.query("INSERT INTO autopilot_collaborators (autopilot_id, user_id, added_by, added_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", [id, userId, sight.userId, unit.now()]);
    } else await unit.db.query("DELETE FROM autopilot_collaborators WHERE autopilot_id = $1 AND user_id = $2", [id, userId]);
    await announceAutopilot(unit, row);
  });

function zoneOf(value: unknown): string {
  if (typeof value !== "string" || !isZone(value)) throw new Refusal(400, "invalid_timezone", "that is not a time zone");
  return value;
}

/** The line as kept, and its first time after `now`. */
function scheduled(cron: unknown, zone: string, now: number): { cron: string; next: number | null } {
  if (typeof cron !== "string") throw new Refusal(400, "invalid_cron", "cron must be a string");
  try {
    return { cron: clean(cron), next: parse(cron).next(now, zone) };
  } catch (error) {
    if (error instanceof CronError) throw new Refusal(400, error.code, error.message);
    throw error;
  }
}

export function cronPreview(cron: unknown, zone: unknown, now: number): { times: number[] } {
  const where = zone === undefined || zone === "" ? "UTC" : zoneOf(zone);
  const line = scheduled(cron, where, now);
  const times: number[] = [];
  for (let next = line.next; next !== null && times.length < 3; next = parse(line.cron).next(next, where)) times.push(next);
  return { times };
}

function labelOf(value: unknown): string {
  if (typeof value !== "string" || value.length > LABEL_MAX) throw badRequest(`label is at most ${LABEL_MAX} characters`);
  return clean(value);
}

const flagOf = (value: unknown): boolean => {
  if (typeof value !== "boolean") throw badRequest("enabled must be true or false");
  return value;
};

const newKey = (): string => `whk_${randomBytes(32).toString("base64url")}`;

/** A trigger of an autopilot the writer may change. */
async function onTrigger<T>(
  feed: Feed,
  workspaceId: string,
  actor: Actor,
  id: string,
  triggerId: string,
  work: (unit: Unit, sight: Sight, autopilot: pg.QueryResultRow, trigger: pg.QueryResultRow) => Promise<T>,
): Promise<T> {
  return write(feed, workspaceId, actor, async (unit, sight) => {
    const row = await heldAutopilot(unit.db, sight, id, true);
    await needChange(unit.db, sight, row);
    const trigger = (await unit.db.query("SELECT * FROM triggers WHERE id = $1 AND autopilot_id = $2 FOR UPDATE", [triggerId, id])).rows[0];
    if (trigger === undefined) throw notFound();
    return work(unit, sight, row, trigger);
  });
}

async function answered(unit: Unit, sight: Sight, actor: Actor, autopilot: pg.QueryResultRow, triggerId: string): Promise<Record<string, unknown>> {
  await announceAutopilot(unit, autopilot);
  const row = (await unit.db.query("SELECT * FROM triggers WHERE id = $1", [triggerId])).rows[0];
  unit.due();
  return triggerOf(row, await seesAddress(unit.db, sight, actor, autopilot), unit.now());
}

const WEBHOOK_ONLY = ["source", "filters"];
const SCHEDULE_ONLY = ["cron", "timezone"];

function fitting(body: Record<string, unknown>, kind: string): void {
  const foreign = kind === "schedule" ? WEBHOOK_ONLY : SCHEDULE_ONLY;
  const one = foreign.find((key) => body[key] !== undefined && body[key] !== null);
  if (one !== undefined) throw badRequest(`a ${kind} trigger has no ${one}`);
}

async function makeTrigger(unit: Unit, sight: Sight, actor: Actor, autopilot: pg.QueryResultRow, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { id, workspace_id: workspaceId } = autopilot;
  const kind = body["kind"];
  if (kind !== "schedule" && kind !== "webhook") throw badRequest("kind must be schedule or webhook");
  fitting(body, kind);
  await needStart(unit.db, sight, autopilot.agent_id, autopilot.project_id);
  const held = await unit.db.query("SELECT count(*)::int AS n FROM triggers WHERE autopilot_id = $1", [id]);
  if (held.rows[0].n >= TRIGGERS_MAX) throw new Refusal(409, "too_many_triggers", `an autopilot has at most ${TRIGGERS_MAX} triggers`);
  const label = body["label"] === undefined ? "" : labelOf(body["label"]);
  const enabled = body["enabled"] === undefined ? true : flagOf(body["enabled"]);
  let cron: string | null = null;
  let zone: string | null = null;
  let next: number | null = null;
  let source: string | null = null;
  let filters: unknown[] | null = null;
  if (kind === "schedule") {
    zone = body["timezone"] === undefined || body["timezone"] === null ? "UTC" : zoneOf(body["timezone"]);
    ({ cron, next } = scheduled(body["cron"], zone, unit.now()));
  } else {
    source = (body["source"] ?? "generic") as string;
    if (source !== "generic" && source !== "github") throw badRequest("source must be generic or github");
    filters = filtersOf(body["filters"] ?? null);
  }
  const triggerId = newId("trg");
  await unit.db.query(
    "INSERT INTO triggers (id, workspace_id, autopilot_id, kind, label, enabled, created_by, created_at, cron, timezone, next_run_at, source, filters, key) " +
      "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)",
    [triggerId, workspaceId, id, kind, label, enabled, actor.userId, unit.now(), cron, zone, next, source, filters === null ? null : JSON.stringify(filters), kind === "webhook" ? newKey() : null],
  );
  return answered(unit, sight, actor, autopilot, triggerId);
}

export const createTrigger = (feed: Feed, workspaceId: string, actor: Actor, id: string, body: Record<string, unknown>): Promise<Record<string, unknown>> =>
  write(feed, workspaceId, actor, async (unit, sight) => {
    const autopilot = await heldAutopilot(unit.db, sight, id, true);
    await needChange(unit.db, sight, autopilot);
    return makeTrigger(unit, sight, actor, autopilot, body);
  });

export const changeTrigger = (feed: Feed, workspaceId: string, actor: Actor, id: string, triggerId: string, body: Record<string, unknown>): Promise<Record<string, unknown>> =>
  onTrigger(feed, workspaceId, actor, id, triggerId, async (unit, sight, autopilot, trigger) => {
    if (body["kind"] !== undefined && body["kind"] !== trigger.kind) throw badRequest("a trigger's kind is not changed");
    if (body["source"] !== undefined && body["source"] !== trigger.source) throw badRequest("a trigger's source is not changed");
    fitting(trigger.kind === "webhook" ? { ...body, source: undefined } : body, trigger.kind);
    const label = body["label"] === undefined ? trigger.label : labelOf(body["label"]);
    const enabled = body["enabled"] === undefined ? trigger.enabled : flagOf(body["enabled"]);
    const filters = body["filters"] === undefined ? trigger.filters : filtersOf(body["filters"]);
    await unit.db.query("UPDATE triggers SET label = $2, enabled = $3, filters = $4 WHERE id = $1", [triggerId, label, enabled, filters === null ? null : JSON.stringify(filters)]);
    const refiltered = body["filters"] !== undefined && JSON.stringify(filters) !== JSON.stringify(filtersOf(trigger.filters));
    const zone = body["timezone"] === undefined || body["timezone"] === null ? trigger.timezone : zoneOf(body["timezone"]);
    const wanted = body["cron"] === undefined || body["cron"] === null ? trigger.cron : body["cron"];
    const retimed = trigger.kind === "schedule" && (wanted !== trigger.cron || zone !== trigger.timezone);
    if (retimed || refiltered || (enabled && !trigger.enabled)) await claimTrigger(unit, sight, autopilot, triggerId);
    if (retimed) {
      // A changed schedule looks only forward.
      const line = scheduled(wanted, zone, unit.now());
      await unit.db.query("UPDATE triggers SET cron = $2, timezone = $3, next_run_at = $4, held_until = NULL, retry_at = NULL, retry_planned = NULL, tries = 0 WHERE id = $1", [triggerId, line.cron, zone, line.next]);
    }
    return answered(unit, sight, actor, autopilot, triggerId);
  });

async function claimTrigger(unit: Unit, sight: Sight, autopilot: pg.QueryResultRow, triggerId: string): Promise<void> {
  await needStart(unit.db, sight, autopilot.agent_id, autopilot.project_id);
  await unit.db.query("UPDATE triggers SET created_by = $2 WHERE id = $1", [triggerId, sight.userId]);
}

export const deleteTrigger = (feed: Feed, workspaceId: string, actor: Actor, id: string, triggerId: string): Promise<void> =>
  onTrigger(feed, workspaceId, actor, id, triggerId, async (unit, _sight, autopilot) => {
    await unit.db.query("DELETE FROM triggers WHERE id = $1", [triggerId]);
    await announceAutopilot(unit, autopilot);
  });

export const rotateKey = (feed: Feed, workspaceId: string, actor: Actor, id: string, triggerId: string): Promise<Record<string, unknown>> =>
  onTrigger(feed, workspaceId, actor, id, triggerId, async (unit, sight, autopilot, trigger) => {
    if (trigger.kind !== "webhook") throw badRequest("only a webhook has an address");
    await claimTrigger(unit, sight, autopilot, triggerId);
    await unit.db.query("UPDATE triggers SET key = $2 WHERE id = $1", [triggerId, newKey()]);
    return answered(unit, sight, actor, autopilot, triggerId);
  });

export const setSecret = (feed: Feed, vault: Vault, workspaceId: string, actor: Actor, id: string, triggerId: string, secret: unknown): Promise<Record<string, unknown>> =>
  onTrigger(feed, workspaceId, actor, id, triggerId, async (unit, sight, autopilot, trigger) => {
    if (trigger.kind !== "webhook") throw badRequest("only a webhook has a secret");
    if (typeof secret !== "string" || (secret !== "" && (secret.length < 16 || secret.length > 256)) || secret !== clean(secret)) throw badRequest("secret is 16 to 256 characters, or empty");
    if (secret !== "" && !vault.keyed) throw new Refusal(409, "secrets_not_configured", "this server has no key to keep secrets under");
    if (secret !== "" || trigger.secret !== null) await claimTrigger(unit, sight, autopilot, triggerId);
    const sealed = secret === "" ? null : vault.seal(workspaceId, triggerId, "trigger_secret", secret);
    await unit.db.query("UPDATE triggers SET secret = $2, secret_last4 = $3 WHERE id = $1", [triggerId, sealed, secret === "" ? null : secret.slice(-4)]);
    return answered(unit, sight, actor, autopilot, triggerId);
  });

export const runByHand = (feed: Feed, workspaceId: string, actor: Actor, id: string, key: string | null, env: Env): Promise<Record<string, unknown>> =>
  write(feed, workspaceId, actor, async (unit, sight) => {
    const autopilot = await heldAutopilot(unit.db, sight, id, true);
    await needChange(unit.db, sight, autopilot, "autopilot_trigger_forbidden");
    if (key !== null && (key.length === 0 || key.length > KEY_MAX)) throw badRequest(`an idempotency key is 1 to ${KEY_MAX} characters`);
    if (autopilot.status !== "active") throw badRequest("this autopilot is not active");
    const seen = async (row: pg.QueryResultRow): Promise<Record<string, unknown>> => {
      const params: unknown[] = [row.task_id];
      const task = await unit.db.query(`SELECT 1 FROM tasks t WHERE t.id = $1 AND ${taskCondition(sight, params, "t.project_id")}`, params);
      return firingOf(row, task.rowCount !== 0, true);
    };
    if (key !== null) {
      const first = (await unit.db.query("SELECT * FROM firings WHERE autopilot_id = $1 AND key = $2 AND status <> 'skipped' ORDER BY ord LIMIT 1", [id, clean(key)])).rows[0];
      if (first !== undefined) return seen(first);
    }
    const chain = actor.run === null ? 1 : await chainAfter(unit.db, actor.run.id);
    const made = await fire(
      unit,
      autopilot,
      { source: "manual", triggerId: null, initiator: actor.userId, byPerson: actor.run === null, plannedAt: null, zone: "UTC", payload: null, key: key === null ? null : clean(key), chain },
      env,
    );
    return seen(made as pg.QueryResultRow);
  });

export interface Page {
  limit: number;
  offset: number;
}

export const listFirings = (pool: pg.Pool, workspaceId: string, actor: Actor, id: string, page: Page): Promise<{ firings: Record<string, unknown>[]; total: number }> =>
  read(pool, workspaceId, actor, async (db, sight) => {
    await heldAutopilot(db, sight, id);
    const total = (await db.query("SELECT count(*)::int AS n FROM firings WHERE autopilot_id = $1", [id])).rows[0].n;
    const { rows } = await db.query("SELECT * FROM firings WHERE autopilot_id = $1 ORDER BY ord DESC LIMIT $2 OFFSET $3", [id, page.limit, page.offset]);
    const sees = await seenTasks(db, sight, rows.map((row) => row.task_id as string));
    return { firings: rows.map((row) => firingOf(row, sees.has(row.task_id), false)), total };
  });

async function seenTasks(db: pg.PoolClient, sight: Sight, ids: string[]): Promise<Set<string>> {
  const params: unknown[] = [ids];
  const { rows } = await db.query(`SELECT t.id FROM tasks t WHERE t.id = ANY($1) AND ${taskCondition(sight, params, "t.project_id")}`, params);
  return new Set(rows.map((row) => row.id as string));
}

export const readFiring = (pool: pg.Pool, workspaceId: string, actor: Actor, id: string, fireId: string): Promise<Record<string, unknown>> =>
  read(pool, workspaceId, actor, async (db, sight) => {
    await heldAutopilot(db, sight, id);
    const row = (await db.query("SELECT * FROM firings WHERE id = $1 AND autopilot_id = $2", [fireId, id])).rows[0];
    if (row === undefined) throw notFound();
    return firingOf(row, (await seenTasks(db, sight, [row.task_id])).has(row.task_id), true);
  });

export function deliveryOf(row: pg.QueryResultRow, whole: boolean): Record<string, unknown> {
  return {
    id: row.id,
    triggerId: row.trigger_id,
    status: row.status,
    code: row.code,
    event: row.event,
    at: Number(row.at),
    fireId: row.fire_id,
    replayOf: row.replay_of,
    ...(whole ? { headers: row.headers, body: row.body } : {}),
  };
}

export const listDeliveries = (pool: pg.Pool, workspaceId: string, actor: Actor, id: string, page: Page): Promise<{ deliveries: Record<string, unknown>[]; total: number }> =>
  read(pool, workspaceId, actor, async (db, sight) => {
    await heldAutopilot(db, sight, id);
    const total = (await db.query("SELECT count(*)::int AS n FROM deliveries WHERE autopilot_id = $1", [id])).rows[0].n;
    const { rows } = await db.query("SELECT * FROM deliveries WHERE autopilot_id = $1 ORDER BY ord DESC LIMIT $2 OFFSET $3", [id, page.limit, page.offset]);
    return { deliveries: rows.map((row) => deliveryOf(row, false)), total };
  });

export const readDelivery = (pool: pg.Pool, workspaceId: string, actor: Actor, id: string, deliveryId: string): Promise<Record<string, unknown>> =>
  read(pool, workspaceId, actor, async (db, sight) => {
    await heldAutopilot(db, sight, id);
    const row = (await db.query("SELECT * FROM deliveries WHERE id = $1 AND autopilot_id = $2", [deliveryId, id])).rows[0];
    if (row === undefined) throw notFound();
    return deliveryOf(row, true);
  });

/** New firings only; nothing resumes of itself. */
export async function pauseAutopilots(unit: Unit, workspaceId: string, by: { creator: string } | { project: string }): Promise<void> {
  const [theirs, value, reason] =
    "creator" in by
      ? ["(created_by = $2 OR EXISTS (SELECT 1 FROM triggers t WHERE t.autopilot_id = autopilots.id AND t.created_by = $2))", by.creator, "member_removed"]
      : ["project_id = $2", by.project, "project_archived"];
  const { rows } = await unit.db.query(
    `UPDATE autopilots SET status = 'paused', pause_reason = $3, revision = revision + 1 WHERE workspace_id = $1 AND ${theirs} AND status = 'active' RETURNING *`,
    [workspaceId, value, reason],
  );
  for (const row of rows) await announceAutopilot(unit, row);
}

export async function dueSchedules(pool: pg.Pool, now: number): Promise<{ id: string; workspaceId: string }[]> {
  const { rows } = await pool.query(
    "SELECT t.id, t.workspace_id FROM triggers t JOIN autopilots a ON a.id = t.autopilot_id WHERE t.kind = 'schedule' AND t.enabled AND a.status = 'active' " +
      "AND (t.next_run_at <= $1 OR t.held_until <= $1 OR t.retry_at <= $1) ORDER BY LEAST(t.next_run_at, t.held_until, t.retry_at), t.ord LIMIT $2",
    [now, DUE_MAX],
  );
  return rows.map((row) => ({ id: row.id, workspaceId: row.workspace_id }));
}

/** The trigger as it stands under the lock, if its schedule may still run. */
async function claimable(unit: Unit, triggerId: string, workspaceId: string): Promise<{ trigger: pg.QueryResultRow; autopilot: pg.QueryResultRow; quiet: Quiet | null } | null> {
  await lockWorkspaces(unit.db, [workspaceId]);
  const trigger = (await unit.db.query("SELECT * FROM triggers WHERE id = $1 AND kind = 'schedule' AND enabled FOR UPDATE", [triggerId])).rows[0];
  if (trigger === undefined) return null;
  const autopilot = (await unit.db.query("SELECT a.*, w.quiet AS workspace_quiet FROM autopilots a JOIN workspaces w ON w.id = a.workspace_id WHERE a.id = $1 AND a.status = 'active'", [trigger.autopilot_id])).rows[0];
  if (autopilot === undefined) return null;
  const quiet = (autopilot.quiet ?? autopilot.workspace_quiet) as Quiet | null;
  return { trigger, autopilot, quiet: quiet === null || quiet.off === true ? null : quiet };
}

/** The newest time of the schedule that has come and is not older than five minutes. */
function newest(trigger: pg.QueryResultRow, now: number): number | null {
  const cron = parse(trigger.cron);
  let from = Math.max(Number(trigger.next_run_at) - 1, now - LATE_MS - 1);
  let found: number | null = null;
  for (let next = cron.next(from, trigger.timezone); next !== null && next <= now; next = cron.next(from, trigger.timezone)) found = from = next;
  return found;
}

const past = (value: unknown, now: number): boolean => value !== null && Number(value) <= now;

/** One due schedule, in one write: the time is moved on and the firing made together. */
export async function runSchedule(feed: Feed, triggerId: string, workspaceId: string, env: Env, startedAt: number): Promise<void> {
  await feed.write(async (unit) => {
    const found = await claimable(unit, triggerId, workspaceId);
    if (found === null) return;
    const { trigger, autopilot, quiet } = found;
    const now = unit.now();
    const due = past(trigger.next_run_at, now);
    const held = past(trigger.held_until, now);
    const retried = past(trigger.retry_at, now);
    if (!due && !held && !retried) return;
    let next = time(trigger.next_run_at);
    let holding = held ? null : time(trigger.held_until);
    let planned: number | null = null;
    if (due) {
      planned = newest(trigger, now);
      next = parse(trigger.cron).next(now, trigger.timezone);
      if (planned !== null && quiet !== null && inQuiet(planned, quiet)) {
        holding = windowEnd(planned, quiet);
        planned = null;
      }
    }
    if (planned === null && held && now - Number(trigger.held_until) <= LATE_MS) planned = Number(trigger.held_until);
    if (planned === null && retried && !(due && holding !== null)) planned = Number(trigger.retry_planned);
    if (planned !== null && autopilot.mode === "run_only" && now - startedAt < START_GRACE_MS) {
      const machine = (await unit.db.query("SELECT machine_id FROM agents WHERE id = $1", [autopilot.agent_id])).rows[0]?.machine_id;
      // The machines have not had the time to link again.
      if (machine !== undefined && !env.online(machine)) return;
    }
    // A newer time takes the place of the one being tried again.
    const retrying = planned === null && !retried && holding === null;
    await unit.db.query("UPDATE triggers SET next_run_at = $2, held_until = $3, retry_at = CASE WHEN $4 THEN retry_at END, retry_planned = CASE WHEN $4 THEN retry_planned END, tries = CASE WHEN $4 THEN tries ELSE 0 END WHERE id = $1", [
      triggerId,
      next,
      holding,
      retrying,
    ]);
    if (planned === null) return;
    await fire(unit, autopilot, { source: "schedule", triggerId, initiator: trigger.created_by, byPerson: false, plannedAt: planned, zone: trigger.timezone, payload: null, key: null, chain: 1 }, env);
  });
}

/** What made a schedule fail rolled everything back: it is tried again, three times, then written down as failed. */
export async function failSchedule(feed: Feed, triggerId: string, workspaceId: string, error: unknown): Promise<void> {
  await feed.write(async (unit) => {
    const found = await claimable(unit, triggerId, workspaceId);
    if (found === null) return;
    const { trigger, autopilot } = found;
    const now = unit.now();
    const due = past(trigger.next_run_at, now);
    if (!due && !past(trigger.held_until, now) && !past(trigger.retry_at, now)) return;
    const fresh = (due ? newest(trigger, now) : null) ?? (past(trigger.held_until, now) ? Number(trigger.held_until) : null);
    const planned = fresh ?? (trigger.retry_planned === null ? null : Number(trigger.retry_planned));
    const tries = (fresh === null ? (trigger.tries as number) : 0) + 1;
    const wait = RETRY_MINUTES[tries - 1];
    const again = planned !== null && wait !== undefined;
    await unit.db.query("UPDATE triggers SET next_run_at = $2, held_until = NULL, retry_at = $3, retry_planned = $4, tries = $5 WHERE id = $1", [
      triggerId,
      due ? parse(trigger.cron).next(now, trigger.timezone) : time(trigger.next_run_at),
      again ? now + wait * 60_000 : null,
      again ? planned : null,
      again ? tries : 0,
    ]);
    if (planned !== null && !again) await failedToFire(unit, autopilot, triggerId, trigger.created_by, planned, clean(error instanceof Error ? error.message : String(error)).slice(0, 500));
  });
}

/** Stops an autopilot whose occasions nearly all fail, and says so to whoever can act. */
export async function monitor(feed: Feed, pool: pg.Pool): Promise<void> {
  const failing = (where: string): string =>
    "SELECT a.* FROM autopilots a WHERE a.status = 'active' AND (SELECT count(*) FILTER (WHERE f.status = 'failed') >= " +
    `${FAILING_SHARE} * count(*) AND count(*) >= ${FAILING_MIN} FROM firings f WHERE f.autopilot_id = a.id AND f.status IN ('completed', 'failed') AND f.finished_at > $1)${where}`;
  const { rows } = await pool.query(failing(""), [feed.now() - WEEK_MS]);
  for (const row of rows) {
    await feed.write(async (unit) => {
      await lockWorkspaces(unit.db, [row.workspace_id]);
      if ((await unit.db.query(failing(" AND a.id = $2"), [unit.now() - WEEK_MS, row.id])).rowCount === 0) return;
      const paused = (await unit.db.query("UPDATE autopilots SET status = 'paused', pause_reason = 'failures', revision = revision + 1 WHERE id = $1 RETURNING *", [row.id])).rows[0];
      await announceAutopilot(unit, paused);
      await noticed(unit, paused);
    });
  }
}

const LASTING = ["no_initiator", "invocation_not_allowed", "agent_archived", "agent_runtime_required", "project_access_blocked"];
const SKIPS = 3;

/** Stops an autopilot whose last occasions were all skipped for a reason that stays; counted since it was last stopped by itself. */
export async function stalled(unit: Unit, autopilotId: string): Promise<void> {
  const { rows } = await unit.db.query(
    "SELECT status, code FROM firings WHERE autopilot_id = $1 AND source <> 'manual' " +
      "AND started_at > COALESCE((SELECT max(at) FROM notices WHERE autopilot_id = $1 AND kind = 'autopilot_paused'), 0) ORDER BY ord DESC LIMIT $2",
    [autopilotId, SKIPS],
  );
  if (rows.length < SKIPS || !rows.every((one) => one.status === "skipped" && LASTING.includes(one.code))) return;
  const reason = rows[0].code as string;
  const paused = (await unit.db.query("UPDATE autopilots SET status = 'paused', pause_reason = $2, revision = revision + 1 WHERE id = $1 AND status = 'active' RETURNING *", [autopilotId, reason])).rows[0];
  if (paused === undefined) return;
  await announceAutopilot(unit, paused);
  await noticed(unit, paused, reason);
}

/** The one notice an autopilot sends: to its creator, else to every owner and admin. */
async function noticed(unit: Unit, autopilot: pg.QueryResultRow, reason?: string): Promise<void> {
  const workspaceId = autopilot.workspace_id as string;
  const creator = await sightOf(unit.db, workspaceId, autopilot.created_by);
  const seen = creator !== null && !guest(creator) && (autopilot.project_id === null || (await visibleProjects(unit.db, creator)).has(autopilot.project_id));
  const users: string[] = seen
    ? [autopilot.created_by]
    : (await unit.db.query("SELECT user_id FROM members WHERE workspace_id = $1 AND role IN ('owner', 'admin')", [workspaceId])).rows.map((row) => row.user_id as string);
  const now = unit.now();
  await unit.db.query(
    "INSERT INTO inbox AS i (workspace_id, task_id, autopilot_id, user_id, sort_at) SELECT $1, $2, $2, u, $4 FROM unnest($3::text[]) u " +
      "ON CONFLICT (task_id, user_id) DO UPDATE SET unread = true, archived_at = NULL, sort_at = $4, snoozed_until = NULL",
    [workspaceId, autopilot.id, users, now],
  );
  await unit.db.query(
    "INSERT INTO notices (workspace_id, task_id, autopilot_id, user_id, kind, level, actor_type, actor_id, at, details) SELECT $1, $2, $2, u, 'autopilot_paused', 'action_required', 'system', 'system', $4, $5 FROM unnest($3::text[]) u",
    [workspaceId, autopilot.id, users, now, JSON.stringify({ title: autopilot.title, ...(reason === undefined ? {} : { reason }) })],
  );
  await hint(unit, workspaceId, "inbox.changed", null, undefined, users, undefined, autopilot.id);
}

/** Bodies and headers go after thirty days; the rows and their keys stay. */
export async function dropBodies(pool: pg.Pool, now: number): Promise<void> {
  await pool.query("UPDATE deliveries SET body = NULL, headers = NULL WHERE at < $1 AND (body IS NOT NULL OR headers IS NOT NULL)", [now - KEPT_MS]);
}
