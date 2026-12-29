import { mayStart, release } from "./dispatch.js";
import { enter, type Feed } from "./feed.js";
import { record } from "./history.js";
import type { Tell } from "./members.js";
import { notFound, Refusal } from "./refusal.js";
import { announceRun, heldRun, needStop, queueRun, runOf, stampStop, type Run } from "./runs.js";
import { need, seenRun } from "./sight.js";
import { announceTask } from "./thread.js";

/** A task's run that no machine has taken yet, handed to another agent. */
export async function reassignRun(feed: Feed, workspaceId: string, userId: string, runId: string, agentId: string, tell: Tell): Promise<Run> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin", "member");
    const row = await heldRun(unit.db, sight, runId);
    if (row.task_id === null) throw new Refusal(400, "bad_request", "only a task's run is handed over");
    if (row.status !== "queued") throw new Refusal(409, "run_not_queued", "that run is no longer waiting");
    await needStop(unit.db, sight, [row]);
    if (row.agent_id === agentId) throw new Refusal(400, "bad_request", "that run is this agent's already");
    const agent = (await unit.db.query("SELECT name, archived FROM agents WHERE id = $1 AND workspace_id = $2 AND NOT builder", [agentId, workspaceId])).rows[0];
    if (agent === undefined) throw notFound();
    if (agent.archived) throw new Refusal(409, "agent_archived", "that agent is archived");
    const task = (await unit.db.query("SELECT * FROM tasks WHERE id = $1", [row.task_id])).rows[0];
    const may = await mayStart(unit.db, workspaceId, agentId, userId, task.project_id);
    if ("reason" in may) throw new Refusal(403, may.reason, "that agent cannot be started");
    const taken = await unit.db.query("SELECT 1 FROM runs WHERE task_id = $1 AND agent_id = $2 AND status = 'queued' AND thread IS NOT DISTINCT FROM $3", [row.task_id, agentId, row.thread]);
    if (taken.rowCount !== 0) throw new Refusal(409, "target_already_pending", "that agent already has a run waiting here");
    const made = await queueRun(unit, workspaceId, row.task_id, may.agent, userId, tell.notify, {
      trigger: row.trigger_id,
      plan: row.plan,
      thread: row.thread,
      chain: row.chain,
      byRun: row.by_run,
      wake: row.wake,
      cause: row.cause,
      step: row.step,
      rules: row.rules,
      ...(row.wakeup_id === null ? {} : { wakeupId: row.wakeup_id }),
      ...(row.fire_id === null ? {} : { fireId: row.fire_id }),
    });
    const ended = await unit.db.query("UPDATE runs SET status = 'cancelled', error_code = 'reassigned', error_message = $2, moved_to = $3, finished_at = $4 WHERE id = $1 RETURNING *", [
      runId,
      `handed to ${agent.name}`,
      made.id,
      Date.now(),
    ]);
    if (row.cause === "assign" && task.agent_id === row.agent_id && task.squad_id === null) {
      await unit.db.query("UPDATE tasks SET agent_id = $2, updated_at = $3 WHERE id = $1", [task.id, agentId, Date.now()]);
      await record(unit, workspaceId, task.id, { type: "person", id: userId }, "agent", { from: row.agent_id, to: agentId });
    }
    await record(unit, workspaceId, row.task_id, { type: "person", id: userId }, "run_reassigned", { runId, to: agentId, newRunId: made.id });
    await announceRun(unit, workspaceId, runOf(ended.rows[0]));
    await announceRun(unit, workspaceId, made);
    await release(unit, workspaceId, runId, tell);
    await announceTask(unit, workspaceId, row.task_id);
    return (await stampStop(unit.db, sight, [seenRun(sight, made)]))[0]!;
  });
}
