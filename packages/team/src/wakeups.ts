import type pg from "pg";
import { actorSight, authorOf, enterActor, type Actor } from "./actor.js";
import { parse, isZone, CronError } from "./cron.js";
import { transaction } from "./db.js";
import { chainAfter, chainLine, mayStart, overChain, release, type Placed } from "./dispatch.js";
import { lockWorkspaces, type Feed, type Unit } from "./feed.js";
import { record } from "./history.js";
import type { Tell } from "./members.js";
import { tell as notify } from "./notify.js";
import { badRequest, clean, newId, notFound, Refusal } from "./refusal.js";
import { announceRun, queueRun, runOf, stampStop, type Run } from "./runs.js";
import { guest, need, sightOf, taskCondition, type Sight } from "./sight.js";
import { childDoneInstructionOf } from "./starts.js";
import { heldTask } from "./tasks.js";
import { isFinal, liveStatuses } from "./statuses.js";
import { EVENTS, keep } from "./wakeevents.js";
import { PR_CONDITIONS, prHolds, prStarted, prState, type PrCondition } from "./gitwake.js";

/** Wake-ups: rules that start an agent on a task again, at a time or when something happens. */

const HOUR_MS = 60 * 60_000;
const PER_HOUR = 12;
const RESTORE_MS = 10 * 60_000;
const YEAR_S = 366 * 24 * 60 * 60;
const INSTRUCTION_BYTES = 12_000;
const PROMPT_BYTES = 40_000;
const NOTE_MAX = 500;
const PER_TASK = 32;
const PER_WORKSPACE = 1_000;
const PAGE_MAX = 100;
const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";
const TIMED = new Set(["at", "every", "cron"]);
/** Rows a disabled or spent rule still delivers. */
const SPECIAL = new Set(["manual", "deadline"]);

const time = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

export function wakeupOf(row: pg.QueryResultRow, sight: Sight): Record<string, unknown> {
  return {
    id: row.id,
    taskId: row.task_id,
    agentId: row.agent_id,
    instruction: row.instruction,
    kind: row.kind,
    at: time(row.at),
    seconds: time(row.seconds),
    cron: row.cron,
    timezone: row.timezone,
    events: row.events,
    filter: row.filter,
    condition: row.condition,
    repeat: row.repeat,
    deadline: time(row.deadline),
    deadlineSeconds: time(row.deadline_seconds),
    onDeadline: row.on_deadline,
    maxFires: row.max_fires,
    fires: row.fires,
    threadId: row.thread_id,
    createdBy: row.created_by,
    byRun: row.by_run,
    enabled: row.enabled,
    pausedReason: row.paused_reason,
    disabledAt: time(row.disabled_at),
    disabledBy: row.disabled_by,
    disabledReason: row.disabled_reason,
    expiredAt: time(row.expired_at),
    nextAt: row.enabled ? time(row.next_at) : null,
    problem: row.problem,
    revision: row.revision,
    may: { change: !guest(sight) && (sight.userId === row.created_by || sight.role === "owner" || sight.role === "admin") },
  };
}

const ruleRow = async (db: pg.PoolClient, id: string): Promise<pg.QueryResultRow | undefined> => (await db.query("SELECT * FROM wakeups WHERE id = $1 FOR UPDATE", [id])).rows[0];
const taskRow = async (db: pg.PoolClient, id: string): Promise<pg.QueryResultRow> => (await db.query("SELECT * FROM tasks WHERE id = $1", [id])).rows[0] as pg.QueryResultRow;

async function changed(unit: Unit, rule: pg.QueryResultRow): Promise<void> {
  const project = (await unit.db.query("SELECT project_id FROM tasks WHERE id = $1", [rule.task_id])).rows[0]?.project_id ?? null;
  await unit.emit(rule.workspace_id, "wakeups.changed", { taskId: rule.task_id }, { project });
}

/** A history entry carries the rule as it was, so it reads after the rule is gone. */
async function noted(unit: Unit, rule: pg.QueryResultRow, what: string, actor: { type: "person" | "agent" | "system"; id: string }, more: Record<string, unknown> = {}): Promise<void> {
  const copy = {
    id: rule.id,
    agentId: rule.agent_id,
    kind: rule.kind,
    instruction: rule.instruction,
    cron: rule.cron,
    timezone: rule.timezone,
    seconds: time(rule.seconds),
    at: time(rule.at),
    events: rule.events,
    condition: rule.condition,
    createdBy: rule.created_by,
  };
  await record(unit, rule.workspace_id, rule.task_id, actor, `wakeup_${what}`, { rule: copy, ...more });
}

const system = { type: "system" as const, id: "system" };

/** What a run carried for this rule waits for another. */
async function giveBack(unit: Unit, wakeupId: string, runId: string): Promise<void> {
  const { rows } = await unit.db.query("DELETE FROM wakeup_events WHERE wakeup_id = $1 AND run_id = $2 RETURNING *", [wakeupId, runId]);
  for (const row of rows) await keep(unit, wakeupId, { kind: row.kind, actor: { type: row.actor_type, id: row.actor_id }, ref: row.ref, chain: row.chain, rules: row.rules });
}

async function cancelWaiting(unit: Unit, rule: pg.QueryResultRow, tell: Tell): Promise<void> {
  const joins = await unit.db.query("SELECT w.run_id FROM wakeup_runs w JOIN runs r ON r.id = w.run_id WHERE w.wakeup_id = $1 AND w.joined AND r.status IN ('queued', 'claimed')", [rule.id]);
  for (const join of joins.rows) {
    await giveBack(unit, rule.id, join.run_id);
    await unit.db.query("DELETE FROM wakeup_runs WHERE wakeup_id = $1 AND run_id = $2", [rule.id, join.run_id]);
  }
  const queued = await unit.db.query("SELECT id FROM runs WHERE wakeup_id = $1 AND status = 'queued'", [rule.id]);
  for (const one of queued.rows) {
    await giveBack(unit, rule.id, one.id);
    const { rows } = await unit.db.query("UPDATE runs SET status = 'cancelled', finished_at = $2 WHERE id = $1 RETURNING *", [one.id, Date.now()]);
    await announceRun(unit, rule.workspace_id, runOf(rows[0]));
    await release(unit, rule.workspace_id, one.id, tell);
  }
}

/** Runs are claimed only once their rule is asked again, so a disable needs no machine told. */
const silent: Tell = { cancel: () => {}, notify: () => {} };

async function disable(unit: Unit, rule: pg.QueryResultRow, reason: string, by: string | null, tell: Tell = silent): Promise<void> {
  if (rule.disabled_at !== null) return;
  const { rows } = await unit.db.query(
    "UPDATE wakeups SET enabled = false, disabled_at = $2, disabled_by = $3, disabled_reason = $4, revision = revision + 1 WHERE id = $1 RETURNING *",
    [rule.id, unit.now(), by, reason],
  );
  await cancelWaiting(unit, rows[0], tell);
  await noted(unit, rows[0], "disabled", by === null ? system : { type: "person", id: by }, { reason });
  if (reason === "no_access") {
    const task = await taskRow(unit.db, rows[0].task_id);
    await notify(unit, task, [rows[0].created_by], { kind: "task_failed", actor: system, wakes: true, always: true, details: { from: "wakeup", to: reason } });
  }
  await changed(unit, rows[0]);
}

async function pause(unit: Unit, rule: pg.QueryResultRow, reason: "max_fires" | "rate" | "loop" | "chain_limit", tell: Tell): Promise<void> {
  const { rows } = await unit.db.query("UPDATE wakeups SET enabled = false, paused_reason = $2 WHERE id = $1 RETURNING *", [rule.id, reason]);
  await cancelWaiting(unit, rows[0], tell);
  await unit.db.query("DELETE FROM wakeup_events WHERE wakeup_id = $1 AND run_id IS NULL", [rule.id]);
  await noted(unit, rows[0], "paused", system, { reason });
  await changed(unit, rows[0]);
}

