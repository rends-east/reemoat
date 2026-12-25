import type pg from "pg";
import { TEAM_MAX_MESSAGE_BYTES, type TeamClaimedRun, type TeamEvent, type TeamHandover, type TeamRefusal, type TeamRunError } from "@reemoat/protocol";
import { transaction } from "./db.js";
import { enter, lockWorkspaces, type Feed, type Unit } from "./feed.js";
import { clean, cleanJson, newId, notFound, Refusal } from "./refusal.js";
import { need, requireSight, seenRun, seesProject, sightOf, taskCondition, type Sight } from "./sight.js";

export interface Run {
  id: string;
  taskId: string;
  agentId: string;
  machineId: string;
  status: string;
  attempt: number;
  startedBy: string;
  cancelling: boolean;
  queuedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  text: string | null;
  error: TeamRunError | null;
  sessionId: string | null;
  lastEvent: number;
  waiting: { folder: string; by: string | null } | null;
  handover: TeamHandover | null;
}

/** What the server says back to a machine about a write. */
export interface Ack {
  refused?: TeamRefusal;
  last?: number;
}

const EVENTS_PAGE = 500;
/** From the first claim: past it a run that keeps missing its machine is given up on. */
const DELIVERY_MS = 10 * 60_000;
const FINAL = new Set(["succeeded", "failed", "cancelled"]);

const time = (value: unknown): number | null => (value === null ? null : Number(value));

export function runOf(row: pg.QueryResultRow): Run {
  return {
    id: row.id,
    taskId: row.task_id,
    agentId: row.agent_id,
    machineId: row.machine_id,
    status: row.status,
    attempt: row.attempt,
    startedBy: row.started_by,
    cancelling: row.cancelling,
    queuedAt: Number(row.queued_at),
    startedAt: time(row.started_at),
    finishedAt: time(row.finished_at),
    text: row.text,
    error: row.error_code === null ? null : { code: row.error_code, message: row.error_message },
    sessionId: row.session_id,
    lastEvent: row.last_event,
    waiting: row.status === "waiting_folder" ? { folder: row.waiting_folder, by: row.waiting_by } : null,
    handover: row.handover,
  };
}

export async function queueRun(
  unit: Unit,
  workspaceId: string,
  taskId: string,
  agent: { id: string; machineId: string },
  startedBy: string,
  notify: (machineId: string) => void,
): Promise<Run> {
  const { rows } = await unit.db.query(
    "INSERT INTO runs (id, workspace_id, task_id, agent_id, machine_id, status, started_by, queued_at) VALUES ($1, $2, $3, $4, $5, 'queued', $6, $7) RETURNING *",
    [newId("r"), workspaceId, taskId, agent.id, agent.machineId, startedBy, Date.now()],
  );
  unit.after(() => notify(agent.machineId));
  return runOf(rows[0]);
}

/** A run's row in the feed is read by who sees its task's project. */
export async function announceRun(unit: Unit, workspaceId: string, run: Run): Promise<void> {
  const { rows } = await unit.db.query("SELECT project_id FROM tasks WHERE id = $1", [run.taskId]);
  await unit.emit(workspaceId, "run.changed", run, { project: rows[0]?.project_id ?? null });
}

/** The run, if `sight` sees its task. */
async function held(db: pg.PoolClient, sight: Sight, runId: string): Promise<pg.QueryResultRow> {
  const params: unknown[] = [runId, sight.workspaceId];
  const { rows } = await db.query(
    `SELECT r.* FROM runs r JOIN tasks t ON t.id = r.task_id WHERE r.id = $1 AND r.workspace_id = $2 AND ${taskCondition(sight, params, "t.project_id")}`,
    params,
  );
  if (rows[0] === undefined) throw notFound();
  return rows[0];
}

const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";

export async function readRun(pool: pg.Pool, workspaceId: string, userId: string, runId: string): Promise<Run> {
  return transaction(
    pool,
    async (db) => {
      const sight = await requireSight(db, workspaceId, userId);
      return seenRun(sight, runOf(await held(db, sight, runId)));
    },
    reading,
  );
}

export async function readEvents(pool: pg.Pool, workspaceId: string, userId: string, runId: string, after: number): Promise<{ events: TeamEvent[]; last: number }> {
  return transaction(
    pool,
    async (db) => {
      const sight = await requireSight(db, workspaceId, userId);
      const run = runOf(await held(db, sight, runId));
      need(sight, "owner", "admin", "member");
      const { rows } = await db.query("SELECT seq, at, kind, data FROM run_events WHERE run_id = $1 AND seq > $2 ORDER BY seq LIMIT $3", [runId, after, EVENTS_PAGE]);
      return { events: rows.map((row) => ({ seq: row.seq, at: Number(row.at), kind: row.kind, data: row.data })), last: run.lastEvent };
    },
    reading,
  );
}

