import { createHash } from "node:crypto";
import { addDays } from "@reemoat/protocol";
import type pg from "pg";
import { transaction } from "./db.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { ARCHIVE_AFTER, archiveAfter, followers, GROUPS, hint, subscribersChanged, tell } from "./notify.js";
import { catalogue } from "./statuses.js";
import { badRequest, clean, notFound, Refusal } from "./refusal.js";
import { guest, requireSight, sightOf, taskCondition, type Sight } from "./sight.js";
import { heldTask } from "./tasks.js";

/** A person's inbox, their marks on tasks, their preferences and their subscriptions. */

const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";
const EXCERPT = 200;
const SNOOZE_MAX_MS = 366 * 24 * 60 * 60_000;

export interface Row {
  /** Null for a row of a document, which `docId` then names. */
  taskId: string | null;
  docId?: string;
  autopilotId?: string;
  agentId?: string;
  projectId?: string;
  key: string | null;
  title: string;
  unread: boolean;
  kind: string | null;
  level: string | null;
  /** Of every notice not yet read, the newest one or not. */
  unreadKinds: string[];
  /** Of all its notices, for a filter over more than the newest. */
  kinds: string[];
  actors: string[];
  actor: { type: string; id: string } | null;
  at: number;
  commentId: string | null;
  runId: string | null;
  excerpt: string | null;
  details: unknown;
  snoozedUntil: number | null;
  archivedAt: number | null;
  target: { commentId?: string; runId?: string };
}

export interface Filters {
  kind: string[];
  actor: string[];
  since: number;
  unread: string[];
  status: string[];
  priority: string[];
  working: string[];
  projectId: string[];
  assignee: string[];
  labelId: string[];
  due: string[];
  /** The day `due` is told from. */
  today: string;
  /** Fields turned round. */
  not: string[];
}

/** SQL with its values; every part of it names the person's rows `i` and their tasks `t`, none for a document's. */
function query(sight: Sight) {
  const params: unknown[] = [sight.workspaceId, sight.userId, Date.now()];
  const seen = taskCondition(sight, params, "t.project_id");
  const own = "i.workspace_id = $1 AND i.user_id = $2 AND $3::bigint > 0";
  const task = `t.id IS NOT NULL AND ${seen}`;
  const either = guest(sight) ? `i.doc_id IS NULL AND i.autopilot_id IS NULL AND ${task}` : `(i.doc_id IS NOT NULL OR i.autopilot_id IS NOT NULL OR i.agent_id IS NOT NULL OR (i.project_id IS NOT NULL AND ${seen.replaceAll("t.project_id", "i.project_id")}) OR (${task}))`;
  return {
    params,
    bind: (value: unknown): string => `$${params.push(value)}`,
    mine: `${own} AND ${either}`,
    /** For tables with no documents' rows. */
    tasked: `${own} AND ${seen}`,
  };
}

const FROM = "FROM inbox i LEFT JOIN tasks t ON t.id = i.task_id";
const ACTIVE = "i.archived_at IS NULL AND (i.snoozed_until IS NULL OR i.snoozed_until <= $3)";
const ASLEEP = "i.archived_at IS NULL AND i.snoozed_until > $3";
/** A row back from its sleep stands by the time it woke. */
const SORT = "CASE WHEN i.snoozed_until <= $3 THEN GREATEST(i.sort_at, i.snoozed_until) ELSE i.sort_at END";

