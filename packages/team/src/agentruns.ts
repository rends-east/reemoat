import type pg from "pg";
import { transaction } from "./db.js";
import { release } from "./dispatch.js";
import { dropped } from "./drop.js";
import { lockWorkspaces, type Feed, type Unit } from "./feed.js";
import { record } from "./history.js";
import type { Tell } from "./members.js";
import { notFound, Refusal } from "./refusal.js";
import { announceRun, ownsMachine, runOf, stampStop } from "./runs.js";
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

/** Inside a write that holds the workspace's lock. Of an agent already archived the runs are dropped; else a person stopped them. */
export async function cancelAgentRuns(unit: Unit, agentId: string, by: string, tell: Tell): Promise<number> {
  const { rows } = await unit.db.query(`SELECT * FROM runs WHERE agent_id = $1 AND status IN ${OPEN} ORDER BY ord`, [agentId]);
  if ((await unit.db.query("SELECT 1 FROM agents WHERE id = $1 AND archived", [agentId])).rowCount === 0) return cancel(unit, rows, by, tell);
  await unit.db.query("DELETE FROM held WHERE agent_id = $1", [agentId]);
  for (const run of rows) await dropped(unit, run, "agent_archived", tell, { except: by });
  return rows.length;
}

/** The machine is marked removed and everything on it ended in one write, so that no retry is made only to be cancelled. */
export async function dropMachine(feed: Feed, machineId: string, by: string, tell: Tell): Promise<void> {
  await feed.write(async (unit) => {
    const there = await unit.db.query(`SELECT workspace_id FROM agents WHERE machine_id = $1 UNION SELECT workspace_id FROM runs WHERE machine_id = $1 AND status IN ${OPEN}`, [machineId]);
    await lockWorkspaces(unit.db, there.rows.map((row) => row.workspace_id));
    // An empty hash is a key never seen: the next one to greet is taken for the removed one.
    await unit.db.query("UPDATE machines SET removed_at = $2, key_hash = COALESCE(key_hash, ''), disk = NULL WHERE id = $1", [machineId, Date.now()]);
    await unit.db.query("DELETE FROM machine_plans WHERE machine_id = $1", [machineId]);
    await unit.db.query("DELETE FROM project_places WHERE machine_id = $1", [machineId]);
    const { rows } = await unit.db.query(`SELECT * FROM runs WHERE machine_id = $1 AND status IN ${OPEN} ORDER BY ord`, [machineId]);
    for (const run of rows) await dropped(unit, run, "machine_removed", tell, { except: by });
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
      // The machine's owner is told who, what it cost and may stop it; what it was about stays as hidden as before.
      const owner = await ownsMachine(db, agentId, userId);
      const names = await db.query("SELECT id, name FROM people WHERE id = ANY($1)", [page.map((run) => run.startedBy)]);
      const nameOf = new Map(names.rows.map((row) => [row.id as string, row.name as string]));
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
          firstCause: seesAbout ? run.firstCause : null,
          startedBy: owner || seesAbout ? { id: run.startedBy, name: nameOf.get(run.startedBy) ?? "" } : null,
          usage: owner || seesAbout ? run.usage : null,
          canStop: owner ? !["succeeded", "failed", "cancelled"].includes(run.status) : seesAbout && run.canStop,
        };
      });
      return { runs, next: rows.length > limit ? (rows[limit - 1]?.id ?? null) : null };
    },
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
  );
}