export async function cancelRun(feed: Feed, workspaceId: string, userId: string, runId: string, tell: (machineId: string, runId: string) => void): Promise<Run> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin", "member");
    const row = await held(unit.db, sight, runId);
    if (FINAL.has(row.status)) throw new Refusal(409, "run_finished", "this run has already finished");
    const queued = row.status === "queued";
    const changed = await unit.db.query(
      queued ? "UPDATE runs SET status = 'cancelled', finished_at = $2 WHERE id = $1 RETURNING *" : "UPDATE runs SET cancelling = true WHERE id = $1 AND $2::bigint > 0 RETURNING *",
      [runId, Date.now()],
    );
    const run = runOf(changed.rows[0]);
    if (queued || row.cancelling === false) await announceRun(unit, workspaceId, run);
    if (!queued) unit.after(() => tell(run.machineId, run.id));
    return run;
  });
}

function prompt(row: pg.QueryResultRow): string {
  return [row.instructions, `Task #${row.number}: ${row.title}`, row.description].filter((part) => part !== "").join("\n\n");
}

/** Why a run may no longer be handed out: asked in the claiming transaction, under the workspace's lock. */
async function barred(unit: Unit, row: pg.QueryResultRow): Promise<{ code: string | null; message: string | null } | null> {
  const sights: Sight[] = [];
  for (const person of [row.started_by, row.owner_id]) {
    const sight = await sightOf(unit.db, row.workspace_id, person);
    if (sight === null) return { code: null, message: null };
    sights.push(sight);
  }
  const sees = (sight: Sight): boolean => (row.project_id === null ? sight.role !== "guest" : seesProject(sight, { id: row.project_id, access: row.access }));
  return sights.every(sees) ? null : { code: "project_access_revoked", message: "somebody behind this run no longer sees its project" };
}

/** Only runs of agents placed on this machine, and at most one of an agent on a task at a time. */
export async function claimRuns(feed: Feed, machineId: string, max: number, notify: (machineId: string) => void): Promise<TeamClaimedRun[]> {
  return feed.write(async (unit) => {
    const waiting = await unit.db.query("SELECT DISTINCT workspace_id FROM runs WHERE machine_id = $1 AND status = 'queued'", [machineId]);
    const workspaces = waiting.rows.map((row) => row.workspace_id as string);
    if (workspaces.length === 0) return [];
    await lockWorkspaces(unit.db, workspaces);
    const taken = await unit.db.query(
      "UPDATE runs SET status = 'claimed', claimed_at = COALESCE(claimed_at, $4) WHERE id IN (" +
        "SELECT r.id FROM runs r WHERE r.machine_id = $1 AND r.status = 'queued' AND r.workspace_id = ANY($2) " +
        "AND NOT EXISTS (SELECT 1 FROM runs o WHERE o.task_id = r.task_id AND o.agent_id = r.agent_id " +
        "AND (o.status IN ('claimed', 'waiting_folder', 'running') OR (o.status = 'queued' AND o.ord < r.ord))) " +
        "ORDER BY r.ord LIMIT $3 FOR UPDATE SKIP LOCKED) RETURNING id",
      [machineId, workspaces, max, Date.now()],
    );
    const { rows } = await unit.db.query(
      "SELECT r.*, a.name AS agent_name, a.cwd, a.mode, a.harness, a.instructions, t.number, t.title, t.description, t.project_id, j.access, h.owner_id, " +
        "(SELECT p.session_id FROM runs p WHERE p.task_id = r.task_id AND p.agent_id = r.agent_id AND p.status = 'succeeded' ORDER BY p.ord DESC LIMIT 1) AS resume " +
        "FROM runs r JOIN tasks t ON t.id = r.task_id JOIN agents a ON a.id = r.agent_id JOIN machines h ON h.id = r.machine_id " +
        "LEFT JOIN projects j ON j.id = t.project_id WHERE r.id = ANY($1) ORDER BY r.ord",
      [taken.rows.map((row) => row.id)],
    );
    const runs: TeamClaimedRun[] = [];
    let bytes = 1024;
    for (const row of rows) {
      const refused = await barred(unit, row);
      if (refused !== null) {
        const ended = await unit.db.query("UPDATE runs SET status = 'cancelled', error_code = $2, error_message = $3, finished_at = $4, cancelling = false WHERE id = $1 RETURNING *", [
          row.id,
          refused.code,
          refused.message,
          Date.now(),
        ]);
        await announceRun(unit, row.workspace_id, runOf(ended.rows[0]));
        unit.after(() => notify(machineId));
        continue;
      }
      const run: TeamClaimedRun = {
        run: row.id,
        attempt: row.attempt,
        prompt: prompt(row),
        cwd: row.cwd,
        mode: row.mode,
        harness: row.harness,
        instructions: row.instructions,
        resume: row.resume,
        task: { id: row.task_id, number: row.number, title: row.title },
        agent: { id: row.agent_id, name: row.agent_name },
      };
      bytes += Buffer.byteLength(JSON.stringify(run)) + 1;
      // What one message cannot carry waits for the next claim.
      if (bytes > TEAM_MAX_MESSAGE_BYTES && runs.length > 0) {
        await unit.db.query("UPDATE runs SET status = 'queued', claimed_at = CASE WHEN attempt = 1 THEN NULL ELSE claimed_at END WHERE id = $1", [row.id]);
        continue;
      }
      runs.push(run);
      await announceRun(unit, row.workspace_id, runOf(row));
    }
    return runs;
  });
}