/** Each row with the newest notice it has to show; `prefer` puts first those a filter found. */
async function rows(db: pg.PoolClient, sight: Sight, built: ReturnType<typeof query>, where: string, order: string, prefer = "", limit = ""): Promise<Row[]> {
  const shown = `SELECT * FROM notices n WHERE n.task_id = i.task_id AND n.user_id = i.user_id ORDER BY ${prefer === "" ? "" : `(${prefer}) DESC, `}(n.retired AND n.details->>'shelvedAt' IS NULL), n.ord DESC LIMIT 1`;
  const oldest =
    "SELECT n.comment_id, n.run_id FROM notices n WHERE n.task_id = i.task_id AND n.user_id = i.user_id AND n.ord > i.read_to AND NOT n.retired " +
    "AND (n.comment_id IS NOT NULL OR n.kind = 'task_failed') ORDER BY n.ord LIMIT 1";
  const found = await db.query(
    `SELECT i.task_id, i.doc_id, i.autopilot_id, i.agent_id, i.project_id, i.unread, i.snoozed_until, i.archived_at, ${SORT} AS at, t.number, t.title, x.kind, x.level, x.actor_type, x.actor_id, x.comment_id, x.run_id, x.details, ` +
      `ARRAY(SELECT DISTINCT n.kind FROM notices n WHERE n.task_id = i.task_id AND n.user_id = i.user_id AND n.ord > i.read_to AND NOT n.retired) AS unread_kinds, ` +
      `ARRAY(SELECT DISTINCT n.kind FROM notices n WHERE n.task_id = i.task_id AND n.user_id = i.user_id AND NOT n.retired) AS kinds, ` +
      `ARRAY(SELECT DISTINCT n.actor_id FROM notices n WHERE n.task_id = i.task_id AND n.user_id = i.user_id AND NOT n.retired AND n.actor_id IS NOT NULL) AS actors, ` +
      `c.text, o.comment_id AS old_comment, o.run_id AS old_run ${FROM} LEFT JOIN LATERAL (${shown}) x ON true ` +
      `LEFT JOIN LATERAL (${oldest}) o ON true LEFT JOIN comments c ON c.id = x.comment_id AND NOT c.deleted WHERE ${where} ORDER BY ${order} ${limit}`,
    built.params,
  );
  return found.rows.map((row) => {
    const [commentId, runId] = row.old_comment === null && row.old_run === null ? [row.comment_id, row.run_id] : [row.old_comment, row.old_run];
    return {
      ...about(row, sight),
      unread: row.unread,
      kind: row.kind,
      level: row.level,
      unreadKinds: row.unread ? row.unread_kinds : [],
      kinds: row.kinds,
      actors: row.actors,
      actor: row.actor_type === null ? null : { type: row.actor_type, id: row.actor_id },
      at: Number(row.at),
      commentId: row.comment_id,
      runId: row.run_id,
      excerpt: row.doc_id !== null ? excerpt(row.details?.excerpt ?? "") : row.autopilot_id !== null || row.agent_id !== null || row.project_id !== null ? null : row.text === null ? null : excerpt(row.text),
      details: row.details,
      snoozedUntil: row.snoozed_until === null || Number(row.snoozed_until) <= Number(built.params[2]) ? null : Number(row.snoozed_until),
      archivedAt: row.archived_at === null ? null : Number(row.archived_at),
      target: { ...(commentId === null ? {} : { commentId }), ...(runId === null ? {} : { runId }) },
    };
  });
}

/** A row is of a task, a document or an autopilot; the last two keep their title in the notice. */
function about(row: pg.QueryResultRow, sight: Sight): Pick<Row, "taskId" | "docId" | "autopilotId" | "agentId" | "projectId" | "key" | "title"> {
  if (row.doc_id !== null) return { docId: row.doc_id, taskId: null, key: null, title: row.details?.title ?? "" };
  if (row.autopilot_id !== null) return { autopilotId: row.autopilot_id, taskId: null, key: null, title: row.details?.title ?? "" };
  if (row.agent_id !== null) return { agentId: row.agent_id, taskId: null, key: null, title: row.details?.title ?? "" };
  if (row.project_id !== null) return { projectId: row.project_id, taskId: null, key: null, title: row.details?.title ?? "" };
  return { taskId: row.task_id, key: `${sight.prefix}-${row.number}`, title: row.title };
}

const excerpt = (text: string): string => clean(text.replace(/\[([^\]]*)\]\(mention:\/\/[^)]*\)/g, "$1").replace(/\s+/g, " ").trim().slice(0, EXCERPT));

async function read<T>(pool: pg.Pool, workspaceId: string, userId: string, work: (db: pg.PoolClient, sight: Sight) => Promise<T>): Promise<T> {
  return transaction(pool, async (db) => work(db, await requireSight(db, workspaceId, userId)), reading);
}

