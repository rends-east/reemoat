import type pg from "pg";
import { transaction } from "./db.js";
import { release } from "./dispatch.js";
import { lockWorkspaces, type Feed, type Unit } from "./feed.js";
import { record } from "./history.js";
import type { Tell } from "./members.js";
import { notFound, Refusal } from "./refusal.js";
import { announceRun, runOf, stampStop } from "./runs.js";
import { guest, requireSight, taskCondition } from "./sight.js";

/** An agent's runs: all of them cancelled at once, and the list of them. */

const OPEN = "('queued', 'claimed', 'waiting_folder', 'running')";

async function cancel(unit: Unit, rows: pg.QueryResultRow[], by: string | null, tell: Tell): Promise<number> {
  if (rows.length === 0) return 0;
  // What was held for this agent behind these would only be started again.
  await unit.db.query("DELETE FROM held WHERE (run_id, agent_id) IN (SELECT id, agent_id FROM runs WHERE id = ANY($1))", [rows.map((row) => row.id)]);
  for (const one of rows) {
    const changed = await unit.db.query("UPDATE runs SET status = 'cancelled', finished_at = $2, cancelling = false WHERE id = $1 RETURNING *", [one.id, Date.now()]);
    await announceRun(unit, one.workspace_id, runOf(changed.rows[0]));
    unit.after(() => {
      if (one.status !== "queued") tell.cancel(one.machine_id, one.id);
      tell.notify(one.machine_id);
    });
    if (by !== null && one.task_id !== null) await record(unit, one.workspace_id, one.task_id, { type: "person", id: by }, "run_cancelled", { runId: one.id });
  }
  for (const one of rows) await release(unit, one.workspace_id, one.id, tell);
  return rows.length;
}

/** Inside a write that holds the workspace's lock. */
export async function cancelAgentRuns(unit: Unit, agentId: string, by: string, tell: Tell): Promise<number> {
  const { rows } = await unit.db.query(`SELECT * FROM runs WHERE agent_id = $1 AND status IN ${OPEN} ORDER BY ord`, [agentId]);
  return cancel(unit, rows, by, tell);
}

/** A removed machine's queued runs have nowhere to go. */
export async function cancelQueuedOn(feed: Feed, machineId: string, tell: Tell): Promise<void> {
  await feed.write(async (unit) => {
    const queued = "SELECT * FROM runs WHERE machine_id = $1 AND status = 'queued' ORDER BY ord";
    const found = await unit.db.query(queued, [machineId]);
    if (found.rows.length === 0) return;
    await lockWorkspaces(unit.db, found.rows.map((row) => row.workspace_id));
    await cancel(unit, (await unit.db.query(queued, [machineId])).rows, null, tell);
  });
}

export async function listAgentRuns(pool: pg.Pool, workspaceId: string, userId: string, agentId: string, before: string | null, limit: number): Promise<{ runs: object[]; next: string | null }> {
  return transaction(
    pool,
    async (db) => {
      const sight = await requireSight(db, workspaceId, userId);
      if (guest(sight)) throw new Refusal(403, "forbidden", "your role does not allow this");
      if ((await db.query("SELECT 1 FROM agents WHERE id = $1 AND workspace_id = $2 AND NOT builder", [agentId, workspaceId])).rowCount === 0) throw notFound();
      const params: unknown[] = [workspaceId, agentId, before, limit + 1, userId];
      const seen = `(r.task_id IS NOT NULL AND ${taskCondition(sight, params, "t.project_id")})`;
      const { rows } = await db.query(
        `SELECT r.*, ${seen} AS seen_task, t.title AS task_title, c.title AS chat_title, c.user_id = $5 AS seen_chat, d.title AS doc_title, ` +
          "(d.id IS NOT NULL AND (d.visibility = 'workspace' OR d.owner_id = $5)) AS seen_doc, (d.id IS NULL AND r.started_by = $5) AS own_doc " +
          "FROM runs r LEFT JOIN tasks t ON t.id = r.task_id LEFT JOIN chats c ON c.id = r.chat_id LEFT JOIN docs d ON d.id = r.doc_id " +
          "WHERE r.workspace_id = $1 AND r.agent_id = $2 AND ($3::text IS NULL OR r.ord < (SELECT b.ord FROM runs b WHERE b.id = $3 AND b.agent_id = $2)) ORDER BY r.ord DESC LIMIT $4",
        params,
      );
      const page = await stampStop(db, sight, rows.slice(0, limit).map(runOf));
      const runs = rows.slice(0, limit).map((row, at) => {
        const run = page[at]!;
        const seesAbout = run.taskId !== null ? row.seen_task : run.chatId !== null ? row.seen_chat : row.seen_doc || row.own_doc;
        const about =
          run.taskId !== null
            ? { type: "task", id: run.taskId, title: row.task_title }
            : run.chatId !== null
              ? { type: "chat", id: run.chatId, title: row.chat_title }
              : row.doc_title === null
                ? null
                : { type: "doc", id: run.docId, title: row.doc_title };
        return {
          id: run.id,
          status: run.status,
          agentId: run.agentId,
          machineId: run.machineId,
          queuedAt: run.queuedAt,
          startedAt: run.startedAt,
          finishedAt: run.finishedAt,
          about: seesAbout ? about : null,
          error: seesAbout ? run.error : null,
          cause: seesAbout ? run.cause : null,
          usage: seesAbout ? run.usage : null,
          canStop: seesAbout && run.canStop,
        };
      });
      return { runs, next: rows.length > limit ? (rows[limit - 1]?.id ?? null) : null };
    },
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
  );
}