const isRunId = (id: string): boolean => /^\w+$/.test(id);

/** The run a machine speaks of, its workspace locked, or why it may not. */
async function spoken(unit: Unit, machineId: string, runId: string, attempt: number): Promise<pg.QueryResultRow | TeamRefusal> {
  // A machine's id goes into a query only if it could be one of ours.
  if (!isRunId(runId)) return "unknown_run";
  const found = (await unit.db.query("SELECT workspace_id, machine_id FROM runs WHERE id = $1", [runId])).rows[0];
  if (found === undefined) return "unknown_run";
  if (found.machine_id !== machineId) return "not_yours";
  await lockWorkspaces(unit.db, [found.workspace_id]);
  const row = (await unit.db.query("SELECT * FROM runs WHERE id = $1", [runId])).rows[0] as pg.QueryResultRow | undefined;
  if (row === undefined) return "unknown_run";
  return row.attempt !== attempt || row.status === "queued" ? "stale" : row;
}

/** The claim's clock starts again: a machine that says this has the run. */
export async function waitRun(feed: Feed, machineId: string, runId: string, attempt: number, folder: string, by: string | null): Promise<Ack> {
  const named = clean(folder);
  const holder = by === null ? null : clean(by);
  return feed.write(async (unit) => {
    const row = await spoken(unit, machineId, runId, attempt);
    if (typeof row === "string") return { refused: row };
    if (FINAL.has(row.status)) return { refused: "stale" };
    if (row.status === "running" || (row.status === "waiting_folder" && row.waiting_folder === named && row.waiting_by === holder)) return {};
    const { rows } = await unit.db.query("UPDATE runs SET status = 'waiting_folder', waiting_folder = $2, waiting_by = $3, claimed_at = $4 WHERE id = $1 RETURNING *", [
      runId,
      named,
      holder,
      Date.now(),
    ]);
    await announceRun(unit, row.workspace_id, runOf(rows[0]));
    return {};
  });
}

export async function startRun(feed: Feed, machineId: string, runId: string, attempt: number, session: string): Promise<Ack> {
  return feed.write(async (unit) => {
    const row = await spoken(unit, machineId, runId, attempt);
    if (typeof row === "string") return { refused: row };
    if (FINAL.has(row.status)) return { refused: "stale" };
    if (row.status === "running" && row.session_id === clean(session)) return {};
    const { rows } = await unit.db.query("UPDATE runs SET status = 'running', session_id = $2, started_at = COALESCE(started_at, $3) WHERE id = $1 RETURNING *", [
      runId,
      clean(session),
      Date.now(),
    ]);
    await announceRun(unit, row.workspace_id, runOf(rows[0]));
    return {};
  });
}

export async function appendEvents(feed: Feed, machineId: string, runId: string, attempt: number, events: TeamEvent[]): Promise<Ack> {
  return feed.write(async (unit) => {
    const row = await spoken(unit, machineId, runId, attempt);
    if (typeof row === "string") return { refused: row };
    let last = row.last_event as number;
    const fresh: TeamEvent[] = [];
    let gap = false;
    for (const event of events) {
      if (event.seq <= last) continue;
      if (event.seq !== last + 1) {
        gap = true;
        break;
      }
      fresh.push(event);
      last = event.seq;
    }
    if (FINAL.has(row.status)) return fresh.length === 0 && !gap ? {} : { refused: "stale" };
    if (fresh.length > 0) {
      await unit.db.query(
        "INSERT INTO run_events (run_id, seq, at, kind, data) SELECT $1, e.seq, e.at, e.kind, e.data FROM json_to_recordset($2::json) AS e(seq integer, at bigint, kind text, data json)",
        [runId, JSON.stringify(fresh.map((event) => ({ ...event, kind: clean(event.kind), data: cleanJson(event.data) })))],
      );
      await unit.db.query("UPDATE runs SET last_event = $2 WHERE id = $1", [runId, last]);
      const task = await unit.db.query("SELECT project_id FROM tasks WHERE id = $1", [row.task_id]);
      await unit.emit(row.workspace_id, "run.events", { run: runId, last }, { project: task.rows[0]?.project_id ?? null });
    }
    return gap ? { refused: "gap", last } : {};
  });
}

