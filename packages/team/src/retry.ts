import type pg from "pg";
import { topOf } from "./edits.js";
import { chainAfter, chainLine, mayStart, overChain, personActed, release, startOn } from "./dispatch.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { record } from "./history.js";
import type { Tell } from "./members.js";
import { isMember, taskSquad } from "./squads.js";
import { autoArchive } from "./notify.js";
import { notFound, Refusal } from "./refusal.js";
import { announceRun, needStop, queueRun, runOf, stampStop, type Run } from "./runs.js";
import { need, taskCondition, type Sight } from "./sight.js";
import { heldTask } from "./tasks.js";
import { announceTask, commentRow, systemLine } from "./thread.js";

/** What follows a failed run, and trying one again by hand. */

const SERVER_FAILED = new Set(["machine_lost", "delivery_timeout"]);
/** Tries in all, by what a run may fail with and be tried again. */
const TRIES: Record<string, number> = { machine_lost: 2, delivery_timeout: 2, provider_network: 3, skill_bundle_unavailable: 2 };
const LAST_DELAY_MS = 5_000;
const WAKES = 3;

async function live(db: pg.PoolClient, taskId: string): Promise<boolean> {
  return (await db.query("SELECT 1 FROM runs WHERE task_id = $1 AND status IN ('queued', 'claimed', 'waiting_folder', 'running') LIMIT 1", [taskId])).rowCount !== 0;
}

async function again(unit: Unit, run: pg.QueryResultRow, tell: Tell): Promise<boolean> {
  if (run.cause === "intro" || run.try >= (TRIES[run.error_code] ?? 1) || (run.fire_id !== null && run.task_id === null)) return false;
  const agent = (await unit.db.query("SELECT a.machine_id, a.archived, h.removed_at FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1", [run.agent_id])).rows[0];
  if (agent === undefined || agent.archived || agent.removed_at !== null) return false;
  const slot = run.doc_id === null ? "task_id" : "doc_id";
  const waiting = await unit.db.query(`SELECT 1 FROM runs WHERE ${slot} = $1 AND agent_id = $2 AND thread IS NOT DISTINCT FROM $3 AND status = 'queued' LIMIT 1`, [run.doc_id ?? run.task_id, run.agent_id, run.thread]);
  if (waiting.rowCount !== 0) return false;
  const delay = run.try === 2 ? LAST_DELAY_MS : 0;
  const next = await queueRun(unit, run.workspace_id, run.task_id, { id: run.agent_id, machineId: agent.machine_id }, run.started_by, tell.notify, {
    trigger: run.trigger_id,
    plan: run.plan,
    thread: run.thread,
    chain: run.chain,
    byRun: run.by_run,
    wake: run.wake,
    try: run.try + 1,
    retryOf: run.id,
    cause: "retry",
    resumeFrom: run.id,
    rules: run.rules,
    step: run.step,
    setBy: run.set_by,
    ...(run.lead_project === null ? {} : { leadProject: run.lead_project as string, fresh: true, resumeFrom: null }),
    ...(run.fire_id === null ? {} : { fireId: run.fire_id }),
    ...(run.wakeup_id === null ? {} : { wakeupId: run.wakeup_id }),
    ...(run.squad_id === null ? {} : { squadId: run.squad_id, squadRole: run.squad_role }),
    ...(run.chat_id === null ? {} : { chatId: run.chat_id, messageId: run.message_id }),
    ...(run.doc_id === null ? {} : { docId: run.doc_id }),
    notBefore: delay === 0 ? null : Date.now() + delay,
  });
  await announceRun(unit, run.workspace_id, next);
  if (delay > 0) unit.after(() => setTimeout(() => tell.notify(agent.machine_id), delay + 100).unref());
  return true;
}