export const activeRows = (pool: pg.Pool, workspaceId: string, userId: string): Promise<{ rows: Row[]; seq: number }> =>
  read(pool, workspaceId, userId, async (db, sight) => {
    const seq = Number((await db.query("SELECT feed_seq FROM workspaces WHERE id = $1", [workspaceId])).rows[0].feed_seq);
    const built = query(sight);
    return { rows: await rows(db, sight, built, `${built.mine} AND ${ACTIVE}`, `${SORT} DESC, i.task_id`), seq };
  });

export const snoozedRows = (pool: pg.Pool, workspaceId: string, userId: string): Promise<{ rows: Row[] }> =>
  read(pool, workspaceId, userId, async (db, sight) => {
    const built = query(sight);
    return { rows: await rows(db, sight, built, `${built.mine} AND ${ASLEEP}`, "i.snoozed_until, i.task_id") };
  });

/** The days of the week `today` is in, and the six after it, as due dates are kept. */
function dueSpan(value: string, today: string): [string, string] {
  if (value === "today") return [today, today];
  if (value === "next7") return [today, addDays(today, 6)];
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  return [monday, addDays(monday, 6)];
}

/** "Or" within a field, "and" between; a row of no task answers no field of a task, turned round or not. */
function narrowed(built: ReturnType<typeof query>, filters: Filters): { where: string[]; prefer: string } {
  const where: string[] = [];
  const found: string[] = [];
  const turned = new Set(filters.not);
  const any = (name: string, sql: string): void => void where.push(turned.has(name) ? `NOT ${sql}` : sql);
  const notice = (name: string, cond: string): void => {
    any(name, `EXISTS (SELECT 1 FROM notices n WHERE n.task_id = i.task_id AND n.user_id = i.user_id AND ${cond})`);
    if (!turned.has(name)) found.push(cond);
  };
  const task = (name: string, cond: string): void => void where.push(`(t.id IS NOT NULL AND ${turned.has(name) ? "NOT " : ""}COALESCE((${cond}), false))`);
  const among = (column: string, values: string[]): string => `${column} = ANY(${built.bind(values)})`;
  if (filters.unread.length > 0) any("unread", `(i.unread = ANY(${built.bind(filters.unread.map((one) => one === "1"))}::boolean[]))`);
  if (filters.kind.length > 0) notice("kind", among("n.kind", filters.kind));
  if (filters.actor.length > 0) notice("actor", among("n.actor_id", filters.actor));
  if (filters.since > 0) notice("since", `n.at >= ${built.bind(filters.since)}::bigint`);
  if (filters.status.length > 0) task("status", among("t.status", filters.status));
  if (filters.priority.length > 0) task("priority", among("t.priority", filters.priority));
  if (filters.working.length > 0) {
    task("working", `EXISTS (SELECT 1 FROM runs r WHERE r.task_id = t.id AND r.status = 'running') = ANY(${built.bind(filters.working.map((one) => one === "1"))}::boolean[])`);
  }
  if (filters.projectId.length > 0) task("projectId", among("COALESCE(t.project_id, 'none')", filters.projectId));
  if (filters.assignee.length > 0) {
    const whom = built.bind(filters.assignee);
    const nobody = filters.assignee.includes("none") ? " OR (t.agent_id IS NULL AND t.person_id IS NULL AND t.squad_id IS NULL)" : "";
    task("assignee", `COALESCE(t.agent_id = ANY(${whom}), false) OR COALESCE(t.person_id = ANY(${whom}), false) OR COALESCE(t.squad_id = ANY(${whom}), false)${nobody}`);
  }
  if (filters.labelId.length > 0) task("labelId", `EXISTS (SELECT 1 FROM task_labels l WHERE l.task_id = t.id AND ${among("l.label_id", filters.labelId)})`);
  if (filters.due.length > 0) {
    const one = (value: string): string => {
      if (value === "none") return "t.due_on IS NULL";
      if (value === "overdue") return `(t.due_on < ${built.bind(filters.today)} AND t.category NOT IN ('done', 'closed'))`;
      const [from, to] = dueSpan(value, filters.today);
      return `(t.due_on >= ${built.bind(from)} AND t.due_on <= ${built.bind(to)})`;
    };
    task("due", filters.due.map(one).join(" OR "));
  }
  return { where, prefer: found.join(" AND ") };
}

