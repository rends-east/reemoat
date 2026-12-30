import type pg from "pg";
import { topOf } from "./edits.js";
import { release } from "./dispatch.js";
import type { Unit } from "./feed.js";
import { taskSettled } from "./firings.js";
import { record } from "./history.js";
import type { Tell } from "./members.js";
import { tell as notify } from "./notify.js";
import { announceRun, runOf } from "./runs.js";
import { announceTask, commentRow, systemLine } from "./thread.js";

/** A run ended against its starter's will. */

export type DropReason =
  | "invocation_not_allowed"
  | "project_access_revoked"
  | "owner_left"
  | "agent_archived"
  | "machine_removed"
  | "task_closed"
  | "agent_runtime_required"
  | "project_access_blocked";

const MESSAGES: Record<DropReason, string> = {
  invocation_not_allowed: "whoever started this may no longer start the agent",
  project_access_revoked: "somebody behind this run no longer sees its project",
  owner_left: "the owner of the agent's machine left",
  agent_archived: "the agent was archived",
  machine_removed: "the agent's machine was removed",
  task_closed: "the task was closed",
  agent_runtime_required: "the agent's machine was removed",
  project_access_blocked: "the person or the machine's owner does not see the project",
};

export interface Dropping {
  /** The code and words kept on the run, where they differ from the reason. */
  code?: string | null;
  message?: string | null;
  /** Who is not to be told: whoever did this, or is leaving. */
  except?: string;
  /** The machine was never handed it. */
  unsent?: boolean;
}

/** `in_progress` with nothing live on it goes back to `todo`. */
export async function backToTodo(unit: Unit, workspaceId: string, taskId: string): Promise<void> {
  const live = await unit.db.query("SELECT 1 FROM runs WHERE task_id = $1 AND status IN ('queued', 'claimed', 'waiting_folder', 'running') AND NOT cancelling LIMIT 1", [taskId]);
  if (live.rowCount !== 0) return;
  const top = await topOf(unit.db, workspaceId, "todo", taskId);
  const moved = await unit.db.query("UPDATE tasks SET status = 'todo', position = $3, updated_at = $2 WHERE id = $1 AND status = 'in_progress' RETURNING id", [taskId, Date.now(), top]);
  if (moved.rowCount === 0) return;
  await record(unit, workspaceId, taskId, { type: "system", id: "system" }, "status", { from: "in_progress", to: "todo" });
  await announceTask(unit, workspaceId, taskId);
}

/** The line under the comment that called, and a waking notice to each of `users` who is still a member. */
export async function sayDropped(unit: Unit, run: pg.QueryResultRow, reason: DropReason, trigger: string | null, users: string[]): Promise<void> {
  if (run.task_id === null) return;
  const parent = trigger === null ? undefined : await commentRow(unit.db, trigger);
  await systemLine(unit, run.workspace_id, run.task_id, parent ?? null, "The agent was not started.", { code: "run_dropped", runId: run.id, detail: { reason } });
  const { rows } = await unit.db.query(
    "SELECT m.user_id FROM members m WHERE m.workspace_id = $1 AND m.user_id = ANY($2) AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.task_id = $3 AND s.user_id = m.user_id AND s.unsubscribed)",
    [run.workspace_id, users, run.task_id],
  );
  if (rows.length === 0) return;
  const task = (await unit.db.query("SELECT * FROM tasks WHERE id = $1", [run.task_id])).rows[0];
  await notify(unit, task, rows.map((row) => row.user_id as string), { kind: "task_failed", actor: { type: "agent", id: run.agent_id }, runId: run.id, wakes: true });
}

/**
 * Ends `run` for `reason`, says so where a failed one would be said, and answers its row. Inside a write that holds the workspace's lock.
 * A run a person had already stopped, or one already over, is only ended, quietly.
 */
export async function dropped(unit: Unit, run: pg.QueryResultRow, reason: DropReason, tell: Tell, how: Dropping = {}): Promise<pg.QueryResultRow> {
  const quiet = run.cancelling === true;
  const code = quiet ? null : how.code === undefined ? reason : how.code;
  const message = quiet ? null : how.message === undefined ? MESSAGES[reason] : how.message;
  const ended = await unit.db.query(
    "UPDATE runs SET status = 'cancelled', error_code = $2, error_message = $3, finished_at = $4, cancelling = false WHERE id = $1 AND status IN ('queued', 'claimed', 'waiting_folder', 'running') RETURNING *",
    [run.id, code, message, Date.now()],
  );
  const row = ended.rows[0];
  if (row === undefined) return run;
  await announceRun(unit, row.workspace_id, runOf(row));
  unit.after(() => {
    if (run.status !== "queued" && how.unsent !== true) tell.cancel(row.machine_id, row.id);
    tell.notify(row.machine_id);
  });
  if (!quiet && row.task_id !== null) {
    await sayDropped(unit, row, reason, row.trigger_id, row.started_by === how.except ? [] : [row.started_by]);
    await backToTodo(unit, row.workspace_id, row.task_id);
    if (row.fire_id !== null) await taskSettled(unit, row.task_id, "failed", code ?? reason);
  }
  await release(unit, row.workspace_id, row.id, tell);
  return row;
}
