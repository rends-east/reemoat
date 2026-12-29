import type pg from "pg";
import { blocked, chainAfter, chainLine, mayStart, overChain, type Outcome, type Placed } from "./dispatch.js";
import type { Unit } from "./feed.js";
import type { Tell } from "./members.js";
import { tell as notify, type Actor } from "./notify.js";
import { badRequest, clean } from "./refusal.js";
import { announceRun, queueRun } from "./runs.js";
import { systemLine } from "./thread.js";
import { isFinal } from "./statuses.js";
import { isWaiting } from "./ties.js";

/** Runs the server starts of itself: when nothing is waited for any more, and when subtasks are closed. */

const HOUR_MS = 60 * 60_000;
const PER_HOUR = 12;
const INSTRUCTION_BYTES = 4_000;

/** What is added to the message of a start by closed subtasks; empty is none. */
export function childDoneInstructionOf(value: unknown): string {
  if (typeof value !== "string") throw badRequest("instruction must be a string");
  const read = clean(value).trim();
  if (Buffer.byteLength(read) > INSTRUCTION_BYTES) throw badRequest(`instruction is at most ${INSTRUCTION_BYTES} bytes`);
  return read;
}

/** A person cannot be started, so whoever the parent is assigned to is told. */
async function tellPerson(unit: Unit, task: pg.QueryResultRow, mover: Mover): Promise<void> {
  const run = mover.byRun === null ? undefined : (await unit.db.query("SELECT agent_id FROM runs WHERE id = $1", [mover.byRun])).rows[0];
  const actor: Actor = run === undefined ? { type: "person", id: mover.userId } : { type: "agent", id: run.agent_id };
  await notify(unit, task, [task.person_id], { kind: "subtasks_done", actor });
}

/** Who makes the change: the person it is made for, and the agent's run if an agent does. */
export interface Mover {
  userId: string;
  byRun: string | null;
}

export const notStarted = (unit: Unit, workspaceId: string, taskId: string): Promise<unknown> =>
  systemLine(unit, workspaceId, taskId, null, "Nobody was started: the agent cannot be called here.", { code: "not_started" });

/** Whoever made the change and whoever made the task, in whose name it runs, must both be able to call the agent. */
async function allowed(unit: Unit, workspaceId: string, task: pg.QueryResultRow, mover: Mover): Promise<{ agent: Placed; chain: number } | Outcome> {
  let agent: Placed | null = null;
  for (const person of [mover.userId, task.created_by as string]) {
    const may = await mayStart(unit.db, workspaceId, task.agent_id, person, task.project_id);
    if ("reason" in may) {
      await notStarted(unit, workspaceId, task.id);
      return blocked(task.agent_id, may.reason);
    }
    agent = may.agent;
  }
  const chain = mover.byRun === null ? 1 : await chainAfter(unit.db, mover.byRun);
  if (await overChain(unit.db, workspaceId, chain)) {
    await chainLine(unit, workspaceId, task.id, null);
    return blocked(task.agent_id, "chain_limit");
  }
  return { agent: agent as Placed, chain };
}

async function begin(unit: Unit, workspaceId: string, task: pg.QueryResultRow, cause: string, may: { agent: Placed; chain: number }, mover: Mover, tell: Tell): Promise<void> {
  const run = await queueRun(unit, workspaceId, task.id, may.agent, task.created_by, tell.notify, { cause, chain: may.chain, byRun: mover.byRun });
  await announceRun(unit, workspaceId, run);
}

/** A task that may have an agent started on it of itself. */
const startable = (task: pg.QueryResultRow | undefined): task is pg.QueryResultRow =>
  task !== undefined && task.agent_id !== null && !task.parked && !isFinal(task.category);

const taskRow = async (db: pg.PoolClient, taskId: string): Promise<pg.QueryResultRow | undefined> => (await db.query("SELECT * FROM tasks WHERE id = $1", [taskId])).rows[0];

/** `waiting` has just turned false. */
export async function blockersDone(unit: Unit, workspaceId: string, taskId: string, mover: Mover, tell: Tell): Promise<void> {
  const task = await taskRow(unit.db, taskId);
  if (!startable(task)) return;
  const live = await unit.db.query("SELECT 1 FROM runs WHERE task_id = $1 AND agent_id = $2 AND status IN ('queued', 'claimed', 'waiting_folder', 'running') LIMIT 1", [taskId, task.agent_id]);
  if (live.rowCount !== 0) return;
  const may = await allowed(unit, workspaceId, task, mover);
  if ("agent" in may) await begin(unit, workspaceId, task, "blockers_done", may, mover, tell);
}

/** Whether a parent's subtasks of `stage` are all closed with later stages to come, and whether all of them are. */
export async function childrenState(db: pg.PoolClient, parentId: string, stage: number | null): Promise<{ stage: boolean; all: boolean }> {
  const { rows } = await db.query("SELECT stage, category FROM tasks WHERE parent_id = $1", [parentId]);
  const shut = (some: pg.QueryResultRow[]): boolean => some.every((row) => isFinal(row.category));
  return {
    stage: stage !== null && rows.some((row) => row.stage !== null && row.stage > stage) && shut(rows.filter((row) => row.stage === stage)),
    all: rows.length > 0 && shut(rows),
  };
}

/** A stage of the parent's subtasks, or all of them, have just come to be closed. */
export async function childDone(unit: Unit, workspaceId: string, parentId: string, mover: Mover, tell: Tell): Promise<void> {
  const task = await taskRow(unit.db, parentId);
  if (task === undefined || !(task.child_done ?? (await unit.db.query("SELECT child_done FROM workspaces WHERE id = $1", [workspaceId])).rows[0].child_done)) return;
  if (task.parked || isFinal(task.category) || (await isWaiting(unit.db, parentId))) return;
  if (task.person_id !== null) return tellPerson(unit, task, mover);
  if (!startable(task)) return;
  const own = await unit.db.query("SELECT 1 FROM runs WHERE task_id = $1 AND agent_id = $2 AND (id = $3 OR status = 'queued') LIMIT 1", [parentId, task.agent_id, mover.byRun]);
  if (own.rowCount !== 0) return;
  const now = Date.now();
  await unit.db.query("DELETE FROM child_starts WHERE task_id = $1 AND at <= $2", [parentId, now - HOUR_MS]);
  const count = (await unit.db.query("SELECT count(*)::int AS n FROM child_starts WHERE task_id = $1", [parentId])).rows[0].n;
  if (count >= PER_HOUR) {
    if (task.paused_at !== null && Number(task.paused_at) > now - HOUR_MS) return;
    await unit.db.query("UPDATE tasks SET paused_at = $2 WHERE id = $1", [parentId, now]);
    await systemLine(unit, workspaceId, parentId, null, "Subtasks have started this agent too often. It is left alone for an hour.", { code: "child_done_paused" });
    return;
  }
  const may = await allowed(unit, workspaceId, task, mover);
  if (!("agent" in may)) return;
  await unit.db.query("INSERT INTO child_starts (workspace_id, task_id, at) VALUES ($1, $2, $3)", [workspaceId, parentId, now]);
  await begin(unit, workspaceId, task, "child_done", may, mover, tell);
}
