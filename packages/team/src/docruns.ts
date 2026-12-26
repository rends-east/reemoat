import type pg from "pg";
import type { Unit } from "./feed.js";
import type { Tell } from "./members.js";
import { forgetDocs } from "./notify.js";
import { announceRun, runOf } from "./runs.js";
import { scopeOf } from "./docsight.js";

/** What happens to the runs of a document, and to everything of one that goes. */

const LIVE = "r.status IN ('queued', 'claimed', 'waiting_folder', 'running')";

/** Cancels at once the live runs `condition` names, `r` being a run, and tells their machines. */
async function cancelRuns(unit: Unit, workspaceId: string, condition: string, params: unknown[], tell: Tell): Promise<void> {
  const { rows } = await unit.db.query(`SELECT r.id, r.status, r.machine_id FROM runs r WHERE ${LIVE} AND ${condition} ORDER BY r.ord`, params);
  for (const one of rows) {
    const ended = await unit.db.query("UPDATE runs SET status = 'cancelled', finished_at = $2, cancelling = false WHERE id = $1 RETURNING *", [one.id, Date.now()]);
    await announceRun(unit, workspaceId, runOf(ended.rows[0]));
    unit.after(() => {
      if (one.status !== "queued") tell.cancel(one.machine_id, one.id);
      tell.notify(one.machine_id);
    });
  }
}

/** Documents taken private: only the new owner's runs on their own machine go on. */
export async function cancelDocRuns(unit: Unit, workspaceId: string, docIds: string[], ownerId: string, tell: Tell): Promise<void> {
  const others = "r.doc_id = ANY($1) AND NOT (r.started_by = $2 AND EXISTS (SELECT 1 FROM machines h WHERE h.id = r.machine_id AND h.owner_id = $2))";
  await cancelRuns(unit, workspaceId, others, [docIds, ownerId], tell);
}

export async function cancelThread(unit: Unit, workspaceId: string, docId: string, threadId: string, tell: Tell): Promise<void> {
  await cancelRuns(unit, workspaceId, "r.doc_id = $1 AND r.thread = $2", [docId, threadId], tell);
}

/** A document with its versions, discussion and notices; its run rows stay. */
export async function eraseDocs(unit: Unit, workspaceId: string, docs: pg.QueryResultRow[], tell: Tell): Promise<void> {
  if (docs.length === 0) return;
  const ids = docs.map((doc) => doc.id as string);
  await unit.db.query("DELETE FROM doc_comments WHERE doc_id = ANY($1)", [ids]);
  await unit.db.query("DELETE FROM doc_versions WHERE doc_id = ANY($1)", [ids]);
  await unit.db.query("DELETE FROM docs WHERE id = ANY($1)", [ids]);
  await cancelRuns(unit, workspaceId, "r.doc_id = ANY($1)", [ids], tell);
  await forgetDocs(unit, workspaceId, ids);
  for (const doc of docs) await unit.emit(workspaceId, "doc.deleted", { id: doc.id }, scopeOf(doc as never));
}

/** The private documents and folders of somebody who leaves or becomes a guest. */
export async function erasePrivate(unit: Unit, workspaceId: string, userId: string, tell: Tell): Promise<void> {
  const theirs = "workspace_id = $1 AND visibility = 'private' AND owner_id = $2";
  const docs = await unit.db.query(`SELECT id, visibility, owner_id FROM docs WHERE ${theirs}`, [workspaceId, userId]);
  await eraseDocs(unit, workspaceId, docs.rows, tell);
  const folders = await unit.db.query(`DELETE FROM doc_folders WHERE ${theirs}`, [workspaceId, userId]);
  if (folders.rowCount !== 0) await unit.emit(workspaceId, "docs.tree", {}, { to: userId });
}