/** A closed task's rules are disabled, and what they had queued is cancelled. */
export async function closeTask(unit: Unit, workspaceId: string, taskId: string): Promise<void> {
  const task = await unit.db.query("SELECT category FROM tasks WHERE id = $1 AND workspace_id = $2", [taskId, workspaceId]);
  if (task.rows[0] === undefined || !isFinal(task.rows[0].category)) return;
  const { rows } = await unit.db.query("SELECT * FROM wakeups WHERE task_id = $1 AND disabled_at IS NULL ORDER BY ord FOR UPDATE", [taskId]);
  for (const rule of rows) await disable(unit, rule, "task_closed", null);
}

/** What goes with somebody who leaves: the rules they made. */
export async function dropCreator(unit: Unit, workspaceId: string, userId: string): Promise<void> {
  const { rows } = await unit.db.query("SELECT * FROM wakeups WHERE workspace_id = $1 AND created_by = $2 AND enabled ORDER BY ord FOR UPDATE", [workspaceId, userId]);
  for (const rule of rows) await disable(unit, rule, "no_access", null);
}

/** The agent, if the rule's creator may still have it started on the task. */
async function allowed(unit: Unit, rule: pg.QueryResultRow, projectId: string | null): Promise<Placed | null> {
  const may = await mayStart(unit.db, rule.workspace_id, rule.agent_id, rule.created_by, projectId);
  return "agent" in may ? may.agent : null;
}

/** Counts a firing: a rule that does not repeat is spent, and one at its limit stops. */
async function count(unit: Unit, ruleId: string): Promise<void> {
  const { rows } = await unit.db.query("UPDATE wakeups SET fires = fires + 1 WHERE id = $1 RETURNING *", [ruleId]);
  const rule = rows[0];
  if (rule === undefined || !rule.enabled) return;
  if (!rule.repeat) await unit.db.query("UPDATE wakeups SET enabled = false, next_at = NULL WHERE id = $1", [ruleId]);
  else if (rule.max_fires !== null && rule.fires >= rule.max_fires) {
    const stopped = await unit.db.query("UPDATE wakeups SET enabled = false, paused_reason = 'max_fires' WHERE id = $1 RETURNING *", [ruleId]);
    await noted(unit, stopped.rows[0], "paused", system, { reason: "max_fires" });
  }
}

const LIVE = "status IN ('queued', 'claimed', 'waiting_folder', 'running') AND NOT cancelling";

/** Whether the rule's maker still sees the other task it watches; one that is gone is not this question. */
async function watches(db: pg.PoolClient, rule: pg.QueryResultRow): Promise<boolean> {
  const other = rule.condition?.task as string | undefined;
  if (other === undefined || (await db.query("SELECT 1 FROM tasks WHERE id = $1", [other])).rowCount === 0) return true;
  const sight = await sightOf(db, rule.workspace_id, rule.created_by);
  if (sight === null) return false;
  const params: unknown[] = [other];
  return (await db.query(`SELECT 1 FROM tasks t WHERE t.id = $1 AND ${taskCondition(sight, params, "t.project_id")}`, params)).rowCount !== 0;
}

const times = (list: string[], one: string): number => list.filter((each) => each === one).length;

/** Turns what waits for a rule into a run, or puts it into one that has not started. */
async function deliver(unit: Unit, ruleId: string, tell: Tell, pressed: string | null = null): Promise<void> {
  const rule = await ruleRow(unit.db, ruleId);
  if (rule === undefined) return;
  const rows = (await unit.db.query("SELECT * FROM wakeup_events WHERE wakeup_id = $1 AND run_id IS NULL ORDER BY id", [ruleId])).rows;
  if (rows.length === 0) return;
  const special = rows.some((row) => SPECIAL.has(row.kind));
  if (!rule.enabled && !special) return;
  const task = await taskRow(unit.db, rule.task_id);
  if (isFinal(task.category)) return disable(unit, rule, "task_closed", null, tell);
  const agent = (await watches(unit.db, rule)) ? await allowed(unit, rule, task.project_id) : null;
  if (agent === null) return disable(unit, rule, "no_access", null, tell);
  const live = (
    await unit.db.query(
      `SELECT r.*, (r.wakeup_id = $3 OR EXISTS (SELECT 1 FROM wakeup_runs w WHERE w.run_id = r.id AND w.wakeup_id = $3)) AS mine FROM runs r WHERE r.task_id = $1 AND r.agent_id = $2 AND ${LIVE} ORDER BY r.ord`,
      [rule.task_id, rule.agent_id, ruleId],
    )
  ).rows;
  const take = async (runId: string): Promise<void> => {
    for (const row of rows) {
      const merged = await unit.db.query(
        "UPDATE wakeup_events SET n = n + $3, at = $4, actor_type = $5, actor_id = $6, ref = $7 WHERE wakeup_id = $1 AND run_id = $2 AND kind = $8",
        [ruleId, runId, row.n, row.at, row.actor_type, row.actor_id, row.ref, row.kind],
      );
      if (merged.rowCount === 0) await unit.db.query("UPDATE wakeup_events SET run_id = $2 WHERE id = $1", [row.id, runId]);
      else await unit.db.query("DELETE FROM wakeup_events WHERE id = $1", [row.id]);
    }
    await changed(unit, rule);
  };
  const mine = live.filter((run) => run.mine === true);
  const waiting = mine.find((run) => run.status === "queued");
  if (waiting !== undefined) return take(waiting.id);
  if (mine.some((run) => run.status === "claimed")) return;

  const forced = rows.some((row) => row.kind === "manual");
  const path = rows.reduce<string[]>((longest, row) => ((row.rules as string[]).length > longest.length ? row.rules : longest), []);
  if (rule.kind === "event" && rule.repeat && !special) {
    if (times(path, ruleId) >= 2) return pause(unit, rule, "loop", tell);
    const since = Math.max(unit.now() - HOUR_MS, Number(rule.since));
    const recent = await unit.db.query("SELECT count(*)::int AS n FROM wakeup_runs WHERE wakeup_id = $1 AND at > $2", [ruleId, since]);
    if (recent.rows[0].n >= PER_HOUR) return pause(unit, rule, "rate", tell);
  }
  const chain = forced ? 1 : Math.max(...rows.map((row) => row.chain as number));
  if (!forced && (await overChain(unit.db, rule.workspace_id, chain))) {
    await chainLine(unit, rule.workspace_id, rule.task_id, null);
    return pause(unit, rule, "chain_limit", tell);
  }
  const cause = rows.map((row) => row.kind).join(",");
  const attach = async (runId: string, joined: boolean): Promise<void> => {
    await unit.db.query("INSERT INTO wakeup_runs (wakeup_id, run_id, joined, counted, cause, at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING", [ruleId, runId, joined, !joined, cause, unit.now()]);
    await take(runId);
  };
  const quiet = rule.kind === "every" || rule.kind === "cron";
  const trace = async (runId: string): Promise<void> => {
    if (pressed !== null) await noted(unit, rule, "triggered", { type: "person", id: pressed }, { runId });
    else if (!quiet) await noted(unit, rule, "triggered", system, { runId });
  };
  const other = live.find((run) => run.status === "queued" && run.started_by === rule.created_by);
  if (other !== undefined) {
    await attach(other.id, true);
    await unit.db.query("UPDATE runs SET rules = $2 WHERE id = $1", [other.id, [...(other.rules as string[]), ...path, ruleId]]);
    return trace(other.id);
  }
  const run = await queueRun(unit, rule.workspace_id, rule.task_id, agent, rule.created_by, tell.notify, {
    cause: "wakeup",
    wakeupId: ruleId,
    thread: `w:${ruleId}`,
    chain,
    rules: [...path, ruleId],
  });
  await announceRun(unit, rule.workspace_id, run);
  await attach(run.id, false);
  await trace(run.id);
  await count(unit, ruleId);
  await changed(unit, rule);
}

