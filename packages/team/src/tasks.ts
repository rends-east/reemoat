import type pg from "pg";
import { transaction } from "./db.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { notFound, newId, Refusal } from "./refusal.js";
import { announceRun, queueRun, runOf, type Run } from "./runs.js";
import { need, requireSight, seenRun, seenTask, seesProject, sightOf, taskCondition, type Sight } from "./sight.js";

export const TASK_STATUSES = ["backlog", "todo", "in_progress", "in_review", "done", "blocked", "cancelled"];

export interface Task {
  id: string;
  number: number;
  key: string;
  title: string;
  description: string;
  status: string;
  agentId: string | null;
  projectId: string | null;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  run: Run | null;
}

export interface TaskChange {
  title?: string;
  description?: string;
  status?: string;
  agentId?: string | null;
  projectId?: string | null;
}

export interface NewTask {
  title: string;
  description: string;
  status: string;
  agentId: string | null;
  projectId: string | null;
}

type Notify = (machineId: string) => void;

function taskOf(sight: Sight, row: pg.QueryResultRow, run: Run | null): Task {
  return {
    id: row.id,
    number: row.number,
    key: `${sight.prefix}-${row.number}`,
    title: row.title,
    description: row.description,
    status: row.status,
    agentId: row.agent_id,
    projectId: row.project_id,
    createdBy: row.created_by,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    run,
  };
}

/** A project the writer sees, or a task in none. */
async function requireProject(unit: Unit, sight: Sight, projectId: string | null): Promise<void> {
  if (projectId === null) return;
  const row = (await unit.db.query("SELECT id, access FROM projects WHERE id = $1 AND workspace_id = $2", [projectId, sight.workspaceId])).rows[0];
  if (row === undefined || !seesProject(sight, { id: row.id, access: row.access })) throw notFound();
}

/** An agent takes work while it is not archived, and only in a project its machine's owner sees. */
async function agentOn(unit: Unit, sight: Sight, agentId: string, projectId: string | null): Promise<{ id: string; machineId: string }> {
  const row = (
    await unit.db.query("SELECT a.machine_id, a.archived, h.owner_id FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1 AND a.workspace_id = $2", [
      agentId,
      sight.workspaceId,
    ])
  ).rows[0];
  if (row === undefined) throw notFound();
  if (row.archived) throw new Refusal(409, "agent_archived", "that agent is archived");
  if (projectId !== null) {
    const owner = await sightOf(unit.db, sight.workspaceId, row.owner_id);
    const project = (await unit.db.query("SELECT id, access FROM projects WHERE id = $1", [projectId])).rows[0];
    if (owner === null || !seesProject(owner, { id: project.id, access: project.access })) {
      throw new Refusal(403, "agent_cannot_see_project", "that agent's owner does not see this project");
    }
  }
  return { id: agentId, machineId: row.machine_id };
}

export async function createTask(feed: Feed, workspaceId: string, userId: string, wanted: NewTask, notify: Notify): Promise<Task> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin", "member");
    await requireProject(unit, sight, wanted.projectId);
    const agent = wanted.agentId === null ? null : await agentOn(unit, sight, wanted.agentId, wanted.projectId);
    const number = (await unit.db.query("UPDATE workspaces SET task_seq = task_seq + 1 WHERE id = $1 RETURNING task_seq", [workspaceId])).rows[0].task_seq;
    const now = Date.now();
    const { rows } = await unit.db.query(
      "INSERT INTO tasks (id, workspace_id, number, title, description, status, agent_id, project_id, created_by, created_at, updated_at) " +
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10) RETURNING *",
      [newId("t"), workspaceId, number, wanted.title, wanted.description, wanted.status, wanted.agentId, wanted.projectId, userId, now],
    );
    const run = agent === null ? null : await queueRun(unit, workspaceId, rows[0].id, agent, userId, notify);
    const task = taskOf(sight, rows[0], run);
    await unit.emit(workspaceId, "task.created", task, { project: wanted.projectId });
    if (run !== null) await announceRun(unit, workspaceId, run);
    return task;
  });
}

const RUNS_OF = "SELECT * FROM runs WHERE task_id = $1 ORDER BY ord DESC";

/** The task, if `sight` sees it. */
async function held(db: pg.PoolClient, sight: Sight, taskId: string): Promise<pg.QueryResultRow> {
  const params: unknown[] = [taskId, sight.workspaceId];
  const row = (await db.query(`SELECT * FROM tasks t WHERE t.id = $1 AND t.workspace_id = $2 AND ${taskCondition(sight, params, "t.project_id")}`, params)).rows[0];
  if (row === undefined) throw notFound();
  return row;
}

export async function changeTask(feed: Feed, workspaceId: string, userId: string, taskId: string, change: TaskChange, notify: Notify): Promise<Task> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin", "member");
    const before = await held(unit.db, sight, taskId);
    const title = change.title ?? before.title;
    const description = change.description ?? before.description;
    const status = change.status ?? before.status;
    const agentId = change.agentId === undefined ? before.agent_id : change.agentId;
    const projectId = change.projectId === undefined ? before.project_id : change.projectId;
    const moved = projectId !== before.project_id;
    if (moved) await requireProject(unit, sight, projectId);
    const assigned = agentId !== before.agent_id && agentId !== null;
    const agent = assigned ? await agentOn(unit, sight, agentId, projectId) : null;
    const newest = async (): Promise<Run | null> => {
      const row = (await unit.db.query(`${RUNS_OF} LIMIT 1`, [taskId])).rows[0];
      return row === undefined ? null : runOf(row);
    };
    if (title === before.title && description === before.description && status === before.status && agentId === before.agent_id && !moved) {
      return taskOf(sight, before, await newest());
    }
    const { rows } = await unit.db.query("UPDATE tasks SET title = $2, description = $3, status = $4, agent_id = $5, project_id = $6, updated_at = $7 WHERE id = $1 RETURNING *", [
      taskId,
      title,
      description,
      status,
      agentId,
      projectId,
      Date.now(),
    ]);
    const queued = agent === null ? null : await queueRun(unit, workspaceId, taskId, agent, userId, notify);
    const task = taskOf(sight, rows[0], queued ?? (await newest()));
    await unit.emit(workspaceId, "task.changed", task, { project: projectId, ...(moved ? { from: before.project_id } : {}) });
    if (queued !== null) await announceRun(unit, workspaceId, queued);
    return task;
  });
}

const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";

export async function readTask(pool: pg.Pool, workspaceId: string, userId: string, taskId: string): Promise<Task & { runs: Run[] }> {
  return transaction(
    pool,
    async (db) => {
      const sight = await requireSight(db, workspaceId, userId);
      const row = await held(db, sight, taskId);
      const runs = (await db.query(RUNS_OF, [taskId])).rows.map((one) => seenRun(sight, runOf(one)));
      return { ...taskOf(sight, row, runs[0] ?? null), runs };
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
      const newest = await db.query("SELECT DISTINCT ON (task_id) * FROM runs WHERE workspace_id = $1 ORDER BY task_id, ord DESC", [workspaceId]);
      const runs = new Map(newest.rows.map((row) => [row.task_id as string, runOf(row)]));
      const params: unknown[] = [workspaceId];
      const { rows } = await db.query(`SELECT * FROM tasks t WHERE t.workspace_id = $1 AND ${taskCondition(sight, params, "t.project_id")} ORDER BY t.number`, params);
      return { tasks: rows.map((row) => seenTask(sight, taskOf(sight, row, runs.get(row.id) ?? null))), seq };
    },
    // One snapshot, so the list is true at exactly that number.
    reading,
  );
}