/** A page of the archive; a cursor belongs to the filters it was made with. */
export async function archivedRows(pool: pg.Pool, workspaceId: string, userId: string, filters: Filters, limit: number, cursor: string | null): Promise<{ rows: Row[]; next: string | null }> {
  const mark = createHash("sha256").update(JSON.stringify({ ...filters, today: filters.due.length > 0 ? filters.today : "" })).digest("base64url").slice(0, 12);
  let after: { at: number; id: string } | null = null;
  if (cursor !== null) {
    const [of, at, id] = Buffer.from(cursor, "base64url").toString().split(" ");
    if (of !== mark || id === undefined || !/^\d{1,16}$/.test(at ?? "") || !/^\w+$/.test(id)) throw badRequest("that cursor is not of this list");
    after = { at: Number(at), id };
  }
  return read(pool, workspaceId, userId, async (db, sight) => {
    if (filters.status.length > 0) {
      const known = new Set((await catalogue(db, workspaceId)).map((one) => one.key));
      if (filters.status.some((one) => !known.has(one))) throw badRequest("there is no such status");
    }
    const built = query(sight);
    const filtered = narrowed(built, filters);
    const where = [built.mine, "i.archived_at IS NOT NULL", ...filtered.where];
    if (after !== null) where.push(`(i.sort_at, i.task_id) < (${built.bind(after.at)}::bigint, ${built.bind(after.id)})`);
    const found = await rows(db, sight, built, where.join(" AND "), "i.sort_at DESC, i.task_id DESC", filtered.prefer, `LIMIT ${built.bind(limit + 1)}`);
    const page = found.slice(0, limit);
    const last = page.at(-1);
    if (found.length <= limit || last === undefined) return { rows: page, next: null };
    const stood = (await db.query("SELECT sort_at FROM inbox WHERE task_id = $1 AND user_id = $2", [last.docId ?? last.autopilotId ?? last.agentId ?? last.projectId ?? last.taskId, userId])).rows[0].sort_at;
    return { rows: page, next: Buffer.from(`${mark} ${stood} ${last.docId ?? last.autopilotId ?? last.agentId ?? last.projectId ?? last.taskId}`).toString("base64url") };
  });
}

async function unreadCount(db: pg.PoolClient, sight: Sight): Promise<number> {
  const built = query(sight);
  return (await db.query(`SELECT count(*)::int AS n ${FROM} WHERE ${built.mine} AND ${ACTIVE} AND i.unread`, built.params)).rows[0].n;
}

export const count = (pool: pg.Pool, workspaceId: string, userId: string): Promise<{ unread: number }> =>
  read(pool, workspaceId, userId, async (db, sight) => ({ unread: await unreadCount(db, sight) }));

export async function summary(pool: pg.Pool, userId: string): Promise<{ workspaces: { id: string; unread: number }[] }> {
  return transaction(
    pool,
    async (db) => {
      const mine = await db.query("SELECT workspace_id FROM members WHERE user_id = $1 ORDER BY created_at, workspace_id", [userId]);
      const workspaces: { id: string; unread: number }[] = [];
      for (const { workspace_id: id } of mine.rows) workspaces.push({ id, unread: await unreadCount(db, (await sightOf(db, id, userId)) as Sight) });
      return { workspaces };
    },
    reading,
  );
}

/** A write to one's own rows. */
async function own<T>(feed: Feed, workspaceId: string, userId: string, work: (unit: Unit, sight: Sight) => Promise<T>): Promise<T> {
  return feed.write(async (unit) => work(unit, await enter(unit, workspaceId, userId)));
}

