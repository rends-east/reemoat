import type { PropertyValues } from "@reemoat/protocol";
import type pg from "pg";
import { actorSight, type Actor } from "./actor.js";
import { transaction } from "./db.js";
import type { Unit } from "./feed.js";
import { propertiesOf } from "./properties.js";
import { notFound } from "./refusal.js";
import { runOf, stampStop, type Run } from "./runs.js";
import { requireSight, seenRun, seenTask, taskCondition, taskSeer, visibleProjects, type Sight } from "./sight.js";
import { reactionsOf, type Reaction } from "./reactions.js";
import { linksOf, shownLinks, type Links } from "./ties.js";

/** A task as it is read: its own row, its newest run, and as much of its links as the reader sees. */

export const PRIORITIES = ["urgent", "high", "medium", "low", "none"];

/** What every reader of the task is shown alike. */
export interface TaskBase {
  id: string;
  number: number;
  key: string;
  title: string;
  description: string;
  status: string;
  category: string;
  priority: string;
  agentId: string | null;
  personId: string | null;
  /** While set, `agentId` is this squad's leader. */
  squadId: string | null;
  /** A wake-up still to come, else one that was stopped; null for a guest. */
  wakeup: "planned" | "paused" | null;
  /** Up on every change of the title or the description. */
  textRevision: number;
  reactions: Reaction[];
  /** The comment this task was made out of. */
  fromCommentId: string | null;
  projectId: string | null;
  stage: number | null;
  labelIds: string[];
  /** What is set of the living properties, by their ids. */
  properties: PropertyValues;
  startOn: string | null;
  dueOn: string | null;
  position: number;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  run: Run | null;
}

export type Task = TaskBase & ReturnType<typeof shownLinks>;

export interface Loaded {
  base: TaskBase;
  links: Links;
}

export const RUNS_OF = "SELECT * FROM runs WHERE task_id = $1 ORDER BY ord DESC";

/** Rows of `tasks` with what hangs on them, in a fixed number of queries. */
export async function loadRows(db: pg.PoolClient, prefix: string, rows: pg.QueryResultRow[]): Promise<Loaded[]> {
  const ids = rows.map((row) => row.id as string);
  const newest = await db.query("SELECT DISTINCT ON (task_id) * FROM runs WHERE task_id = ANY($1) ORDER BY task_id, ord DESC", [ids]);
  const runs = new Map(newest.rows.map((row) => [row.task_id as string, runOf(row)]));
  const named = await db.query("SELECT t.task_id, l.id FROM task_labels t JOIN labels l ON l.id = t.label_id WHERE t.task_id = ANY($1) ORDER BY l.folded, l.id", [ids]);
  const labels = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const row of named.rows) labels.get(row.task_id)?.push(row.id);
  const links = await linksOf(db, ids);
  const properties = await propertiesOf(db, ids);
  const reactions = await reactionsOf(db, "task_id", ids);
  const rules = await db.query(
    "SELECT task_id, CASE WHEN bool_or(enabled) THEN 'planned' WHEN bool_or(disabled_at IS NULL AND paused_reason IS NOT NULL) THEN 'paused' END AS wakeup FROM wakeups WHERE task_id = ANY($1) GROUP BY task_id",
    [ids],
  );
  const wakeups = new Map(rules.rows.map((row) => [row.task_id as string, row.wakeup as "planned" | "paused" | null]));
  return rows.map((row) => ({
    links: links.get(row.id) as Links,
    base: {
      id: row.id,
      number: row.number,
      key: `${prefix}-${row.number}`,
      title: row.title,
      description: row.description,
      status: row.status,
      category: row.category,
      priority: row.priority,
      agentId: row.agent_id,
      personId: row.person_id,
      squadId: row.squad_id,
      wakeup: wakeups.get(row.id) ?? null,
      textRevision: row.text_revision,
      reactions: reactions.get(row.id) ?? [],
      fromCommentId: row.from_comment,
      projectId: row.project_id,
      stage: row.stage,
      labelIds: labels.get(row.id) as string[],
      properties: properties.get(row.id) as PropertyValues,
      startOn: row.start_on,
      dueOn: row.due_on,
      position: row.position,
      createdBy: row.created_by,
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
      run: runs.get(row.id) ?? null,
    },
  }));
}

export async function loadTask(db: pg.PoolClient, taskId: string): Promise<Loaded> {
  const { rows } = await db.query("SELECT t.*, w.prefix FROM tasks t JOIN workspaces w ON w.id = t.workspace_id WHERE t.id = $1", [taskId]);
  return (await loadRows(db, rows[0].prefix, rows))[0] as Loaded;
}

/** The feed keeps the links apart, and shows each reader theirs when the row is sent. */
export async function emitTask(unit: Unit, workspaceId: string, kind: "task.created" | "task.changed", loaded: Loaded, from?: string | null): Promise<void> {
  const scope = { project: loaded.base.projectId, links: loaded.links, ...(from === undefined ? {} : { from }) };
  await unit.emit(workspaceId, kind, loaded.base, scope);
}

/** Tasks as `sight` reads them. */
export async function viewed(db: pg.PoolClient, sight: Sight, loaded: Loaded[]): Promise<Task[]> {
  const sees = taskSeer(sight, await visibleProjects(db, sight));
  return loaded.map(({ base, links }) => seenTask(sight, { ...base, ...shownLinks(links, sees) }));
}

export async function viewedTask(db: pg.PoolClient, sight: Sight, taskId: string): Promise<Task> {
  return (await viewed(db, sight, [await loadTask(db, taskId)]))[0] as Task;
}

/** The task, if `sight` sees it. */
export async function heldTask(db: pg.PoolClient, sight: Sight, taskId: string): Promise<pg.QueryResultRow> {
  const params: unknown[] = [taskId, sight.workspaceId];
  const row = (await db.query(`SELECT * FROM tasks t WHERE t.id = $1 AND t.workspace_id = $2 AND ${taskCondition(sight, params, "t.project_id")}`, params)).rows[0];
  if (row === undefined) throw notFound();
  return row;
}

const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";

export async function readTask(pool: pg.Pool, workspaceId: string, actor: Actor, taskId: string): Promise<Task & { runs: Run[] }> {
  return transaction(
    pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      await heldTask(db, sight, taskId);
      const task = await viewedTask(db, sight, taskId);
      const runs = (await db.query(RUNS_OF, [taskId])).rows.map((one) => seenRun(sight, runOf(one)));
      const stamped = await stampStop(db, sight, runs);
      return { ...task, run: stamped[0] ?? null, runs: stamped };
    },
    reading,
  );
}

export async function listTasks(pool: pg.Pool, workspaceId: string, userId: string): Promise<{ tasks: Task[]; seq: number }> {
  return transaction(
    pool,
    async (db) => {
      const sight = await requireSight(db, workspaceId, userId);
      const seq = Number((await db.query("SELECT feed_seq FROM workspaces WHERE id = $1", [workspaceId])).rows[0].feed_seq);
      const params: unknown[] = [workspaceId];
      const { rows } = await db.query(`SELECT * FROM tasks t WHERE t.workspace_id = $1 AND ${taskCondition(sight, params, "t.project_id")} ORDER BY t.number`, params);
      return { tasks: await viewed(db, sight, await loadRows(db, sight.prefix, rows)), seq };
    },
    // One snapshot, so the list is true at exactly that number.
    reading,
  );
}