export interface Finish {
  outcome: string;
  text: string;
  error: TeamRunError | null;
  handover: TeamHandover | null;
}

/** Keys in one order, so a finish said twice compares equal. */
function cleanHandover(handover: TeamHandover | null): string | null {
  if (handover === null) return null;
  const optional = (value: string | null): string | null => (value === null ? null : clean(value));
  return JSON.stringify({ branch: optional(handover.branch), commits: handover.commits, leftovers: optional(handover.leftovers), kept: optional(handover.kept) });
}

export async function finishRun(feed: Feed, machineId: string, runId: string, attempt: number, finish: Finish, notify: (machineId: string) => void): Promise<Ack> {
  const text = clean(finish.text);
  const code = finish.error === null ? null : clean(finish.error.code);
  const message = finish.error === null ? null : clean(finish.error.message);
  const handover = cleanHandover(finish.handover);
  return feed.write(async (unit) => {
    const row = await spoken(unit, machineId, runId, attempt);
    if (typeof row === "string") return { refused: row };
    if (FINAL.has(row.status)) {
      const kept = row.handover === null ? null : JSON.stringify(row.handover);
      const same = row.status === finish.outcome && row.text === text && row.error_code === code && row.error_message === message && kept === handover;
      return same ? {} : { refused: "stale" };
    }
    const { rows } = await unit.db.query(
      "UPDATE runs SET status = $2, text = $3, error_code = $4, error_message = $5, finished_at = $6, handover = $7, cancelling = false WHERE id = $1 RETURNING *",
      [runId, finish.outcome, text, code, message, Date.now(), handover],
    );
    await announceRun(unit, row.workspace_id, runOf(rows[0]));
    // A run held back behind this one can be claimed now.
    unit.after(() => notify(machineId));
    return {};
  });
}

/**
 * Settles what the server thinks the machine has and `holding` does not name: a running run is lost, one claimed or waiting had no agent yet.
 * With no `holding` the machine has been away too long, and all are lost.
 */
export async function settleRuns(feed: Feed, machineId: string, holding: { run: string; attempt: number }[] | null): Promise<void> {
  const kept = new Set((holding ?? []).map((one) => `${one.run} ${one.attempt}`));
  await feed.write(async (unit) => {
    const open = "SELECT * FROM runs WHERE machine_id = $1 AND status IN ('claimed', 'waiting_folder', 'running') ORDER BY ord";
    const found = await unit.db.query(open, [machineId]);
    if (found.rows.every((row) => kept.has(`${row.id} ${row.attempt}`))) return;
    await lockWorkspaces(unit.db, found.rows.map((row) => row.workspace_id));
    const now = Date.now();
    for (const one of (await unit.db.query(open, [machineId])).rows) {
      if (kept.has(`${one.id} ${one.attempt}`)) continue;
      const undelivered = holding !== null && one.status !== "running";
      let rows: pg.QueryResultRow[];
      if (undelivered && one.cancelling) {
        ({ rows } = await unit.db.query("UPDATE runs SET status = 'cancelled', finished_at = $2, cancelling = false WHERE id = $1 RETURNING *", [one.id, now]));
      } else if (undelivered && now - Number(one.claimed_at) < DELIVERY_MS) {
        ({ rows } = await unit.db.query("UPDATE runs SET status = 'queued', attempt = attempt + 1 WHERE id = $1 RETURNING *", [one.id]));
      } else {
        const [code, message] = undelivered ? ["delivery_timeout", "the run never reached the machine"] : ["machine_lost", "the machine stopped holding this run"];
        ({ rows } = await unit.db.query("UPDATE runs SET status = 'failed', error_code = $2, error_message = $3, finished_at = $4, cancelling = false WHERE id = $1 RETURNING *", [
          one.id,
          code,
          message,
          now,
        ]));
      }
      await announceRun(unit, one.workspace_id, runOf(rows[0] as pg.QueryResultRow));
    }
  });
}