/** What a row's address names: a task the person sees, or a document they have a row for. */
async function heldRow(db: pg.PoolClient, sight: Sight, id: string): Promise<{ project: string | null | undefined; taskId: string | null; docId?: string; autopilotId?: string; agentId?: string; task: pg.QueryResultRow | null }> {
  const other = guest(sight)
    ? undefined
    : (await db.query("SELECT doc_id, autopilot_id, agent_id, project_id FROM inbox WHERE task_id = $1 AND user_id = $2 AND workspace_id = $3 AND (doc_id IS NOT NULL OR autopilot_id IS NOT NULL OR agent_id IS NOT NULL OR project_id IS NOT NULL)", [id, sight.userId, sight.workspaceId])).rows[0];
  if (other !== undefined) return { project: undefined, taskId: null, ...(other.doc_id !== null ? { docId: id } : other.agent_id !== null ? { agentId: other.agent_id as string } : other.project_id !== null ? {} : { autopilotId: id }), task: null };
  const task = await heldTask(db, sight, id);
  return { project: task.project_id, taskId: id, task };
}

export type RowAction = "read" | "unread" | "archive" | "unarchive";

const ACTIONS: Record<RowAction, { set: string; when: string }> = {
  read: {
    set: "unread = false, read_to = COALESCE((SELECT max(ord) FROM notices n WHERE n.task_id = i.task_id AND n.user_id = i.user_id), 0)",
    when: "(i.snoozed_until IS NULL OR i.snoozed_until <= $3) AND i.unread",
  },
  unread: { set: "unread = true", when: "(i.snoozed_until IS NULL OR i.snoozed_until <= $3) AND NOT i.unread" },
  archive: { set: "archived_at = $3, snoozed_until = NULL", when: "i.archived_at IS NULL" },
  // A row holding nothing but questions already closed stays: they do not come back.
  unarchive: {
    set: "archived_at = NULL",
    when:
      "i.archived_at IS NOT NULL AND (EXISTS (SELECT 1 FROM notices n WHERE n.task_id = i.task_id AND n.user_id = i.user_id AND NOT n.retired) " +
      "OR NOT EXISTS (SELECT 1 FROM notices n WHERE n.task_id = i.task_id AND n.user_id = i.user_id AND n.kind = 'agent_question' AND n.retired))",
  },
};

export async function actOnRow(feed: Feed, workspaceId: string, userId: string, taskId: string, action: RowAction): Promise<{ changed: number }> {
  return own(feed, workspaceId, userId, async (unit, sight) => {
    const row = await heldRow(unit.db, sight, taskId);
    const { set, when } = ACTIONS[action];
    const done = await unit.db.query(`UPDATE inbox i SET ${set} WHERE i.task_id = $1 AND i.user_id = $2 AND $3::bigint > 0 AND ${when}`, [taskId, userId, Date.now()]);
    // Taken out by hand, a closed question no longer stands for the row.
    if (action === "unarchive" && done.rowCount !== 0) await unit.db.query("UPDATE notices SET details = NULL WHERE task_id = $1 AND user_id = $2 AND kind = 'agent_question' AND retired", [taskId, userId]);
    if (done.rowCount !== 0) await hint(unit, workspaceId, "inbox.changed", row.taskId, row.project, [userId], row.docId, row.autopilotId, row.agentId);
    return { changed: done.rowCount ?? 0 };
  });
}

export type BulkAction = "read-all" | "archive-all" | "archive-read" | "archive-completed";

export async function actOnAll(feed: Feed, workspaceId: string, userId: string, action: BulkAction): Promise<{ changed: number }> {
  return own(feed, workspaceId, userId, async (unit, sight) => {
    const built = query(sight);
    const which: Record<BulkAction, string> = {
      "read-all": `${ACTIVE} AND i.unread`,
      "archive-all": ACTIVE,
      "archive-read": `${ACTIVE} AND NOT i.unread`,
      "archive-completed": "i.archived_at IS NULL AND t.category IN ('done', 'closed')",
    };
    const set = action === "read-all" ? ACTIONS.read.set : ACTIONS.archive.set;
    const done = await unit.db.query(
      `UPDATE inbox i SET ${set} WHERE i.user_id = $2 AND i.task_id IN (SELECT i.task_id ${FROM} WHERE ${built.mine} AND ${which[action]})`,
      built.params,
    );
    if (done.rowCount !== 0) await hint(unit, workspaceId, "inbox.changed", null, undefined, [userId]);
    return { changed: done.rowCount ?? 0 };
  });
}

