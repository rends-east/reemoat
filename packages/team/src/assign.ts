import type pg from "pg";
import { actorSight, personActor } from "./actor.js";
import { transaction } from "./db.js";
import { blocked, chainAfter, chainLine, mayStart, overChain, type Outcome, type Placed } from "./dispatch.js";
import type { Unit } from "./feed.js";
import type { Tell } from "./members.js";
import { requireInProcess } from "./boards.js";
import { judge, type Handoff } from "./handoff.js";
import { Refusal } from "./refusal.js";
import { announceRun, queueRun, runOf } from "./runs.js";
import { need, taskCondition, visibleProjects } from "./sight.js";
import { liveSquad } from "./squads.js";
import { notStarted, ORDINARY, type Mover } from "./starts.js";
import { isFinal, requireStatus } from "./statuses.js";
import { isWaiting } from "./ties.js";

/** What a task's agent and status start and take back. */

export interface State {
  status: string;
  category: string;
  parked: boolean;
  agentId: string | null;
  squadId?: string | null;
}

/** A new squad is a new assignee even when its leader already was the agent. */
const reassigned = (before: State, after: State): boolean => before.agentId !== after.agentId || (after.squadId != null && before.squadId !== after.squadId);

/** A task there has nobody started on it. */
const idle = (state: State): boolean => state.parked || isFinal(state.category);

export const stateOf = (row: pg.QueryResultRow): State => ({ status: row.status, category: row.category, parked: row.parked, agentId: row.agent_id, squadId: row.squad_id });

/** Whether going from `before` (null for a new task) to `after` asks for a run, and why. */
export function decide(before: State | null, after: State): "assign" | "status" | null {
  if (after.agentId === null) return null;
  if (before === null || reassigned(before, after)) return idle(after) ? null : "assign";
  return before.parked && !idle(after) ? "status" : null;
}

/** An ordinary start still waiting takes the change in; a comment's or a wake-up's run never does. */
async function waiting(db: pg.PoolClient, taskId: string, agentId: string): Promise<string | null> {
  const sql = `SELECT id FROM runs WHERE task_id = $1 AND agent_id = $2 AND status = 'queued' AND NOT cancelling AND ${ORDINARY} ORDER BY ord DESC LIMIT 1`;
  return (await db.query(sql, [taskId, agentId])).rows[0]?.id ?? null;
}

async function start(unit: Unit, workspaceId: string, taskId: string, agent: Placed, mover: Mover, cause: string, tell: Tell, setBy: string | null = null): Promise<Outcome> {
  const chain = mover.byRun === null ? 1 : await chainAfter(unit.db, mover.byRun);
  if (await overChain(unit.db, workspaceId, chain)) {
    await chainLine(unit, workspaceId, taskId, null);
    return blocked(agent.id, "chain_limit");
  }
  const run = await queueRun(unit, workspaceId, taskId, agent, mover.userId, tell.notify, { chain, byRun: mover.byRun, cause, setBy });
  await announceRun(unit, workspaceId, run);
  return { type: "agent", id: agent.id, status: "queued", reason: null, runId: run.id };
}

async function cancelAssigned(unit: Unit, workspaceId: string, taskId: string, agentId: string): Promise<void> {
  const { rows } = await unit.db.query(
    "UPDATE runs SET status = 'cancelled', finished_at = $3 WHERE task_id = $1 AND agent_id = $2 AND status = 'queued' AND thread IS NULL RETURNING *",
    [taskId, agentId, Date.now()],
  );
  for (const row of rows) await announceRun(unit, workspaceId, runOf(row));
}

/** After a task row changed, or was made: `wanted` false suppresses this change's run and nothing else. */
export async function follow(
  unit: Unit,
  workspaceId: string,
  before: State | null,
  task: pg.QueryResultRow,
  mover: Mover,
  wanted: boolean,
  tell: Tell,
  /** The step just entered gave the task to this; the previous handler's runs stay. */
  handoff: Handoff | null = null,
): Promise<Outcome | null> {
  const after = stateOf(task);
  if (before !== null) {
    if (handoff === null && before.agentId !== null && reassigned(before, after)) await cancelAssigned(unit, workspaceId, task.id, before.agentId);
    const same = handoff === null || before.agentId === after.agentId;
    if (same && before.status === "in_review" && after.status !== "in_review" && after.agentId !== null) await cancelAssigned(unit, workspaceId, task.id, after.agentId);
  }
  if (handoff !== null) return wanted ? handOn(unit, workspaceId, before, task, mover, handoff, tell) : null;
  const why = decide(before, after);
  if (why === null || !wanted || after.agentId === null) return null;
  const agentId = after.agentId;
  if (await isWaiting(unit.db, task.id)) return { type: "agent", id: agentId, status: "deferred", reason: "waiting_on_tasks", runId: null };
  if (why === "status") {
    const own = await unit.db.query("SELECT 1 FROM runs WHERE id = $1 AND task_id = $2 AND agent_id = $3", [mover.byRun, task.id, agentId]);
    if (own.rowCount !== 0) return { type: "agent", id: agentId, status: "deferred", reason: "already_active", runId: mover.byRun };
    const held = await waiting(unit.db, task.id, agentId);
    if (held !== null) return { type: "agent", id: agentId, status: "coalesced", reason: null, runId: held };
  }
  const may = await mayStart(unit.db, workspaceId, agentId, mover.userId, task.project_id);
  if ("reason" in may) {
    await notStarted(unit, workspaceId, task, may.reason, mover);
    return blocked(agentId, may.reason);
  }
  return start(unit, workspaceId, task.id, may.agent, mover, why, tell);
}