/** The chain of a rule that time or a condition fires: that of the run that made it, until a person acts. */
async function madeChain(unit: Unit, rule: pg.QueryResultRow): Promise<number> {
  if (rule.by_run === null) return 1;
  const acted = await unit.db.query("SELECT 1 FROM tasks t JOIN runs r ON r.id = $2 WHERE t.id = $1 AND r.ord < t.person_mark", [rule.task_id, rule.by_run]);
  return acted.rowCount === 0 ? chainAfter(unit.db, rule.by_run) : 1;
}

const own = async (unit: Unit, rule: pg.QueryResultRow, kind: string, ref: string | null = null): Promise<void> =>
  keep(unit, rule.id, { kind, actor: system, ref, chain: await madeChain(unit, rule), rules: [] });

interface Condition {
  field?: "status" | "agent" | "label";
  equals?: string;
  children?: "done";
  stage?: number;
  task?: string;
  is?: "done" | "ended" | "in_review" | "blocked";
  pr?: PrCondition;
}

async function holds(db: pg.PoolClient, taskId: string, condition: Condition): Promise<boolean> {
  if (condition.pr !== undefined) return prHolds(db, taskId, condition.pr);
  if (condition.task !== undefined) {
    const other = (await db.query("SELECT status, category FROM tasks WHERE id = $1", [condition.task])).rows[0];
    if (other === undefined) return false;
    if (condition.is === "ended") return isFinal(other.category);
    return condition.is === "done" ? other.category === "done" : other.status === condition.is;
  }
  if (condition.children !== undefined) {
    const { rows } = await db.query("SELECT stage, category FROM tasks WHERE parent_id = $1", [taskId]);
    const some = condition.stage === undefined ? rows : rows.filter((row) => row.stage !== null && row.stage <= (condition.stage as number));
    return some.length > 0 && some.every((row) => isFinal(row.category));
  }
  if (condition.field === "label") return (await db.query("SELECT 1 FROM task_labels WHERE task_id = $1 AND label_id = $2", [taskId, condition.equals])).rowCount !== 0;
  const task = (await db.query("SELECT status, agent_id FROM tasks WHERE id = $1", [taskId])).rows[0];
  return task !== undefined && (condition.field === "status" ? task.status : task.agent_id) === condition.equals;
}

/** A condition that stops being so is marked by the write that did it, so that becoming so again is seen however fast. */
export async function lapsed(unit: Unit, tasks: string[]): Promise<void> {
  const { rows } = await unit.db.query(
    "SELECT id, task_id, condition FROM wakeups WHERE held AND condition IS NOT NULL AND (task_id = ANY($1) OR task_id IN (SELECT parent_id FROM tasks WHERE id = ANY($1)) OR condition->>'task' = ANY($1))",
    [tasks],
  );
  for (const row of rows) if (!(await holds(unit.db, row.task_id, row.condition))) await unit.db.query("UPDATE wakeups SET held = false WHERE id = $1", [row.id]);
}

const STEP_MAX = 100;

/** The rules that have something to do now; a condition that changed is among them. */
export async function dueWakeups(pool: pg.Pool, now: number): Promise<{ id: string; workspaceId: string }[]> {
  const { rows } = await pool.query(
    "SELECT id, workspace_id FROM wakeups w WHERE (enabled AND (next_at <= $1 OR deadline <= $1)) OR " +
      "EXISTS (SELECT 1 FROM wakeup_events e WHERE e.wakeup_id = w.id AND e.run_id IS NULL AND (w.enabled OR e.kind IN ('manual', 'deadline')) " +
      "AND NOT EXISTS (SELECT 1 FROM runs r WHERE r.wakeup_id = w.id AND r.status = 'claimed')) ORDER BY next_at NULLS LAST, ord LIMIT $2",
    [now, STEP_MAX],
  );
  const found = rows.map((row) => ({ id: row.id as string, workspaceId: row.workspace_id as string }));
  const named = new Set(found.map((one) => one.id));
  const watched = await pool.query("SELECT id, workspace_id, task_id, condition, held, pr_seen, problem FROM wakeups WHERE enabled AND condition IS NOT NULL ORDER BY ord");
  if (watched.rows.length === 0) return found;
  await transaction(pool, async (client) => {
    for (const row of watched.rows) {
      if (found.length >= 2 * STEP_MAX) break;
      if (named.has(row.id)) continue;
      let due = (await holds(client, row.task_id, row.condition)) !== row.held;
      if (!due && row.condition.pr !== undefined) {
        const now = await prState(client, row);
        due = now.fresh || now.problem !== row.problem;
      }
      if (due) found.push({ id: row.id, workspaceId: row.workspace_id });
    }
  });
  return found;
}

/** One due rule, in one write under its workspace's lock: everything is asked again there. */
export async function runWakeup(feed: Feed, ruleId: string, workspaceId: string, tell: Tell): Promise<void> {
  await feed.write(async (unit) => {
    await lockWorkspaces(unit.db, [workspaceId]);
    let rule = await ruleRow(unit.db, ruleId);
    if (rule === undefined) return;
    const now = unit.now();
    if (rule.disabled_at === null && !(await watches(unit.db, rule))) return disable(unit, rule, "no_access", null, tell);
    if (rule.enabled && TIMED.has(rule.kind) && rule.next_at !== null && Number(rule.next_at) <= now) {
      let next: number | null = null;
      if (rule.kind === "every") {
        const step = Number(rule.seconds) * 1_000;
        next = Number(rule.next_at) + (Math.floor((now - Number(rule.next_at)) / step) + 1) * step;
      } else if (rule.kind === "cron") next = parse(rule.cron).next(now, rule.timezone ?? "UTC");
      await own(unit, rule, rule.kind);
      await unit.db.query("UPDATE wakeups SET next_at = $2, problem = NULL WHERE id = $1", [ruleId, next]);
      await changed(unit, rule);
    }
    if (rule.enabled && rule.condition !== null) {
      const value = await holds(unit.db, rule.task_id, rule.condition);
      if (value !== rule.held) {
        await unit.db.query("UPDATE wakeups SET held = $2 WHERE id = $1", [ruleId, value]);
        if (value) await own(unit, rule, "condition");
      }
    }
    if (rule.enabled && rule.condition?.pr !== undefined) {
      const state = await prState(unit.db, rule);
      if (state.fresh) {
        await own(unit, rule, "condition");
        await unit.db.query("UPDATE wakeups SET pr_seen = $2 WHERE id = $1", [ruleId, JSON.stringify(state.results)]);
      }
      if (state.problem !== rule.problem) {
        await unit.db.query("UPDATE wakeups SET problem = $2 WHERE id = $1", [ruleId, state.problem]);
        await changed(unit, rule);
      }
    }
    await deliver(unit, ruleId, tell);
    rule = await ruleRow(unit.db, ruleId);
    if (rule === undefined || !rule.enabled || rule.deadline === null || Number(rule.deadline) > now) return;
    const expired = await unit.db.query("UPDATE wakeups SET enabled = false, expired_at = $2, next_at = NULL WHERE id = $1 RETURNING *", [ruleId, now]);
    await noted(unit, expired.rows[0], "timed_out", system);
    if (rule.on_deadline === "wake") {
      await own(unit, expired.rows[0], "deadline");
      await deliver(unit, ruleId, tell);
    }
    await changed(unit, expired.rows[0]);
  });
}