export async function snooze(feed: Feed, workspaceId: string, userId: string, taskId: string, until: unknown): Promise<Row> {
  return own(feed, workspaceId, userId, async (unit, sight) => {
    const row = await heldRow(unit.db, sight, taskId);
    const now = Date.now();
    if (typeof until !== "number" || !Number.isSafeInteger(until) || until <= now || until > now + SNOOZE_MAX_MS) throw badRequest("until must be a time within 366 days from now");
    const held = (await unit.db.query("SELECT archived_at FROM inbox WHERE task_id = $1 AND user_id = $2", [taskId, userId])).rows[0];
    if (held !== undefined && held.archived_at !== null) throw new Refusal(400, "archived", "an archived row cannot be put to sleep");
    // A task with no row gets one to come back with.
    if (held === undefined && row.task !== null) await tell(unit, row.task, [userId], { kind: "snoozed", actor: { type: "system", id: "system" } });
    await unit.db.query(
      "UPDATE inbox i SET unread = true, snoozed_until = $3, snoozed_at = COALESCE((SELECT max(ord) FROM notices n WHERE n.task_id = i.task_id AND n.user_id = i.user_id), 0) " +
        "WHERE i.task_id = $1 AND i.user_id = $2",
      [taskId, userId, until],
    );
    await hint(unit, workspaceId, "inbox.changed", row.taskId, row.project, [userId], row.docId, row.autopilotId, row.agentId);
    const built = query(sight);
    return (await rows(unit.db, sight, built, `${built.mine} AND i.task_id = ${built.bind(taskId)}`, "i.task_id"))[0] as Row;
  });
}

export async function unsnooze(feed: Feed, workspaceId: string, userId: string, taskId: string, wanted: { read: boolean; discard: boolean }): Promise<{ changed: number }> {
  return own(feed, workspaceId, userId, async (unit, sight) => {
    const row = await heldRow(unit.db, sight, taskId);
    const asleep = "i.task_id = $1 AND i.user_id = $2 AND i.snoozed_until > $3";
    const params = [taskId, userId, Date.now()];
    let changed = 0;
    if (wanted.discard) {
      const only = `EXISTS (SELECT 1 FROM inbox i WHERE ${asleep}) AND NOT EXISTS (SELECT 1 FROM notices n WHERE n.task_id = $1 AND n.user_id = $2 AND n.kind <> 'snoozed')`;
      const bare = (await unit.db.query(`SELECT 1 WHERE ${only}`, params)).rowCount !== 0;
      if (bare) changed = await erase(unit, taskId, userId);
    }
    if (changed === 0) {
      const unread = wanted.read ? ", unread = EXISTS (SELECT 1 FROM notices n WHERE n.task_id = i.task_id AND n.user_id = i.user_id AND n.ord > i.snoozed_at)" : "";
      changed = (await unit.db.query(`UPDATE inbox i SET snoozed_until = NULL${unread} WHERE ${asleep}`, params)).rowCount ?? 0;
    }
    if (changed !== 0) await hint(unit, workspaceId, "inbox.changed", row.taskId, row.project, [userId], row.docId, row.autopilotId, row.agentId);
    return { changed };
  });
}

async function erase(unit: Unit, taskId: string, userId: string): Promise<number> {
  await unit.db.query("DELETE FROM notices WHERE task_id = $1 AND user_id = $2", [taskId, userId]);
  return (await unit.db.query("DELETE FROM inbox WHERE task_id = $1 AND user_id = $2", [taskId, userId])).rowCount ?? 0;
}