/** The run a step's handler gets: a queued one of the same agent takes it in, but a squad's leader gets one every time. */
async function handOn(unit: Unit, workspaceId: string, before: State | null, task: pg.QueryResultRow, mover: Mover, handoff: Handoff, tell: Tell): Promise<Outcome | null> {
  const agentId = handoff.agentId;
  if (agentId === null || idle(stateOf(task))) return null;
  if (await isWaiting(unit.db, task.id)) return { type: "agent", id: agentId, status: "deferred", reason: "waiting_on_tasks", runId: null };
  const may = await mayStart(unit.db, workspaceId, agentId, mover.userId, task.project_id);
  if ("reason" in may) return blocked(agentId, may.reason);
  if (handoff.squadId === null && before?.agentId === agentId) {
    const { rows } = await unit.db.query(
      `UPDATE runs SET step = $3, set_by = $4, cause = 'step', first_cause = 'step', started_by = $5, stoppers = array_append(array_remove(stoppers, $5), $5) WHERE id = (SELECT id FROM runs WHERE task_id = $1 AND agent_id = $2 AND status = 'queued' AND ${ORDINARY} ORDER BY ord DESC LIMIT 1) RETURNING *`,
      [task.id, agentId, task.status, handoff.setBy, mover.userId],
    );
    if (rows[0] !== undefined) {
      await announceRun(unit, workspaceId, runOf(rows[0]));
      unit.work(may.agent.machineId);
      return { type: "agent", id: agentId, status: "coalesced", reason: null, runId: rows[0].id };
    }
  }
  return start(unit, workspaceId, task.id, may.agent, mover, "step", tell, handoff.setBy);
}

export interface Wanted {
  projectId?: string | null;
  taskId: string | null;
  status: string | null;
  agentId: string | null | undefined;
  squadId?: string | null;
}

/** The handoff a preview would meet; `refused` for a move that would be. */
async function entered(db: pg.PoolClient, workspaceId: string, projectId: string | null, status: string, userId: string): Promise<Handoff | "refused" | null> {
  try {
    if (projectId !== null) await requireInProcess(db, workspaceId, projectId, status);
    const found = await judge(db, workspaceId, projectId, status, userId);
    return found === null || "skipped" in found ? null : found;
  } catch (error) {
    if (error instanceof Refusal) return "refused";
    throw error;
  }
}

/** What a set of changes would start, without making them. */
export async function previewStarts(pool: pg.Pool, workspaceId: string, userId: string, wanted: Wanted[]): Promise<{ index: number; agentId: string; reason: string }[]> {
  return transaction(
    pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, personActor(userId));
      need(sight, "owner", "admin", "member");
      const starts: { index: number; agentId: string; reason: string }[] = [];
      for (const [index, one] of wanted.entries()) {
        let row: pg.QueryResultRow | undefined;
        if (one.taskId !== null) {
          const params: unknown[] = [one.taskId, workspaceId];
          row = (await db.query(`SELECT * FROM tasks t WHERE t.id = $1 AND t.workspace_id = $2 AND ${taskCondition(sight, params, "t.project_id")}`, params)).rows[0];
          if (row === undefined) continue;
        }
        const before: State | null = row === undefined ? null : stateOf(row);
        const projectId: string | null = one.projectId === undefined ? (row?.project_id ?? null) : one.projectId;
        if (projectId !== null && !(await visibleProjects(db, sight)).has(projectId)) continue;
        // A new task names its assignee by an id, a change by sending the field at all.
        const named = row === undefined ? one.agentId != null || one.squadId != null : one.agentId !== undefined || one.squadId !== undefined;
        if (one.status !== null && one.status !== before?.status && !named) {
          const found = await entered(db, workspaceId, projectId, one.status, userId);
          if (found === "refused") continue;
          if (found !== null) {
            if (found.agentId === null || (row !== undefined && (await isWaiting(db, row.id)))) continue;
            if (found.squadId === null && row !== undefined && row.agent_id === found.agentId) {
              const queued = await db.query(`SELECT 1 FROM runs WHERE task_id = $1 AND agent_id = $2 AND status = 'queued' AND ${ORDINARY}`, [row.id, found.agentId]);
              if (queued.rowCount !== 0) continue;
            }
            const to = await requireStatus(db, workspaceId, one.status);
            if (!idle({ status: one.status, category: to.category, parked: to.parking, agentId: found.agentId })) starts.push({ index, agentId: found.agentId, reason: "step" });
            continue;
          }
        }
        const squad = one.squadId == null ? undefined : await liveSquad(db, workspaceId, one.squadId);
        if (one.squadId != null && squad === undefined) continue;
        const agentId: string | null = squad !== undefined ? squad.leader_id : one.agentId === undefined ? (before?.agentId ?? null) : one.agentId;
        const squadId: string | null = squad !== undefined ? squad.id : one.agentId === undefined && one.squadId === undefined ? (before?.squadId ?? null) : null;
        const status: string = one.status ?? before?.status ?? "todo";
        let after: State;
        if (before !== null && status === before.status) after = { ...before, agentId, squadId };
        else {
          const to = await requireStatus(db, workspaceId, status);
          after = { status, category: to.category, parked: to.parking, agentId, squadId };
        }
        const reason = decide(before, after);
        if (reason === null || after.agentId === null) continue;
        if (row !== undefined && (await isWaiting(db, row.id))) continue;
        if (reason === "status" && row !== undefined && (await waiting(db, row.id, after.agentId)) !== null) continue;
        if ("reason" in (await mayStart(db, workspaceId, after.agentId, userId, projectId))) continue;
        starts.push({ index, agentId: after.agentId, reason });
      }
      return starts;
    },
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
  );
}
