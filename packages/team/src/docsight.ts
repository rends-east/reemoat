import type pg from "pg";
import { actorSight, enterActor, type Actor } from "./actor.js";
import type { Feed, Unit } from "./feed.js";
import { notFound, Refusal } from "./refusal.js";
import { need, sightOf, type Scope, type Sight } from "./sight.js";

/** Who sees a document or a folder, and what they may do with it. */

export interface DocView {
  sight: Sight;
  actor: Actor;
  userId: string;
  /** Whether the private items of `userId` are open: an agent's only on that person's own machine. */
  own: boolean;
}

export type Visibility = "workspace" | "private";

const viewed = (sight: Sight, actor: Actor): DocView => {
  need(sight, "owner", "admin", "member");
  return { sight, actor, userId: actor.userId, own: actor.run === null || actor.run.ownerId === actor.userId };
};

export const docView = async (db: pg.PoolClient, workspaceId: string, actor: Actor): Promise<DocView> => viewed(await actorSight(db, workspaceId, actor), actor);

export const enterDocs = async (unit: Unit, workspaceId: string, actor: Actor): Promise<DocView> => viewed(await enterActor(unit, workspaceId, actor), actor);

/** SQL over `docs` or `doc_folders` under `alias`, appending what it needs to `params`. */
export function visible(view: DocView, params: unknown[], alias: string): string {
  return view.own ? `(${alias}.visibility = 'workspace' OR ${alias}.owner_id = $${params.push(view.userId)})` : `${alias}.visibility = 'workspace'`;
}

export const sees = (view: DocView, row: pg.QueryResultRow): boolean => row.visibility === "workspace" || (view.own && row.owner_id === view.userId);

/** Whether that person, whoever asks now, sees the document. */
export async function personSees(db: pg.PoolClient, workspaceId: string, userId: string, doc: { visibility: string; owner_id: string | null }): Promise<boolean> {
  const sight = await sightOf(db, workspaceId, userId);
  return sight !== null && sight.role !== "guest" && (doc.visibility === "workspace" || doc.owner_id === userId);
}

/** A feed row of a workspace item reaches every member but guests, of a private one its owner. */
export const scopeOf = (row: { visibility: string; owner_id: string | null }): Scope => (row.visibility === "workspace" ? {} : { to: row.owner_id ?? "" });

/** The current owner of the machine of an agent author goes by `author_owner`. */
export const AUTHOR = (alias: string): string => `LEFT JOIN agents a ON ${alias}.created_by_type = 'agent' AND a.id = ${alias}.created_by_id LEFT JOIN machines h ON h.id = a.machine_id`;

/** Whether a workspace item may be taken into one's private ones, or deleted. */
export function mayTake(view: DocView, row: pg.QueryResultRow): boolean {
  if (view.actor.run !== null) return false;
  if (view.sight.role === "owner" || view.sight.role === "admin") return true;
  return row.created_by_type === "person" ? row.created_by_id === view.userId : row.author_owner === view.userId;
}

export function mayOf(view: DocView, row: pg.QueryResultRow): { publish: boolean; take: boolean; delete: boolean } {
  const person = view.actor.run === null;
  const mine = person && row.visibility === "private" && row.owner_id === view.userId;
  const take = row.visibility === "workspace" && mayTake(view, row);
  return { publish: mine, take, delete: mine || take };
}

export const forbidden = (view: DocView): Refusal =>
  view.actor.run === null ? new Refusal(403, "forbidden", "you may not do this") : new Refusal(403, "run_forbidden", "an agent may not do this");

const DOC_ROWS = `SELECT d.*, h.owner_id AS author_owner FROM docs d ${AUTHOR("d")}`;
const FOLDER_ROWS = `SELECT f.*, h.owner_id AS author_owner FROM doc_folders f ${AUTHOR("f")}`;

/** The document with its text, if `view` sees it. */
export async function heldDoc(db: pg.PoolClient, view: DocView, docId: string): Promise<pg.QueryResultRow> {
  const row = (await db.query(`${DOC_ROWS} WHERE d.id = $1 AND d.workspace_id = $2`, [docId, view.sight.workspaceId])).rows[0];
  if (row === undefined || !sees(view, row)) throw notFound();
  return row;
}

export async function findFolder(db: pg.PoolClient, view: DocView, folderId: string): Promise<pg.QueryResultRow | null> {
  const row = (await db.query(`${FOLDER_ROWS} WHERE f.id = $1 AND f.workspace_id = $2`, [folderId, view.sight.workspaceId])).rows[0];
  return row === undefined || !sees(view, row) ? null : row;
}

export async function heldFolder(db: pg.PoolClient, view: DocView, folderId: string): Promise<pg.QueryResultRow> {
  const row = await findFolder(db, view, folderId);
  if (row === null) throw notFound();
  return row;
}

/** A read of one snapshot, or a write under the workspace's lock. */
export const writing = <T>(feed: Feed, workspaceId: string, actor: Actor, work: (unit: Unit, view: DocView) => Promise<T>): Promise<T> =>
  feed.write(async (unit) => work(unit, await enterDocs(unit, workspaceId, actor)));