export async function failWakeup(feed: Feed, ruleId: string, error: unknown): Promise<void> {
  await feed.write(async (unit) => {
    await unit.db.query("UPDATE wakeups SET problem = $2 WHERE id = $1", [ruleId, clean(error instanceof Error ? error.message : String(error)).slice(0, 500)]);
  });
}

/** Asked when a run of a wake-up starts: what joined it is counted now, and a disabled rule's run does not go on. */
export async function wakeStarted(unit: Unit, run: pg.QueryResultRow, tell: Tell): Promise<void> {
  const { rows } = await unit.db.query("UPDATE wakeup_runs SET counted = true WHERE run_id = $1 AND NOT counted RETURNING wakeup_id", [run.id]);
  for (const row of rows) await count(unit, row.wakeup_id);
  if (run.wakeup_id === null) return;
  const off = await unit.db.query("SELECT 1 FROM wakeups WHERE id = $1 AND disabled_at IS NOT NULL", [run.wakeup_id]);
  if (off.rowCount === 0) return;
  const stopped = await unit.db.query("UPDATE runs SET cancelling = true WHERE id = $1 RETURNING *", [run.id]);
  await announceRun(unit, run.workspace_id, runOf(stopped.rows[0]));
  unit.after(() => tell.cancel(run.machine_id, run.id));
}

/** Once a run is over: what it never started on goes back, what it carried is dropped, unless a retry takes it. */
export async function wakeEnded(unit: Unit, runId: string): Promise<void> {
  const run = (await unit.db.query("SELECT started_at FROM runs WHERE id = $1", [runId])).rows[0];
  if (run === undefined) return;
  const next = (await unit.db.query("SELECT id FROM runs WHERE retry_of = $1", [runId])).rows[0];
  if (next !== undefined) {
    await unit.db.query("UPDATE wakeup_events SET run_id = $2 WHERE run_id = $1", [runId, next.id]);
    await unit.db.query(
      "INSERT INTO wakeup_runs (wakeup_id, run_id, joined, counted, cause, at) SELECT wakeup_id, $2, joined, counted, cause, $3 FROM wakeup_runs WHERE run_id = $1 ON CONFLICT DO NOTHING",
      [runId, next.id, unit.now()],
    );
    return;
  }
  if (run.started_at === null) {
    const joins = await unit.db.query("DELETE FROM wakeup_runs WHERE run_id = $1 AND joined AND NOT counted RETURNING wakeup_id", [runId]);
    for (const join of joins.rows) await giveBack(unit, join.wakeup_id, runId);
  }
  const gone = await unit.db.query("DELETE FROM wakeup_events WHERE run_id = $1", [runId]);
  if (gone.rowCount !== 0) unit.due();
}

const mayRule = async (unit: Unit, sight: Sight, agentId: string, projectId: string | null): Promise<void> => {
  if ((await unit.db.query("SELECT 1 FROM agents WHERE id = $1 AND workspace_id = $2 AND archived", [agentId, sight.workspaceId])).rowCount !== 0) {
    throw new Refusal(409, "agent_archived", "that agent is archived");
  }
  const may = await mayStart(unit.db, sight.workspaceId, agentId, sight.userId, projectId);
  if (!("agent" in may)) throw new Refusal(403, "wakeup_agent_not_invocable", "that agent cannot be started on this task");
};

/** At the claim: the rule's rights are asked once more; a reason is why the run may not go. */
export async function wakeBarred(unit: Unit, run: pg.QueryResultRow): Promise<{ code: string; message: string } | null> {
  const { rows } = await unit.db.query("SELECT w.* FROM wakeups w WHERE w.id = $1 OR w.id IN (SELECT wakeup_id FROM wakeup_runs WHERE run_id = $2)", [run.wakeup_id, run.id]);
  let barred: { code: string; message: string } | null = run.wakeup_id !== null && !rows.some((row) => row.id === run.wakeup_id) ? { code: "wakeup_deleted", message: "its wake-up is gone" } : null;
  for (const rule of rows) {
    const off = rule.disabled_at !== null;
    // Rewritten by another since this was queued: not said in the name it was queued under.
    if (rule.id === run.wakeup_id && rule.created_by !== run.started_by && Number(rule.edited_at) > Number(run.queued_at)) {
      barred = { code: "access_revoked", message: "its wake-up has been rewritten by another" };
      continue;
    }
    const agent = off ? null : (await watches(unit.db, rule)) ? await allowed(unit, rule, run.project_id) : null;
    if (agent !== null) continue;
    if (rule.id === run.wakeup_id) barred = off ? { code: "wakeup_disabled", message: "its wake-up was disabled" } : { code: "access_revoked", message: "the wake-up's creator may no longer start this agent" };
    else {
      await giveBack(unit, rule.id, run.id);
      await unit.db.query("DELETE FROM wakeup_runs WHERE wakeup_id = $1 AND run_id = $2", [rule.id, run.id]);
    }
    if (!off) await disable(unit, rule, "no_access", null);
  }
  return barred;
}

/** What a run is told of the rules that woke it; no text of any comment. */
export async function wakePrompt(db: pg.PoolClient, runId: string): Promise<string> {
  const rules = (await db.query("SELECT w.*, x.joined FROM wakeup_runs x JOIN wakeups w ON w.id = x.wakeup_id WHERE x.run_id = $1 ORDER BY x.joined, w.ord", [runId])).rows;
  if (rules.length === 0) return "";
  const { rows } = await db.query(
    "SELECT e.*, COALESCE(p.name, a.name, '') AS name FROM wakeup_events e LEFT JOIN people p ON e.actor_type = 'person' AND p.id = e.actor_id " +
      "LEFT JOIN agents a ON e.actor_type = 'agent' AND a.id = e.actor_id WHERE e.run_id = $1 ORDER BY e.at, e.id",
    [runId],
  );
  const head: string[] = [];
  for (const rule of rules) {
    head.push(`You were woken by a wake-up on this task (id ${rule.id}). Its instruction:\n${rule.instruction}`);
    if (rule.thread_id !== null && (await db.query("SELECT 1 FROM comments WHERE id = $1 AND NOT deleted", [rule.thread_id])).rowCount !== 0) head.push(`Reply with team_comment and replyTo ${rule.thread_id}.`);
  }
  const lines = rows.map((row) => {
    const who = row.actor_type === "system" ? "" : ` by ${row.name || row.actor_id}`;
    const what = row.kind === "deadline" ? "the deadline passed: what was awaited did not happen" : row.kind;
    return `- ${what}${who} at ${new Date(Number(row.at)).toISOString()}${row.ref === null ? "" : ` (${row.ref})`}${row.n > 1 ? `, ${row.n} times` : ""}`;
  });
  const fixed = [...head, "Read the task for how it stands now; do not rely on this list alone.", "If there is nothing to report on a repeating check, team_wakeup_checkin records that instead of a comment."];
  let size = Buffer.byteLength(fixed.join("\n\n"));
  const kept: string[] = [];
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    size += Buffer.byteLength(lines[i] as string) + 1;
    if (size > PROMPT_BYTES) {
      kept.unshift(`(${i + 1} older lines are left out)`);
      break;
    }
    kept.unshift(lines[i] as string);
  }
  if (kept.length > 0) fixed.splice(head.length, 0, ["What happened:", ...kept].join("\n"));
  return fixed.join("\n\n");
}

/** The comment a finished wake run answers under, and whether it asked to say nothing. */
export async function wakeAnswer(db: pg.PoolClient, run: pg.QueryResultRow): Promise<{ silent: boolean; thread: string | null }> {
  const { rows } = await db.query("SELECT w.thread_id, x.note FROM wakeup_runs x JOIN wakeups w ON w.id = x.wakeup_id WHERE x.run_id = $1 ORDER BY x.joined", [run.id]);
  return { silent: rows.some((row) => row.note !== null), thread: rows.find((row) => row.thread_id !== null)?.thread_id ?? null };
}