export async function removeRow(feed: Feed, workspaceId: string, userId: string, taskId: string, archived: boolean): Promise<void> {
  await own(feed, workspaceId, userId, async (unit, sight) => {
    const row = await heldRow(unit.db, sight, taskId);
    const there = await unit.db.query(`SELECT 1 FROM inbox WHERE task_id = $1 AND user_id = $2 AND archived_at IS ${archived ? "NOT NULL" : "NULL"}`, [taskId, userId]);
    if (there.rowCount === 0) throw notFound();
    await erase(unit, taskId, userId);
    await hint(unit, workspaceId, "inbox.changed", row.taskId, row.project, [userId], row.docId, row.autopilotId, row.agentId);
  });
}

/** The task's own unread mark; reading it reads its row too. */
export async function markTask(feed: Feed, workspaceId: string, userId: string, taskId: string, unread: boolean): Promise<void> {
  await own(feed, workspaceId, userId, async (unit, sight) => {
    const task = await heldTask(unit.db, sight, taskId);
    const done = unread
      ? await unit.db.query("INSERT INTO task_marks (workspace_id, task_id, user_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [workspaceId, taskId, userId])
      : await unit.db.query("DELETE FROM task_marks WHERE task_id = $1 AND user_id = $2", [taskId, userId]);
    if (done.rowCount !== 0) await hint(unit, workspaceId, "unread.changed", taskId, task.project_id, [userId]);
    if (unread) return;
    const row = await unit.db.query(`UPDATE inbox i SET ${ACTIONS.read.set} WHERE i.task_id = $1 AND i.user_id = $2 AND $3::bigint > 0 AND ${ACTIONS.read.when}`, [taskId, userId, Date.now()]);
    if (row.rowCount !== 0) await hint(unit, workspaceId, "inbox.changed", taskId, task.project_id, [userId]);
  });
}

export const unreadTasks = (pool: pg.Pool, workspaceId: string, userId: string): Promise<{ taskIds: string[] }> =>
  read(pool, workspaceId, userId, async (db, sight) => {
    const built = query(sight);
    const { rows } = await db.query(`SELECT i.task_id FROM task_marks i JOIN tasks t ON t.id = i.task_id WHERE ${built.tasked} ORDER BY t.number`, built.params);
    return { taskIds: rows.map((row) => row.task_id as string) };
  });

type Preferences = Record<string, string | boolean>;

const preferencesOf = async (db: pg.PoolClient, workspaceId: string, userId: string): Promise<Preferences> => {
  const held = (await db.query("SELECT data FROM preferences WHERE workspace_id = $1 AND user_id = $2", [workspaceId, userId])).rows[0]?.data ?? {};
  // A top-level `auto_archive_*` is from when it was not obeyed, and is passed over for good: the person's own are under `archive`.
  const groups = Object.fromEntries(Object.entries(held as Record<string, unknown>).filter(([key]) => key !== "archive" && !Object.hasOwn(ARCHIVE_AFTER, key)));
  return { ...GROUPS, ...(groups as Preferences), ...archiveAfter(held) };
};

export const readPreferences = (pool: pg.Pool, workspaceId: string, userId: string): Promise<Preferences> =>
  read(pool, workspaceId, userId, (db) => preferencesOf(db, workspaceId, userId));

/** Only the keys sent, so that two pages do not undo each other. */
export async function changePreferences(feed: Feed, workspaceId: string, userId: string, wanted: Record<string, unknown>): Promise<Preferences> {
  for (const [key, value] of Object.entries(wanted)) {
    const group = Object.hasOwn(GROUPS, key) && (key === "others_issues" ? ["key_updates", "all"] : ["all", "muted"]).includes(value as string);
    if (!group && !(Object.hasOwn(ARCHIVE_AFTER, key) && typeof value === "boolean")) throw badRequest("there is no such preference or value");
  }
  const groups = Object.fromEntries(Object.entries(wanted).filter(([key]) => !Object.hasOwn(ARCHIVE_AFTER, key)));
  const archive = Object.fromEntries(Object.entries(wanted).filter(([key]) => Object.hasOwn(ARCHIVE_AFTER, key)));
  return own(feed, workspaceId, userId, async (unit) => {
    await unit.db.query(
      "INSERT INTO preferences AS p (workspace_id, user_id, data) VALUES ($1, $2, $3::jsonb || jsonb_build_object('archive', $4::jsonb)) " +
        "ON CONFLICT (workspace_id, user_id) DO UPDATE SET data = p.data || $3::jsonb || jsonb_build_object('archive', COALESCE(p.data->'archive', '{}'::jsonb) || $4::jsonb)",
      [workspaceId, userId, JSON.stringify(groups), JSON.stringify(archive)],
    );
    await unit.emitTo(workspaceId, "preferences.changed", {}, [userId], {});
    return preferencesOf(unit.db, workspaceId, userId);
  });
}

export const listSubscribers = (pool: pg.Pool, workspaceId: string, userId: string, taskId: string): Promise<{ subscribers: object[] }> =>
  read(pool, workspaceId, userId, async (db, sight) => {
    const all = await followers(db, await heldTask(db, sight, taskId));
    return { subscribers: guest(sight) ? all.filter((one) => one.userId === userId) : all };
  });

export type Subscribing = "subscribe" | "unsubscribe" | "subtree" | "undo";

export async function changeSubscription(feed: Feed, workspaceId: string, userId: string, taskId: string, whom: string | null, what: Subscribing): Promise<void> {
  await own(feed, workspaceId, userId, async (unit, sight) => {
    const task = await heldTask(unit.db, sight, taskId);
    const other = whom ?? userId;
    if (other !== userId) {
      if (guest(sight)) throw new Refusal(403, "forbidden", "a guest changes only their own subscription");
      if ((await sightOf(unit.db, workspaceId, other)) === null) throw notFound();
    }
    const pair = [workspaceId, taskId, other];
    let changed = 0;
    if (what === "subscribe") {
      const done = await unit.db.query(
        "INSERT INTO subscriptions AS s (workspace_id, task_id, user_id, reason) VALUES ($1, $2, $3, 'manual') ON CONFLICT (task_id, user_id) " +
          "DO UPDATE SET reason = 'manual', unsubscribed = false, subtree = false WHERE s.unsubscribed OR s.reason = 'delegated'",
        pair,
      );
      changed = done.rowCount ?? 0;
    } else if (what === "undo") {
      const held = (await unit.db.query("SELECT reason, unsubscribed, subtree FROM subscriptions WHERE task_id = $1 AND user_id = $2", [taskId, other])).rows[0];
      if (held === undefined || !held.unsubscribed || held.subtree) throw new Refusal(409, "nothing_to_undo", "there is nothing to undo");
      if (held.reason === null) await unit.db.query("DELETE FROM subscriptions WHERE task_id = $1 AND user_id = $2", [taskId, other]);
      else await unit.db.query("UPDATE subscriptions SET unsubscribed = false WHERE task_id = $1 AND user_id = $2", [taskId, other]);
      changed = 1;
    } else {
      const tree =
        what === "subtree"
          ? "WITH RECURSIVE below(id) AS (SELECT $2::text UNION SELECT t.id FROM below b JOIN tasks t ON t.parent_id = b.id)"
          : "WITH below(id) AS (SELECT $2::text)";
      const done = await unit.db.query(
        `${tree} INSERT INTO subscriptions AS s (workspace_id, task_id, user_id, unsubscribed, subtree) SELECT $1, b.id, $3, true, $4 FROM below b ` +
          "ON CONFLICT (task_id, user_id) DO UPDATE SET unsubscribed = true, subtree = $4 WHERE NOT s.unsubscribed OR (NOT s.subtree AND $4)",
        [...pair, what === "subtree"],
      );
      changed = done.rowCount ?? 0;
    }
    if (changed !== 0) await subscribersChanged(unit, task);
  });
}

/** What goes with somebody who is no longer a member. */
export async function forget(unit: Unit, workspaceId: string, userId: string): Promise<void> {
  for (const table of ["task_marks", "notices", "inbox", "subscriptions", "preferences"]) {
    await unit.db.query(`DELETE FROM ${table} WHERE workspace_id = $1 AND user_id = $2`, [workspaceId, userId]);
  }
}
