import type pg from "pg";
import { mayStart } from "./dispatch.js";
import { sayDropped } from "./drop.js";
import type { Unit } from "./feed.js";
import type { Tell } from "./members.js";
import { announceRun, runOf } from "./runs.js";

/** A waiting run whose starter, or one whose words it holds, lost the right to start the agent: it goes on with the rest. */

/** Who each comment of the run is run for: its writer, or for an agent's the person its run was for. */
const WORDS =
  "SELECT c.id, CASE WHEN c.author_type = 'person' THEN c.author_id ELSE (SELECT w.started_by FROM runs w WHERE w.id = c.run_id) END AS initiator " +
  "FROM comments c WHERE c.id = ANY($1) AND NOT c.deleted AND c.author_type <> 'system' ORDER BY c.ord";

export const WRITERS =
  "SELECT DISTINCT CASE WHEN c.author_type = 'person' THEN c.author_id ELSE w.started_by END AS id FROM runs r JOIN comments c ON c.id = ANY(r.plan) LEFT JOIN runs w ON w.id = c.run_id " +
  "WHERE r.machine_id = $1 AND r.status = 'queued' AND r.task_id IS NOT NULL AND c.author_type <> 'system'";

/** The run as it now is; null where nothing is to be changed; "none" where its starter may but none of its words may be said. */
export async function rehome(unit: Unit, run: pg.QueryResultRow, live: (userId: string) => boolean, tell: Tell): Promise<pg.QueryResultRow | "none" | null> {
  if (run.task_id === null || run.wakeup_id !== null || run.set_by !== null || (run.plan as string[]).length === 0) return null;
  const words = (await unit.db.query(WORDS, [run.plan])).rows;
  // A line of the server's own is nobody's words, and stays as it is.
  if (words.length === 0) return null;
  const lines = (await unit.db.query("SELECT id FROM comments WHERE id = ANY($1) AND author_type = 'system'", [run.plan])).rows.map((row) => row.id as string);
  const project = (await unit.db.query("SELECT project_id FROM tasks WHERE id = $1", [run.task_id])).rows[0]?.project_id ?? null;
  const known = new Map<string, boolean>();
  const may = async (userId: string | null): Promise<boolean> => {
    if (userId === null || !live(userId)) return false;
    let held = known.get(userId);
    if (held === undefined) known.set(userId, (held = !("reason" in (await mayStart(unit.db, run.workspace_id, run.agent_id, userId, project)))));
    return held;
  };
  const kept: pg.QueryResultRow[] = [];
  const out: pg.QueryResultRow[] = [];
  for (const word of words) ((await may(word.initiator)) ? kept : out).push(word);
  // With nobody left at all the caller's own check says why.
  if (kept.length === 0) return (await may(run.started_by)) ? "none" : null;
  if (out.length === 0 && (await may(run.started_by))) return null;
  const newest = kept.at(-1) as pg.QueryResultRow;
  const starter = (await may(run.started_by)) ? (run.started_by as string) : (newest.initiator as string);
  const { rows } = await unit.db.query("UPDATE runs SET started_by = $2, trigger_id = $3, plan = $4, stoppers = $5 WHERE id = $1 RETURNING *", [
    run.id,
    starter,
    newest.id,
    [...lines, ...kept.map((word) => word.id as string)],
    [...new Set([...kept.map((word) => word.initiator as string), starter])],
  ]);
  await announceRun(unit, run.workspace_id, runOf(rows[0]));
  const left = out.at(-1);
  if (left !== undefined) await sayDropped(unit, rows[0], "invocation_not_allowed", left.id, [...new Set(out.map((word) => word.initiator as string).filter(live))]);
  unit.after(() => tell.notify(run.machine_id));
  return rows[0];
}