/** A rule as it is asked for, checked: what the columns are to hold. */
interface Fields {
  instruction: string;
  agentId: string;
  kind: string;
  at: number | null;
  seconds: number | null;
  cron: string | null;
  timezone: string | null;
  events: string[] | null;
  filter: Record<string, string> | null;
  condition: Condition | null;
  repeat: boolean;
  deadline: number | null;
  deadlineSeconds: number | null;
  onDeadline: string | null;
  maxFires: number | null;
  threadId: string | null;
  nextAt: number | null;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function instructionOf(value: unknown): string {
  if (typeof value !== "string") throw badRequest("instruction must be a string");
  const read = clean(value);
  if (read.trim() === "" || Buffer.byteLength(read) > INSTRUCTION_BYTES) throw badRequest(`instruction is 1 to ${INSTRUCTION_BYTES} bytes`);
  return read;
}

function whole(value: unknown, what: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) throw badRequest(`${what} must be ${min} to ${max}`);
  return value;
}

const moment = (value: unknown, what: string): number => whole(value, what, 0, 8_640_000_000_000);
const only = (value: Record<string, unknown>, keys: string[]): boolean => Object.keys(value).every((key) => keys.includes(key));
const word = (value: unknown): value is string => typeof value === "string" && /^\w{1,100}$/.test(value);

async function conditionOf(unit: Unit, sight: Sight, taskId: string, value: unknown): Promise<Condition> {
  const bad = badRequest("condition is {field, equals}, {children: \"done\", stage?}, {task, is} or {pr}");
  if (!isObject(value)) throw bad;
  if (value["pr"] !== undefined) {
    if (!only(value, ["pr"]) || !(PR_CONDITIONS as readonly unknown[]).includes(value["pr"])) throw badRequest(`pr is one of ${PR_CONDITIONS.join(", ")}`);
    return { pr: value["pr"] as PrCondition };
  }
  if (value["field"] !== undefined) {
    const field = value["field"];
    const equals = value["equals"];
    if (!only(value, ["field", "equals"]) || typeof equals !== "string" || (field !== "status" && field !== "agent" && field !== "label")) throw bad;
    if (field === "status" && !(await liveStatuses(unit.db, sight.workspaceId)).some((one) => one.key === equals)) throw badRequest("there is no such status");
    if (field !== "status") {
      const table = field === "agent" ? "agents" : "labels";
      if ((await unit.db.query(`SELECT 1 FROM ${table} WHERE id = $1 AND workspace_id = $2`, [equals, sight.workspaceId])).rowCount === 0) throw badRequest(`there is no such ${field}`);
    }
    return { field, equals };
  }
  if (value["children"] !== undefined) {
    if (!only(value, ["children", "stage"]) || value["children"] !== "done") throw bad;
    return value["stage"] === undefined || value["stage"] === null ? { children: "done" } : { children: "done", stage: whole(value["stage"], "stage", 1, 1_000) };
  }
  const is = value["is"];
  if (!only(value, ["task", "is"]) || !word(value["task"]) || (is !== "done" && is !== "ended" && is !== "in_review" && is !== "blocked")) throw bad;
  if (value["task"] === taskId) throw badRequest("a task does not watch itself");
  await heldTask(unit.db, sight, value["task"]);
  return { task: value["task"], is };
}

async function filterOf(unit: Unit, sight: Sight, taskId: string, value: unknown): Promise<Record<string, string> | null> {
  if (value === undefined || value === null) return null;
  if (!isObject(value) || !only(value, ["actor", "runId", "agentId"])) throw badRequest("filter is {actor?, runId?, agentId?}");
  const filter: Record<string, string> = {};
  for (const [key, one] of Object.entries(value)) {
    if (one === undefined || one === null) continue;
    const id = isObject(one) ? one["id"] : one;
    if (!word(id)) throw badRequest(`filter.${key} must be an id`);
    filter[key] = id;
  }
  if (filter["runId"] !== undefined && (filter["actor"] !== undefined || filter["agentId"] !== undefined)) throw badRequest("a run filter goes alone");
  if (filter["actor"] !== undefined && filter["agentId"] !== undefined) throw badRequest("one of actor and agentId");
  const who = filter["actor"] ?? filter["agentId"];
  if (who !== undefined) {
    const found = await unit.db.query("SELECT 1 FROM members WHERE workspace_id = $1 AND user_id = $2 UNION SELECT 1 FROM agents WHERE workspace_id = $1 AND id = $2 AND NOT builder", [sight.workspaceId, who]);
    if (found.rowCount === 0) throw new Refusal(403, "forbidden", "that is nobody of this workspace");
  }
  if (filter["runId"] !== undefined && (await unit.db.query("SELECT 1 FROM runs WHERE id = $1 AND task_id = $2", [filter["runId"], taskId])).rowCount === 0) throw badRequest("there is no such run of this task");
  return Object.keys(filter).length === 0 ? null : filter;
}

async function fieldsOf(unit: Unit, sight: Sight, actor: Actor, task: pg.QueryResultRow, body: Record<string, unknown>): Promise<Fields> {
  const sent = (key: string): boolean => body[key] !== undefined && body[key] !== null;
  const now = unit.now();
  const instruction = instructionOf(body["instruction"]);
  let agentId: string;
  if (sent("agentId")) {
    if (!word(body["agentId"])) throw notFound();
    agentId = body["agentId"];
  } else if (actor.run !== null) agentId = actor.run.agentId;
  else if (task.agent_id !== null) agentId = task.agent_id;
  else throw badRequest("agentId is required: the task has no agent");
  if ((await unit.db.query("SELECT 1 FROM agents WHERE id = $1 AND workspace_id = $2 AND NOT builder", [agentId, sight.workspaceId])).rowCount === 0) throw notFound();

  const ways = [sent("at"), sent("inSeconds"), sent("everySeconds"), sent("cron"), sent("events") || sent("condition")];
  if (ways.filter(Boolean).length !== 1 || (sent("events") && sent("condition"))) throw badRequest("give one of at, inSeconds, everySeconds, cron, events or condition");
  if (sent("timezone") && !sent("cron")) throw badRequest("timezone goes with cron");
  if (sent("filter") && !sent("events")) throw badRequest("filter goes with events");
  const out: Fields = {
    instruction,
    agentId,
    kind: "at",
    at: null,
    seconds: null,
    cron: null,
    timezone: null,
    events: null,
    filter: null,
    condition: null,
    repeat: false,
    deadline: null,
    deadlineSeconds: null,
    onDeadline: null,
    maxFires: null,
    threadId: null,
    nextAt: null,
  };
  if (sent("at")) out.at = out.nextAt = moment(body["at"], "at");
  else if (sent("inSeconds")) out.at = out.nextAt = now + whole(body["inSeconds"], "inSeconds", 60, YEAR_S) * 1_000;
  else if (sent("everySeconds")) {
    out.kind = "every";
    out.seconds = whole(body["everySeconds"], "everySeconds", 60, YEAR_S);
    out.nextAt = now + out.seconds * 1_000;
  } else if (sent("cron")) {
    out.kind = "cron";
    if (typeof body["cron"] !== "string") throw badRequest("cron must be a string");
    const zone = sent("timezone") ? body["timezone"] : "UTC";
    if (typeof zone !== "string" || !isZone(zone)) throw new Refusal(400, "bad_request", "that is not a time zone");
    out.cron = clean(body["cron"]);
    out.timezone = zone;
    try {
      out.nextAt = parse(out.cron).next(now, zone);
    } catch (error) {
      if (error instanceof CronError) throw badRequest(error.message);
      throw error;
    }
    if (out.nextAt === null) throw badRequest("that schedule has no time within five years");
  } else {
    out.kind = "event";
    if (sent("events")) {
      const events = body["events"];
      if (!Array.isArray(events) || events.length === 0 || events.length > EVENTS.length || !events.every((one) => typeof one === "string" && EVENTS.includes(one))) {
        throw badRequest(`events must name some of ${EVENTS.join(", ")}`);
      }
      out.events = [...new Set(events as string[])];
      out.filter = await filterOf(unit, sight, task.id, body["filter"]);
    } else out.condition = await conditionOf(unit, sight, task.id, body["condition"]);
  }
  out.repeat = out.kind === "every" || out.kind === "cron";
  if (sent("repeat")) {
    if (typeof body["repeat"] !== "boolean" || (out.kind !== "event" && body["repeat"] !== out.repeat)) throw badRequest("repeat is chosen for events and conditions alone");
    out.repeat = body["repeat"];
  }
  if (sent("deadline")) {
    const deadline = body["deadline"];
    if (out.kind === "at" || !isObject(deadline) || !only(deadline, ["at", "seconds"]) || (deadline["at"] === undefined) === (deadline["seconds"] === undefined)) {
      throw badRequest("deadline is {at} or {seconds}, and a single time has none");
    }
    if (deadline["at"] !== undefined) {
      out.deadline = moment(deadline["at"], "deadline.at");
      if (out.deadline <= now) throw badRequest("that deadline has passed");
    } else {
      out.deadlineSeconds = whole(deadline["seconds"], "deadline.seconds", 60, YEAR_S);
      out.deadline = now + out.deadlineSeconds * 1_000;
    }
    out.onDeadline = "end";
  }
  if (sent("onDeadline")) {
    if (out.deadline === null || (body["onDeadline"] !== "end" && body["onDeadline"] !== "wake")) throw badRequest("onDeadline is end or wake, with a deadline");
    out.onDeadline = body["onDeadline"];
  }
  if (sent("maxFires")) out.maxFires = whole(body["maxFires"], "maxFires", 1, 1_000);
  else if (out.kind === "event") out.maxFires = 20;
  if (sent("threadId")) {
    if (!word(body["threadId"]) || (await unit.db.query("SELECT 1 FROM comments WHERE id = $1 AND task_id = $2 AND NOT deleted", [body["threadId"], task.id])).rowCount === 0) {
      throw badRequest("there is no such comment on this task");
    }
    out.threadId = body["threadId"];
  }
  return out;
}