/** The agent that answers for failed work is started on a line saying so; three times for one agent on a task. */
async function woken(unit: Unit, run: pg.QueryResultRow, tell: Tell, to: { taskId: string; agentId: string; squadId: string | null }, code: string, detail: unknown): Promise<void> {
  const counted = await unit.db.query(
    "INSERT INTO wakes (workspace_id, task_id, agent_id, n) VALUES ($1, $2, $3, 1) ON CONFLICT (task_id, agent_id) DO UPDATE SET n = wakes.n + 1 RETURNING n",
    [run.workspace_id, to.taskId, run.agent_id],
  );
  if (counted.rows[0].n > WAKES) {
    await systemLine(unit, run.workspace_id, to.taskId, null, "Delegated work keeps failing. A person has to look.", { code: "delegated_gave_up", runId: run.id });
    return;
  }
  const line = await systemLine(unit, run.workspace_id, to.taskId, null, "Work this agent delegated has failed.", { code, runId: run.id, ...(detail === null ? {} : { detail }) });
  const task = (await unit.db.query("SELECT project_id FROM tasks WHERE id = $1", [to.taskId])).rows[0];
  const may = await mayStart(unit.db, run.workspace_id, to.agentId, run.started_by, task.project_id);
  if ("reason" in may) return;
  const chain = await chainAfter(unit.db, run.id);
  if (await overChain(unit.db, run.workspace_id, chain)) return void (await chainLine(unit, run.workspace_id, to.taskId, line));
  await startOn(unit, run.workspace_id, { agent: may.agent, comment: line, initiator: run.started_by, chain, byRun: run.id, wake: true, ...(to.squadId === null ? {} : { squadId: to.squadId }) }, tell);
}

/** On a squad's task its leader hears of a member's failure; anywhere else whoever delegated the work. */
async function wake(unit: Unit, run: pg.QueryResultRow, tell: Tell): Promise<void> {
  if (run.wake) return;
  const squad = await taskSquad(unit.db, run.task_id);
  if (squad !== undefined) {
    if (run.agent_id === squad.leader_id) return;
    if (await isMember(unit.db, squad.id, run.agent_id)) {
      const to = { taskId: run.task_id as string, agentId: squad.leader_id as string, squadId: squad.id as string };
      const direct = squad.routing === "direct";
      return woken(unit, run, tell, to, direct ? "squad_handoff" : "delegated_failed", direct ? { reason: "run_failed" } : null);
    }
  }
  if (run.by_run === null) return;
  const from = (await unit.db.query("SELECT r.task_id, r.agent_id, r.squad_id, r.squad_role, a.archived FROM runs r JOIN agents a ON a.id = r.agent_id WHERE r.id = $1", [run.by_run])).rows[0];
  if (from === undefined || from.task_id === null || from.agent_id === run.agent_id || from.archived) return;
  await woken(unit, run, tell, { taskId: from.task_id, agentId: from.agent_id, squadId: from.squad_role === "leader" ? from.squad_id : null }, "delegated_failed", null);
}

/** A run that just failed, `run` being its row as it now is, and it was not being cancelled. */
export async function failed(unit: Unit, run: pg.QueryResultRow, tell: Tell): Promise<void> {
  if (await again(unit, run, tell)) return;
  // A chat says its failure itself; a document and an autopilot show it from their runs.
  if (run.task_id === null) return;
  const trigger = run.trigger_id === null ? undefined : await commentRow(unit.db, run.trigger_id);
  await systemLine(unit, run.workspace_id, run.task_id, trigger ?? null, "The agent's run failed.", {
    code: "run_failed",
    runId: run.id,
    detail: { code: run.error_code, message: run.error_message },
  });
  await wake(unit, run, tell);
  if (!SERVER_FAILED.has(run.error_code) || (await live(unit.db, run.task_id))) return;
  const top = await topOf(unit.db, run.workspace_id, "todo", run.task_id);
  const moved = await unit.db.query("UPDATE tasks SET status = 'todo', position = $3, updated_at = $2 WHERE id = $1 AND status = 'in_progress' RETURNING id", [run.task_id, Date.now(), top]);
  if (moved.rowCount === 0) return;
  await record(unit, run.workspace_id, run.task_id, { type: "system", id: "system" }, "status", { from: "in_progress", to: "todo" });
  await announceTask(unit, run.workspace_id, run.task_id);
}

