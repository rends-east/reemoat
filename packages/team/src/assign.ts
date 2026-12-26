import type pg from "pg";
import { actorSight, personActor } from "./actor.js";
import { transaction } from "./db.js";
import { blocked, chainAfter, chainLine, mayStart, overChain, type Outcome, type Placed } from "./dispatch.js";
import type { Unit } from "./feed.js";
import type { Tell } from "./members.js";
import { announceRun, queueRun, runOf } from "./runs.js";
import { need, taskCondition } from "./sight.js";
import { liveSquad } from "./squads.js";
import { notStarted, type Mover } from "./starts.js";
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

/** An agent already waiting on the task takes the change in. */
async function waiting(db: pg.PoolClient, taskId: string, agentId: string): Promise<string | null> {
  const sql = "SELECT id FROM runs WHERE task_id = $1 AND agent_id = $2 AND status IN ('queued', 'claimed', 'waiting_folder') AND NOT cancelling ORDER BY ord DESC LIMIT 1";
  return (await db.query(sql, [taskId, agentId])).rows[0]?.id ?? null;
}

async function start(unit: Unit, workspaceId: string, taskId: string, agent: Placed, mover: Mover, cause: string, tell: Tell): Promise<Outcome> {
  const chain = mover.byRun === null ? 1 : await chainAfter(unit.db, mover.byRun);
  if (await overChain(unit.db, workspaceId, chain)) {
    await chainLine(unit, workspaceId, taskId, null);
    return blocked(agent.id, "chain_limit");
  }
  const run = await queueRun(unit, workspaceId, taskId, agent, mover.userId, tell.notify, { chain, byRun: mover.byRun, cause });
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
): Promise<Outcome | null> {
  const after = stateOf(task);
  if (before !== null) {
    if (before.agentId !== null && reassigned(before, after)) await cancelAssigned(unit, workspaceId, task.id, before.agentId);
    if (before.status === "in_review" && after.status !== "in_review" && after.agentId !== null) await cancelAssigned(unit, workspaceId, task.id, after.agentId);
  }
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
    await notStarted(unit, workspaceId, task.id);
    return blocked(agentId, may.reason);
  }
  return start(unit, workspaceId, task.id, may.agent, mover, why, tell);
}

export interface Wanted {
  taskId: string | null;
  status: string | null;
  agentId: string | null | undefined;
  squadId?: string | null;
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
        if ("reason" in (await mayStart(db, workspaceId, after.agentId, userId, row?.project_id ?? null))) continue;
        starts.push({ index, agentId: after.agentId, reason });
      }
      return starts;
    },
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
  );
}