const openTask = (task: pg.QueryResultRow): void => {
  if (isFinal(task.category)) throw new Refusal(400, "task_closed", "this task is closed");
};

async function capacity(db: pg.PoolClient, workspaceId: string, taskId: string, except: string): Promise<void> {
  const { rows } = await db.query("SELECT count(*)::int AS n, count(*) FILTER (WHERE task_id = $2)::int AS here FROM wakeups WHERE workspace_id = $1 AND enabled AND id <> $3", [workspaceId, taskId, except]);
  if (rows[0].here >= PER_TASK || rows[0].n >= PER_WORKSPACE) throw new Refusal(400, "wakeup_capacity_exceeded", "there are too many wake-ups already");
}

const columns = (f: Fields): unknown[] => [
  f.agentId,
  f.instruction,
  f.kind,
  f.at,
  f.seconds,
  f.cron,
  f.timezone,
  f.events,
  f.filter === null ? null : JSON.stringify(f.filter),
  f.condition === null ? null : JSON.stringify(f.condition),
  f.repeat,
  f.deadline,
  f.deadlineSeconds,
  f.onDeadline,
  f.maxFires,
  f.threadId,
  f.nextAt,
];
const COLUMNS = "agent_id, instruction, kind, at, seconds, cron, timezone, events, filter, condition, repeat, deadline, deadline_seconds, on_deadline, max_fires, thread_id, next_at";

/** A named run that has already ended fires at once. */
async function ended(unit: Unit, rule: pg.QueryResultRow): Promise<void> {
  const runId = rule.filter?.runId;
  if (runId === undefined) return;
  const run = (await unit.db.query("SELECT agent_id, status FROM runs WHERE id = $1", [runId])).rows[0];
  if (run !== undefined && rule.events.includes(`run.${run.status}`) && ["succeeded", "failed", "cancelled"].includes(run.status)) {
    await keep(unit, rule.id, { kind: `run.${run.status}`, actor: { type: "agent", id: run.agent_id }, ref: runId, chain: await madeChain(unit, rule), rules: [] });
  }
}

/** Makes a rule, or with `replace` writes one whole again; answers it. */
export async function saveWakeup(feed: Feed, workspaceId: string, actor: Actor, target: { taskId: string } | { replace: string }, body: Record<string, unknown>, tell: Tell): Promise<Record<string, unknown>> {
  return feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    need(sight, "owner", "admin", "member");
    const old = "replace" in target ? await heldRule(unit.db, sight, target.replace) : null;
    const taskId = old === null ? (target as { taskId: string }).taskId : (old.task_id as string);
    const task = await heldTask(unit.db, sight, taskId);
    if (old !== null) needChange(sight, old);
    openTask(task);
    const fields = await fieldsOf(unit, sight, actor, task, body);
    await mayRule(unit, sight, fields.agentId, task.project_id);
    const id = old?.id ?? newId("wk");
    await capacity(unit.db, workspaceId, taskId, id);
    const now = unit.now();
    const values = [...columns(fields), actor.userId, actor.run?.id ?? null, now, id];
    if (old === null) {
      const marks = values.map((_, i) => `$${i + 1}`).join(", ");
      await unit.db.query(`INSERT INTO wakeups (${COLUMNS}, created_by, by_run, since, id, workspace_id, task_id, created_at, edited_at) VALUES (${marks}, $22, $23, $20, $20)`, [...values, workspaceId, taskId]);
    } else {
      await cancelWaiting(unit, old, tell);
      await unit.db.query("DELETE FROM wakeup_events WHERE wakeup_id = $1 AND run_id IS NULL", [id]);
      const set = `${COLUMNS}, created_by, by_run, since`.split(", ").map((name, i) => `${name} = $${i + 1}`).join(", ");
      await unit.db.query(
        `UPDATE wakeups SET ${set}, edited_at = $20, enabled = true, fires = 0, paused_reason = NULL, disabled_at = NULL, disabled_by = NULL, disabled_reason = NULL, ` +
          "expired_at = NULL, held = false, problem = NULL, revision = revision + 1 WHERE id = $21",
        values,
      );
    }
    const rule = await prStarted(unit.db, (await ruleRow(unit.db, id)) as pg.QueryResultRow);
    if (old === null) await noted(unit, rule, "created", authorOf(actor));
    await ended(unit, rule);
    await changed(unit, rule);
    unit.due();
    return wakeupOf(rule, sight);
  });
}

/** The rule, if `sight` sees its task. */
async function heldRule(db: pg.PoolClient, sight: Sight, id: string): Promise<pg.QueryResultRow> {
  const params: unknown[] = [id, sight.workspaceId];
  const row = (await db.query(`SELECT w.* FROM wakeups w JOIN tasks t ON t.id = w.task_id WHERE w.id = $1 AND w.workspace_id = $2 AND ${taskCondition(sight, params, "t.project_id")} FOR UPDATE OF w`, params)).rows[0];
  if (row === undefined) throw notFound();
  return row;
}

function needChange(sight: Sight, rule: pg.QueryResultRow): void {
  if (rule.created_by !== sight.userId) need(sight, "owner", "admin");
}

/** A person's or an agent's write on a rule of theirs. */
async function on<T>(feed: Feed, workspaceId: string, actor: Actor, id: string, work: (unit: Unit, sight: Sight, rule: pg.QueryResultRow) => Promise<T>): Promise<T> {
  return feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    need(sight, "owner", "admin", "member");
    const rule = await heldRule(unit.db, sight, id);
    needChange(sight, rule);
    return work(unit, sight, rule);
  });
}