/** A person's retry: the source's agent and plan, in its slot. */
async function retry(unit: Unit, sight: Sight, task: pg.QueryResultRow, source: pg.QueryResultRow | null, agentId: string, fresh: boolean, tell: Tell): Promise<Run> {
  const workspaceId = sight.workspaceId;
  const may = await mayStart(unit.db, workspaceId, agentId, sight.userId, task.project_id);
  if ("reason" in may) {
    const archived = (await unit.db.query("SELECT 1 FROM agents WHERE id = $1 AND archived", [agentId])).rowCount !== 0;
    if (archived) throw new Refusal(409, "agent_archived", "that agent is archived");
    throw new Refusal(403, may.reason, "that agent cannot be started here");
  }
  await personActed(unit.db, task.id);
  const thread: string | null = source?.thread ?? null;
  const slot = await unit.db.query(
    "SELECT * FROM runs WHERE task_id = $1 AND agent_id = $2 AND thread IS NOT DISTINCT FROM $3 AND status IN ('queued', 'claimed') AND NOT cancelling ORDER BY ord",
    [task.id, agentId, thread],
  );
  await needStop(unit.db, sight, slot.rows);
  const wanted = [...((source?.plan ?? []) as string[])];
  for (const run of slot.rows) {
    const queued = run.status === "queued";
    if (queued) wanted.push(...(run.plan as string[]));
    const { rows } = await unit.db.query(
      queued ? "UPDATE runs SET status = 'cancelled', finished_at = $2 WHERE id = $1 RETURNING *" : "UPDATE runs SET cancelling = true WHERE id = $1 AND $2::bigint > 0 RETURNING *",
      [run.id, Date.now()],
    );
    await announceRun(unit, workspaceId, runOf(rows[0]));
    if (!queued) unit.after(() => tell.cancel(run.machine_id, run.id));
  }
  const found = await unit.db.query("SELECT id FROM comments WHERE id = ANY($1) AND NOT deleted ORDER BY ord", [wanted]);
  const plan = found.rows.map((row) => row.id as string);
  const trigger = plan.includes(source?.trigger_id) ? (source?.trigger_id as string) : (plan.at(-1) ?? null);
  const run = await queueRun(unit, workspaceId, task.id, may.agent, sight.userId, tell.notify, {
    trigger,
    plan,
    thread,
    resumeFrom: fresh ? null : (source?.id ?? null),
    fresh,
    cause: "retry",
    ...(source === null || source.squad_id === null ? {} : { squadId: source.squad_id as string }),
  });
  await announceRun(unit, workspaceId, run);
  await record(unit, workspaceId, task.id, { type: "person", id: sight.userId }, "retried", { runId: run.id });
  for (const one of slot.rows) await release(unit, workspaceId, one.id, tell);
  await autoArchive(unit, task, sight.userId, ["auto_archive_on_agent_trigger"]);
  return (await stampStop(unit.db, sight, [run]))[0]!;
}

export async function retryRun(feed: Feed, workspaceId: string, userId: string, runId: string, fresh: boolean, tell: Tell): Promise<Run> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin", "member");
    const params: unknown[] = [runId, workspaceId];
    const source = (
      await unit.db.query(`SELECT r.* FROM runs r JOIN tasks t ON t.id = r.task_id WHERE r.id = $1 AND r.workspace_id = $2 AND ${taskCondition(sight, params, "t.project_id")}`, params)
    ).rows[0];
    if (source === undefined) throw notFound();
    return retry(unit, sight, await heldTask(unit.db, sight, source.task_id), source, source.agent_id, fresh, tell);
  });
}

export async function retryTask(feed: Feed, workspaceId: string, userId: string, taskId: string, fresh: boolean, tell: Tell): Promise<Run> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin", "member");
    const task = await heldTask(unit.db, sight, taskId);
    if (task.agent_id === null) throw new Refusal(400, "no_agent", "this task has no agent");
    const source = (await unit.db.query("SELECT * FROM runs WHERE task_id = $1 AND agent_id = $2 ORDER BY ord DESC LIMIT 1", [taskId, task.agent_id])).rows[0];
    return retry(unit, sight, task, source ?? null, task.agent_id, fresh, tell);
  });
}