const reread = async (unit: Unit, sight: Sight, id: string): Promise<Record<string, unknown>> => wakeupOf((await ruleRow(unit.db, id)) as pg.QueryResultRow, sight);
const conflict = (): Refusal => new Refusal(409, "revision_conflict", "the wake-up has changed since it was read");

export async function changeInstruction(feed: Feed, workspaceId: string, actor: Actor, id: string, body: Record<string, unknown>, tell: Tell): Promise<void> {
  await on(feed, workspaceId, actor, id, async (unit, sight, rule) => {
    const instruction = instructionOf(body["instruction"]);
    if (body["revision"] !== rule.revision || body["previous"] !== rule.instruction) throw conflict();
    // Another's words run as theirs: they must be able to start the agent, and the rule becomes theirs.
    const taken = instruction !== rule.instruction && rule.created_by !== sight.userId;
    if (taken) {
      await mayRule(unit, sight, rule.agent_id, (await taskRow(unit.db, rule.task_id)).project_id);
      if (rule.condition?.task !== undefined) await heldTask(unit.db, sight, rule.condition.task);
      await cancelWaiting(unit, rule, tell);
      await unit.db.query("UPDATE wakeups SET created_by = $2, by_run = $3 WHERE id = $1", [id, actor.userId, actor.run?.id ?? null]);
    }
    await unit.db.query("UPDATE wakeups SET instruction = $2, edited_at = $3, revision = revision + 1 WHERE id = $1", [id, instruction, unit.now()]);
    await changed(unit, rule);
  });
}

export async function disableWakeup(feed: Feed, workspaceId: string, actor: Actor, id: string, tell: Tell): Promise<Record<string, unknown>> {
  return on(feed, workspaceId, actor, id, async (unit, sight, rule) => {
    await disable(unit, rule, "user", actor.userId, tell);
    return reread(unit, sight, id);
  });
}

/** Takes back one's own disable, within ten minutes: the rule goes on as it was. */
export async function restoreWakeup(feed: Feed, workspaceId: string, actor: Actor, id: string): Promise<Record<string, unknown>> {
  return on(feed, workspaceId, actor, id, async (unit, sight, rule) => {
    if (rule.disabled_at === null || rule.disabled_by !== actor.userId || unit.now() - Number(rule.disabled_at) > RESTORE_MS) throw badRequest("there is nothing of yours to take back");
    openTask(await taskRow(unit.db, rule.task_id));
    await capacity(unit.db, workspaceId, rule.task_id, id);
    const again = rule.paused_reason === null && rule.expired_at === null && (rule.repeat || rule.fires === 0);
    await unit.db.query("UPDATE wakeups SET enabled = $2, disabled_at = NULL, disabled_by = NULL, disabled_reason = NULL, revision = revision + 1 WHERE id = $1", [id, again]);
    await noted(unit, rule, "enabled", { type: "person", id: actor.userId });
    await changed(unit, rule);
    unit.due();
    return reread(unit, sight, id);
  });
}

export async function enableWakeup(feed: Feed, workspaceId: string, actor: Actor, id: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  return on(feed, workspaceId, actor, id, async (unit, sight, rule) => {
    if (body["revision"] !== rule.revision) throw conflict();
    if (rule.enabled) return reread(unit, sight, id);
    const task = await taskRow(unit.db, rule.task_id);
    openTask(task);
    await mayRule(unit, sight, rule.agent_id, task.project_id);
    await capacity(unit.db, workspaceId, rule.task_id, id);
    if (!rule.repeat && rule.fires > 0) {
      const live = await unit.db.query(`SELECT 1 FROM runs WHERE wakeup_id = $1 AND ${LIVE}`, [id]);
      if (body["rearm"] !== true || live.rowCount !== 0) throw badRequest("this wake-up has fired: rearm it once its run is over");
    }
    const now = unit.now();
    let at = time(rule.at);
    let next: number | null = null;
    if (rule.kind === "at") {
      at = body["at"] === undefined ? at : moment(body["at"], "at");
      if (at === null || at <= now) throw badRequest("at must be a time to come");
      next = at;
    } else if (rule.kind === "every") next = now + Number(rule.seconds) * 1_000;
    else if (rule.kind === "cron") next = parse(rule.cron).next(now, rule.timezone ?? "UTC");
    let deadline = time(rule.deadline);
    if (rule.deadline_seconds !== null) deadline = now + Number(rule.deadline_seconds) * 1_000;
    else if (deadline !== null && deadline <= now) throw badRequest("that deadline has passed");
    await unit.db.query("DELETE FROM wakeup_events WHERE wakeup_id = $1 AND run_id IS NULL", [id]);
    await unit.db.query(
      "UPDATE wakeups SET enabled = true, fires = 0, since = $2, edited_at = $2, created_by = $3, by_run = NULL, at = $4, next_at = $5, deadline = $6, paused_reason = NULL, " +
        "disabled_at = NULL, disabled_by = NULL, disabled_reason = NULL, expired_at = NULL, held = false, problem = NULL, revision = revision + 1 WHERE id = $1",
      [id, now, actor.userId, at, next, deadline],
    );
    const made = await prStarted(unit.db, (await ruleRow(unit.db, id)) as pg.QueryResultRow);
    await noted(unit, made, "enabled", { type: "person", id: actor.userId });
    await ended(unit, made);
    await changed(unit, made);
    unit.due();
    return reread(unit, sight, id);
  });
}

export async function deleteWakeup(feed: Feed, workspaceId: string, actor: Actor, id: string, tell: Tell): Promise<void> {
  await on(feed, workspaceId, actor, id, async (unit, _sight, rule) => {
    await cancelWaiting(unit, rule, tell);
    await noted(unit, rule, "deleted", authorOf(actor));
    await unit.db.query("DELETE FROM wakeups WHERE id = $1", [id]);
    await changed(unit, rule);
  });
}

/** Wakes now, as the creator; the history says who pressed. */
export async function pressWakeup(feed: Feed, workspaceId: string, actor: Actor, id: string, tell: Tell): Promise<void> {
  await on(feed, workspaceId, actor, id, async (unit, sight, rule) => {
    const task = await taskRow(unit.db, rule.task_id);
    openTask(task);
    await mayRule(unit, sight, rule.agent_id, task.project_id);
    if (rule.disabled_at !== null || rule.paused_reason === "loop") throw badRequest("enable this wake-up first");
    // A single one that has fired answers as though it had.
    if (!rule.repeat && rule.fires > 0 && rule.expired_at === null) return;
    await keep(unit, id, { kind: "manual", actor: { type: "person", id: actor.userId }, ref: null, chain: 1, rules: [] });
    await deliver(unit, id, tell, actor.userId);
  });
}

export async function checkIn(feed: Feed, workspaceId: string, actor: Actor, id: string, body: Record<string, unknown>): Promise<void> {
  await feed.write(async (unit) => {
    await enterActor(unit, workspaceId, actor);
    const forbidden = new Refusal(403, "forbidden", "only the run this wake-up started checks in");
    if (actor.run === null) throw forbidden;
    const run = (await unit.db.query("SELECT * FROM runs WHERE id = $1", [actor.run.id])).rows[0];
    const ruleId = id === "current" ? (run.wakeup_id as string | null) : id;
    if (ruleId === null || run.wakeup_id !== ruleId) throw forbidden;
    if (run.status !== "running") throw new Refusal(409, "not_running", "this run is not running");
    const rule = await ruleRow(unit.db, ruleId);
    if (rule === undefined) throw notFound();
    const carried = (await unit.db.query("SELECT kind FROM wakeup_events WHERE run_id = $1", [run.id])).rows;
    const joined = (await unit.db.query("SELECT 1 FROM wakeup_runs WHERE run_id = $1 AND joined", [run.id])).rowCount !== 0;
    const fits = rule.repeat && (rule.kind === "every" || rule.kind === "cron" || rule.events !== null);
    if (!fits || joined || carried.some((row) => row.kind === "deadline") || run.plan.length > 0 || Number(rule.edited_at) > Number(run.started_at)) {
      throw badRequest("this run has something to answer");
    }
    const note = typeof body["note"] === "string" ? clean(body["note"]).trim() : "";
    if (note === "" || [...note].length > NOTE_MAX) throw badRequest(`note must be 1 to ${NOTE_MAX} characters`);
    await unit.db.query("UPDATE wakeup_runs SET note = $3 WHERE wakeup_id = $1 AND run_id = $2", [ruleId, run.id, note]);
    await noted(unit, rule, "checkin", { type: "agent", id: actor.run.agentId }, { note, runId: run.id });
    await changed(unit, rule);
  });
}

async function read<T>(pool: pg.Pool, workspaceId: string, actor: Actor, work: (db: pg.PoolClient, sight: Sight) => Promise<T>): Promise<T> {
  return transaction(
    pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      need(sight, "owner", "admin", "member");
      return work(db, sight);
    },
    reading,
  );
}

/** The rule for closed subtasks as one task has it: `on` null is as the workspace. */
const childRuleOf = (row: pg.QueryResultRow): { on: boolean | null; instruction: string } => ({ on: row.child_done, instruction: row.child_done_instruction });

export async function setChildDone(feed: Feed, workspaceId: string, actor: Actor, taskId: string, body: Record<string, unknown>): Promise<{ on: boolean | null; instruction: string }> {
  return feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    need(sight, "owner", "admin", "member");
    const task = await heldTask(unit.db, sight, taskId);
    if (actor.run !== null) throw new Refusal(403, "forbidden", "a person sets this");
    const on = body["on"];
    if (on !== null && typeof on !== "boolean") throw badRequest("on must be true, false or null");
    const instruction = body["instruction"] === undefined ? "" : childDoneInstructionOf(body["instruction"]);
    const { rows } = await unit.db.query("UPDATE tasks SET child_done = $2, child_done_instruction = $3 WHERE id = $1 RETURNING child_done, child_done_instruction", [taskId, on, instruction]);
    await unit.emit(workspaceId, "wakeups.changed", { taskId }, { project: task.project_id });
    return childRuleOf(rows[0]);
  });
}

export const taskWakeups = (pool: pg.Pool, workspaceId: string, actor: Actor, taskId: string): Promise<{ wakeups: Record<string, unknown>[]; childDone: { on: boolean | null; instruction: string } }> =>
  read(pool, workspaceId, actor, async (db, sight) => {
    const task = await heldTask(db, sight, taskId);
    const { rows } = await db.query("SELECT * FROM wakeups WHERE task_id = $1 ORDER BY ord", [taskId]);
    return { wakeups: rows.map((row) => wakeupOf(row, sight)), childDone: childRuleOf(task) };
  });

export interface WakeupQuery {
  state: string;
  kind: string | null;
  source: string | null;
  agentId: string | null;
  q: string;
  limit: number;
  offset: number;
}

const STATES: Record<string, string> = {
  all: "true",
  active: "w.enabled",
  paused: "w.paused_reason IS NOT NULL AND w.disabled_at IS NULL",
  disabled: "w.disabled_at IS NOT NULL",
  ended: "NOT w.enabled AND w.paused_reason IS NULL AND w.disabled_at IS NULL",
};
const KINDS: Record<string, string> = { event: "w.kind = 'event'", at: "w.kind = 'at'", recurring: "w.kind IN ('every', 'cron')" };
const SOURCES: Record<string, string> = { member: "w.by_run IS NULL", agent: "w.by_run IS NOT NULL" };

const WEEK_MS = 7 * 24 * HOUR_MS;

/** What is left of a rule before it ends; both null is that it ends with its task. */
const endsOf = (row: pg.QueryResultRow): { at: number | null; left: number | null } => {
  const most = row.repeat ? (row.max_fires as number | null) : 1;
  return { at: time(row.deadline), left: most === null ? null : Math.max(0, most - row.fires) };
};

export function listWakeups(pool: pg.Pool, workspaceId: string, actor: Actor, wanted: WakeupQuery, now: number): Promise<{ wakeups: Record<string, unknown>[]; total: number }> {
  const pick = (from: Record<string, string>, key: string | null, what: string): string | null => {
    if (key === null) return null;
    if (!Object.hasOwn(from, key)) throw badRequest(`${what} is one of ${Object.keys(from).join(", ")}`);
    return from[key] as string;
  };
  const states = wanted.state.split(",").map((one) => pick(STATES, one, "state"));
  const parts = [`(${states.join(" OR ")})`, pick(KINDS, wanted.kind, "kind"), pick(SOURCES, wanted.source, "source")];
  if (wanted.q.length > 256) throw badRequest("q is at most 256 characters");
  return read(pool, workspaceId, actor, async (db, sight) => {
    const params: unknown[] = [workspaceId];
    const where = ["w.workspace_id = $1", taskCondition(sight, params, "t.project_id"), ...parts.filter((part): part is string => part !== null)];
    if (wanted.agentId !== null) where.push(`w.agent_id = $${params.push(wanted.agentId)}`);
    if (wanted.q !== "") where.push(`strpos(lower(w.instruction), lower($${params.push(clean(wanted.q))})) > 0`);
    const from = `FROM wakeups w JOIN tasks t ON t.id = w.task_id WHERE ${where.join(" AND ")}`;
    const total = (await db.query(`SELECT count(*)::int AS n ${from}`, params)).rows[0].n as number;
    const limit = Math.min(Math.max(wanted.limit, 1), PAGE_MAX);
    const { rows } = await db.query(`SELECT w.*, t.number AS task_number, t.title AS task_title ${from} ORDER BY w.ord DESC LIMIT $${params.push(limit)} OFFSET $${params.push(wanted.offset)}`, params);
    const ran = await db.query("SELECT wakeup_id, count(*)::int AS n FROM wakeup_runs WHERE wakeup_id = ANY($1) AND NOT joined AND at > $2 GROUP BY wakeup_id", [rows.map((row) => row.id), now - WEEK_MS]);
    const runs = new Map(ran.rows.map((row) => [row.wakeup_id as string, row.n as number]));
    return {
      wakeups: rows.map((row) => ({ ...wakeupOf(row, sight), runs7: runs.get(row.id) ?? 0, ends: endsOf(row), task: { number: row.task_number, title: row.task_title } })),
      total,
    };
  });
}

export const wakeupRuns = (pool: pg.Pool, workspaceId: string, actor: Actor, id: string): Promise<{ runs: (Run & { note: string | null; commented: boolean })[] }> =>
  read(pool, workspaceId, actor, async (db, sight) => {
    const params: unknown[] = [id, workspaceId];
    const rule = await db.query(`SELECT 1 FROM wakeups w JOIN tasks t ON t.id = w.task_id WHERE w.id = $1 AND w.workspace_id = $2 AND ${taskCondition(sight, params, "t.project_id")}`, params);
    if (rule.rowCount === 0) throw notFound();
    const { rows } = await db.query(
      "SELECT r.*, x.cause AS woken_by, x.note, EXISTS (SELECT 1 FROM comments c WHERE c.run_id = r.id AND NOT c.deleted AND c.author_type = 'agent') AS commented " +
        "FROM wakeup_runs x JOIN runs r ON r.id = x.run_id WHERE x.wakeup_id = $1 ORDER BY r.ord DESC LIMIT 50",
      [id],
    );
    return { runs: await stampStop(db, sight, rows.map((row) => ({ ...runOf(row), cause: row.woken_by, note: row.note, commented: row.commented }))) };
  });
