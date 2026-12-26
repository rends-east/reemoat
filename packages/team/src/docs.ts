import type pg from "pg";
import { authorOf, type Actor } from "./actor.js";
import { transaction } from "./db.js";
import { AUTHOR, docView, findFolder, forbidden, heldDoc, heldFolder, mayOf, mayTake, scopeOf, visible, writing, type DocView, type Visibility } from "./docsight.js";
import { cancelDocRuns, eraseDocs } from "./docruns.js";
import type { Feed, Unit } from "./feed.js";
import type { Tell } from "./members.js";
import { badRequest, clean, newId, Refusal } from "./refusal.js";
import { taskSeer, visibleProjects } from "./sight.js";
import { longerThan } from "./text.js";

/** Documents, their folders and their versions. */

export const CONTENT_MAX = 262_144;
const TITLE_MAX = 300;
const NAME_MAX = 200;
const MESSAGE_MAX = 500;
const EDITS_MAX = 100;
const REORDER_MAX = 2_000;
const VERSIONS_MAX = 500;
const JOIN_MS = 30 * 60_000;
const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";

export type Scoped = "all" | "workspace" | "private";

const FIELDS = "id, number, folder_id, title, position, revision, versions, visibility, owner_id, created_by_type, created_by_id, created_at, updated_by_type, updated_by_id, updated_at"
  .split(", ")
  .map((field) => `d.${field}`)
  .join(", ");

export function docOf(view: DocView, row: pg.QueryResultRow, content = false): Record<string, unknown> {
  return {
    id: row.id,
    number: row.number,
    folderId: row.folder_id,
    title: row.title,
    position: row.position,
    revision: row.revision,
    versions: row.versions,
    visibility: row.visibility,
    ...(row.visibility === "private" ? { ownerId: row.owner_id } : {}),
    createdBy: { type: row.created_by_type, id: row.created_by_id },
    createdAt: Number(row.created_at),
    updatedBy: { type: row.updated_by_type, id: row.updated_by_id },
    updatedAt: Number(row.updated_at),
    may: mayOf(view, row),
    ...(content ? { content: row.content } : {}),
  };
}

function folderOf(view: DocView, row: pg.QueryResultRow): Record<string, unknown> {
  return {
    id: row.id,
    parentId: row.parent_id,
    name: row.name,
    position: row.position,
    visibility: row.visibility,
    ...(row.visibility === "private" ? { ownerId: row.owner_id } : {}),
    createdBy: { type: row.created_by_type, id: row.created_by_id },
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    may: mayOf(view, row),
  };
}

export const docChanged = (unit: Unit, workspaceId: string, row: pg.QueryResultRow): Promise<void> =>
  unit.emit(workspaceId, "doc.changed", { id: row.id, revision: row.revision }, scopeOf(row as never));

const treeChanged = (unit: Unit, workspaceId: string, row: { visibility: string; owner_id: string | null }): Promise<void> => unit.emit(workspaceId, "docs.tree", {}, scopeOf(row));

function string(value: unknown, what: string): string {
  if (typeof value !== "string") throw badRequest(`${what} must be a string`);
  return clean(value);
}

function titleOf(value: unknown): string {
  const read = string(value, "title").trim();
  if (longerThan(read, TITLE_MAX)) throw badRequest(`title is at most ${TITLE_MAX} characters`);
  return read;
}

const tooLong = (max: number, actual: number): Refusal => new Refusal(413, "field_too_long", `content is at most ${max} characters`, { field: "content", max, actual });

/** A text already longer than allowed may be changed but not grow. */
function fitting(content: string, before: string): string {
  if (!longerThan(content, CONTENT_MAX)) return content;
  const max = Math.max(CONTENT_MAX, [...before].length);
  const actual = [...content].length;
  if (actual > max) throw tooLong(max, actual);
  return content;
}

function messageOf(value: unknown): string {
  if (value === undefined || value === null) return "";
  const read = string(value, "message");
  if (longerThan(read, MESSAGE_MAX)) throw badRequest(`message is at most ${MESSAGE_MAX} characters`);
  return read;
}

function visibilityOf(value: unknown): Visibility | null {
  if (value === undefined || value === null) return null;
  if (value !== "workspace" && value !== "private") throw badRequest("visibility is workspace or private");
  return value;
}

/** An id in a body: null for none. */
function refOf(value: unknown, what: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !/^\w{1,100}$/.test(value)) throw badRequest(`${what} must be an id or null`);
  return value;
}

const noFolder = (): Refusal => new Refusal(400, "folder_not_found", "there is no such folder");
const mismatch = (): Refusal => new Refusal(400, "visibility_mismatch", "a folder's items have its visibility");

async function target(db: pg.PoolClient, view: DocView, folderId: string | null): Promise<pg.QueryResultRow | null> {
  if (folderId === null) return null;
  const folder = await findFolder(db, view, folderId);
  if (folder === null) throw noFolder();
  return folder;
}

/** Where a new item goes and who sees it. */
async function placeFor(db: pg.PoolClient, view: DocView, folderId: string | null, sent: Visibility | null): Promise<{ folderId: string | null; visibility: Visibility; ownerId: string | null }> {
  const folder = await target(db, view, folderId);
  if (folder !== null) {
    if (sent !== null && sent !== folder.visibility) throw mismatch();
    return { folderId, visibility: folder.visibility, ownerId: folder.owner_id };
  }
  if (sent === "private" && !view.own) throw forbidden(view);
  let visibility = sent ?? "workspace";
  const run = view.actor.run;
  // Work out of a private talk does not turn up in front of everybody by itself.
  if (sent === null && run !== null && view.own) {
    const about = run.docId === null ? undefined : (await db.query("SELECT visibility FROM docs WHERE id = $1", [run.docId])).rows[0];
    if (run.chatId !== null || about?.visibility === "private") visibility = "private";
  }
  return { folderId: null, visibility, ownerId: visibility === "private" ? view.userId : null };
}

interface Saving {
  action: "create" | "edit" | "restore";
  message: string;
  from?: number;
}

/** Every write of a document's title and text goes through here: a revision, and a version made or added to. */
export async function writeContent(unit: Unit, view: DocView, row: pg.QueryResultRow, next: { title: string; content: string }, how: Saving): Promise<pg.QueryResultRow> {
  const by = authorOf(view.actor);
  const run = view.actor.run;
  const now = Date.now();
  const last = (await unit.db.query("SELECT number, by_type, by_id, contributors, message, action, run_id, created_at FROM doc_versions WHERE doc_id = $1 AND number = $2", [row.id, row.versions]))
    .rows[0];
  const joins =
    last !== undefined &&
    how.action === "edit" &&
    how.message === "" &&
    last.action === "edit" &&
    last.message === "" &&
    now - Number(last.created_at) < JOIN_MS &&
    last.by_type === by.type &&
    (by.type === "person" || (last.by_id === by.id && last.run_id === run?.id));
  const number = joins ? last.number : row.versions + 1;
  if (joins) {
    const contributors = last.contributors as { type: string; id: string }[];
    if (by.id !== last.by_id && !contributors.some((one) => one.id === by.id)) contributors.push(by);
    await unit.db.query("UPDATE doc_versions SET title = $3, content = $4, contributors = $5, updated_at = $6 WHERE doc_id = $1 AND number = $2", [
      row.id,
      number,
      next.title,
      next.content,
      JSON.stringify(contributors),
      now,
    ]);
  } else {
    let thread: pg.QueryResultRow | undefined;
    if (run !== null && run.docId === row.id) {
      thread = (await unit.db.query("SELECT c.id, c.quote FROM runs r JOIN doc_comments c ON c.id = r.thread WHERE r.id = $1", [run.id])).rows[0];
    }
    await unit.db.query(
      "INSERT INTO doc_versions (doc_id, number, title, content, by_type, by_id, contributors, message, action, from_number, run_id, task_id, thread_id, thread_quote, created_at, updated_at) " +
        "VALUES ($1, $2, $3, $4, $5, $6, '[]', $7, $8, $9, $10, $11, $12, $13, $14, $14)",
      [row.id, number, next.title, next.content, by.type, by.id, how.message, how.action, how.from ?? null, run?.id ?? null, run?.taskId ?? null, thread?.id ?? null, thread?.quote ?? null, now],
    );
  }
  const { rows } = await unit.db.query(
    "UPDATE docs SET title = $2, content = $3, revision = revision + 1, versions = $4, updated_by_type = $5, updated_by_id = $6, updated_at = $7 WHERE id = $1 RETURNING *",
    [row.id, next.title, next.content, number, by.type, by.id, now],
  );
  const saved = { ...(rows[0] as pg.QueryResultRow), author_owner: row.author_owner };
  await docChanged(unit, view.sight.workspaceId, saved);
  return saved;
}

export async function createDoc(feed: Feed, workspaceId: string, actor: Actor, wanted: Record<string, unknown>): Promise<Record<string, unknown>> {
  return writing(feed, workspaceId, actor, async (unit, view) => {
    const title = wanted["title"] === undefined ? "" : titleOf(wanted["title"]);
    const content = wanted["content"] === undefined ? "" : fitting(string(wanted["content"], "content"), "");
    const message = messageOf(wanted["message"]);
    const place = await placeFor(unit.db, view, refOf(wanted["folderId"], "folderId"), visibilityOf(wanted["visibility"]));
    const by = authorOf(actor);
    const number = (await unit.db.query("UPDATE workspaces SET doc_seq = doc_seq + 1 WHERE id = $1 RETURNING doc_seq", [workspaceId])).rows[0].doc_seq;
    const id = newId("doc");
    const now = Date.now();
    await unit.db.query(
      "INSERT INTO docs (id, workspace_id, number, folder_id, title, content, visibility, owner_id, created_by_type, created_by_id, created_at, updated_by_type, updated_by_id, updated_at) " +
        "VALUES ($1, $2, $3, $4, '', '', $5, $6, $7, $8, $9, $7, $8, $9)",
      [id, workspaceId, number, place.folderId, place.visibility, place.ownerId, by.type, by.id, now],
    );
    const made = await heldDoc(unit.db, view, id);
    return docOf(view, await writeContent(unit, view, made, { title, content }, { action: "create", message }), true);
  });
}

const current = (row: pg.QueryResultRow): Record<string, unknown> => ({
  revision: row.revision,
  title: row.title,
  content: row.content,
  updatedBy: { type: row.updated_by_type, id: row.updated_by_id },
  updatedAt: Number(row.updated_at),
});

async function save(unit: Unit, view: DocView, row: pg.QueryResultRow, next: { title: string; content: string }, how: Saving): Promise<Record<string, unknown>> {
  if (next.title === row.title && next.content === row.content) return docOf(view, row, true);
  return docOf(view, await writeContent(unit, view, row, next, how), true);
}

export async function updateDoc(feed: Feed, workspaceId: string, actor: Actor, docId: string, wanted: Record<string, unknown>): Promise<Record<string, unknown>> {
  return writing(feed, workspaceId, actor, async (unit, view) => {
    const row = await heldDoc(unit.db, view, docId);
    const base = wanted["baseRevision"];
    if (typeof base !== "number" || !Number.isSafeInteger(base) || base < 1) throw badRequest("baseRevision is required");
    const restore = wanted["restore"];
    if (restore !== undefined && (typeof restore !== "number" || !Number.isSafeInteger(restore))) throw badRequest("restore is a version's number");
    if (restore !== undefined && (wanted["title"] !== undefined || wanted["content"] !== undefined)) throw badRequest("restore is sent without title and content");
    const title = wanted["title"] === undefined ? row.title : titleOf(wanted["title"]);
    const content = wanted["content"] === undefined ? row.content : string(wanted["content"], "content");
    const message = messageOf(wanted["message"]);
    if (base !== row.revision) throw new Refusal(409, "revision_conflict", "the document has changed since it was read", { current: current(row) });
    if (restore === undefined) return save(unit, view, row, { title, content: fitting(content, row.content) }, { action: "edit", message });
    const old = restore < 1 || restore > row.versions ? undefined : (await unit.db.query("SELECT title, content FROM doc_versions WHERE doc_id = $1 AND number = $2", [docId, restore])).rows[0];
    if (old === undefined) throw new Refusal(400, "no_such_version", "the document has no such version");
    return save(unit, view, row, { title: old.title, content: fitting(old.content, row.content) }, { action: "restore", message, from: restore });
  });
}

interface Edit {
  old: string;
  new: string;
  all: boolean;
}

function editsOf(value: unknown): Edit[] {
  const bad = badRequest(`edits must be 1 to ${EDITS_MAX} of {old, new, all?}`);
  if (!Array.isArray(value) || value.length < 1 || value.length > EDITS_MAX) throw bad;
  return value.map((one: unknown) => {
    const read = (typeof one === "object" && one !== null ? one : {}) as Record<string, unknown>;
    if (typeof read["old"] !== "string" || typeof read["new"] !== "string" || (read["all"] !== undefined && typeof read["all"] !== "boolean")) throw bad;
    return { old: clean(read["old"]), new: clean(read["new"]), all: read["all"] === true };
  });
}

export async function editDoc(feed: Feed, workspaceId: string, actor: Actor, docId: string, wanted: Record<string, unknown>): Promise<Record<string, unknown>> {
  return writing(feed, workspaceId, actor, async (unit, view) => {
    const row = await heldDoc(unit.db, view, docId);
    const edits = editsOf(wanted["edits"]);
    const message = messageOf(wanted["message"]);
    let content = row.content as string;
    for (const [index, edit] of edits.entries()) {
      const pieces = edit.old === "" ? [] : content.split(edit.old);
      const matches = Math.max(0, pieces.length - 1);
      const reason = edit.old === "" ? "empty" : matches === 0 ? "not_found" : matches > 1 && !edit.all ? "ambiguous" : null;
      if (reason !== null) {
        const failure = { reason, index, ...(reason === "empty" ? {} : { matches }) };
        throw new Refusal(409, "doc_edit_failed", "an edit does not fit the document's text", { failure, current: current(row) });
      }
      // Judged before it is made: one "replace all" could ask for more than there is memory for.
      const units = content.length + matches * (edit.new.length - edit.old.length);
      if (units > 8 * CONTENT_MAX) throw tooLong(CONTENT_MAX, units);
      content = pieces.join(edit.new);
    }
    return save(unit, view, row, { title: row.title, content: fitting(content, row.content) }, { action: "edit", message });
  });
}

export function scopeAsked(value: string | undefined, actor: Actor): Scoped {
  if (value === undefined) return actor.run === null ? "all" : "workspace";
  if (value !== "all" && value !== "workspace" && value !== "private") throw badRequest("scope is all, workspace or private");
  return value;
}

export function scoped(view: DocView, params: unknown[], alias: string, scope: Scoped): string {
  const seen = visible(view, params, alias);
  return scope === "all" ? seen : `${seen} AND ${alias}.visibility = $${params.push(scope)}`;
}

const ORDER = (alias: string, name: string): string => `ORDER BY ${alias}.position NULLS LAST, lower(${alias}.${name}), ${alias}.created_at, ${alias}.id`;

export async function listDocs(pool: pg.Pool, workspaceId: string, actor: Actor, asked: string | undefined): Promise<{ folders: unknown[]; docs: unknown[] }> {
  return transaction(
    pool,
    async (db) => {
      const view = await docView(db, workspaceId, actor);
      const scope = scopeAsked(asked, actor);
      const folderParams: unknown[] = [workspaceId];
      const folders = await db.query(
        `SELECT f.*, h.owner_id AS author_owner FROM doc_folders f ${AUTHOR("f")} WHERE f.workspace_id = $1 AND ${scoped(view, folderParams, "f", scope)} ${ORDER("f", "name")}`,
        folderParams,
      );
      const params: unknown[] = [workspaceId];
      const docs = await db.query(`SELECT ${FIELDS}, h.owner_id AS author_owner FROM docs d ${AUTHOR("d")} WHERE d.workspace_id = $1 AND ${scoped(view, params, "d", scope)} ${ORDER("d", "title")}`, params);
      return { folders: folders.rows.map((row) => folderOf(view, row)), docs: docs.rows.map((row) => docOf(view, row)) };
    },
    reading,
  );
}

export async function readDoc(pool: pg.Pool, workspaceId: string, actor: Actor, docId: string): Promise<Record<string, unknown>> {
  return transaction(
    pool,
    async (db) => {
      const view = await docView(db, workspaceId, actor);
      return docOf(view, await heldDoc(db, view, docId), true);
    },
    reading,
  );
}

async function versionsOf(db: pg.PoolClient, view: DocView, rows: pg.QueryResultRow[], content: boolean): Promise<Record<string, unknown>[]> {
  const tasks = rows.map((row) => row.task_id as string | null).filter((id) => id !== null);
  const found = tasks.length === 0 ? [] : (await db.query("SELECT id, project_id FROM tasks WHERE id = ANY($1)", [tasks])).rows;
  const seesTask = taskSeer(view.sight, tasks.length === 0 ? new Set<string>() : await visibleProjects(db, view.sight));
  const shown = new Set(found.filter((task) => seesTask(task.project_id)).map((task) => task.id as string));
  return rows.map((row) => ({
    number: row.number,
    title: row.title,
    by: { type: row.by_type, id: row.by_id },
    contributors: row.contributors,
    message: row.message === "" ? null : row.message,
    action: row.action,
    from: row.from_number,
    runId: row.run_id,
    taskId: shown.has(row.task_id) ? row.task_id : null,
    threadId: row.thread_id,
    threadQuote: row.thread_quote,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    ...(content ? { content: row.content } : {}),
  }));
}

const VERSION = "number, title, by_type, by_id, contributors, message, action, from_number, run_id, task_id, thread_id, thread_quote, created_at, updated_at";

export async function listVersions(pool: pg.Pool, workspaceId: string, actor: Actor, docId: string): Promise<{ versions: unknown[] }> {
  return transaction(
    pool,
    async (db) => {
      const view = await docView(db, workspaceId, actor);
      await heldDoc(db, view, docId);
      const { rows } = await db.query(`SELECT ${VERSION} FROM doc_versions WHERE doc_id = $1 ORDER BY number DESC LIMIT ${VERSIONS_MAX}`, [docId]);
      return { versions: await versionsOf(db, view, rows, false) };
    },
    reading,
  );
}

export async function readVersion(pool: pg.Pool, workspaceId: string, actor: Actor, docId: string, number: string): Promise<Record<string, unknown>> {
  return transaction(
    pool,
    async (db) => {
      const view = await docView(db, workspaceId, actor);
      await heldDoc(db, view, docId);
      const found = /^\d{1,9}$/.test(number) ? (await db.query(`SELECT ${VERSION}, content FROM doc_versions WHERE doc_id = $1 AND number = $2`, [docId, Number(number)])).rows : [];
      if (found.length === 0) throw new Refusal(404, "not_found", "not found");
      return (await versionsOf(db, view, found, true))[0] as Record<string, unknown>;
    },
    reading,
  );
}

const BELOW = "WITH RECURSIVE below(id) AS (SELECT $1::text UNION SELECT f.id FROM below b JOIN doc_folders f ON f.parent_id = b.id)";

const cycle = (): Refusal => new Refusal(400, "folder_cycle", "a folder cannot be put inside itself");

/** Where a moved item lands: its visibility changes only when the move names it. */
async function landing(db: pg.PoolClient, view: DocView, row: pg.QueryResultRow, folderId: string | null, sent: Visibility | null): Promise<{ visibility: Visibility; ownerId: string | null }> {
  const folder = await target(db, view, folderId);
  if (folder !== null && sent !== null && sent !== folder.visibility) throw mismatch();
  if (folder !== null && sent === null && folder.visibility !== row.visibility) throw new Refusal(400, "visibility_change_required", "say which visibility it takes");
  const visibility: Visibility = folder?.visibility ?? sent ?? row.visibility;
  if (visibility === row.visibility) return { visibility, ownerId: row.owner_id };
  if (view.actor.run !== null) throw forbidden(view);
  return { visibility, ownerId: visibility === "private" ? view.userId : null };
}

export async function moveDoc(feed: Feed, workspaceId: string, actor: Actor, docId: string, wanted: Record<string, unknown>, tell: Tell): Promise<Record<string, unknown>> {
  return writing(feed, workspaceId, actor, async (unit, view) => {
    const row = await heldDoc(unit.db, view, docId);
    const folderId = refOf(wanted["folderId"], "folderId");
    const to = await landing(unit.db, view, row, folderId, visibilityOf(wanted["visibility"]));
    const turned = to.visibility !== row.visibility;
    if (turned && !(to.visibility === "private" ? mayOf(view, row).take : mayOf(view, row).publish)) throw forbidden(view);
    const { rows } = await unit.db.query("UPDATE docs SET folder_id = $2, visibility = $3, owner_id = $4, position = NULL WHERE id = $1 RETURNING *", [docId, folderId, to.visibility, to.ownerId]);
    const moved = { ...(rows[0] as pg.QueryResultRow), author_owner: row.author_owner };
    if (turned) {
      await unit.emit(workspaceId, "doc.changed", { id: docId, revision: row.revision });
      if (to.visibility === "private") await cancelDocRuns(unit, workspaceId, [docId], view.userId, tell);
    } else await docChanged(unit, workspaceId, moved);
    return docOf(view, moved, true);
  });
}

export async function moveFolder(feed: Feed, workspaceId: string, actor: Actor, folderId: string, wanted: Record<string, unknown>, tell: Tell): Promise<Record<string, unknown>> {
  return writing(feed, workspaceId, actor, async (unit, view) => {
    const row = await heldFolder(unit.db, view, folderId);
    const parentId = refOf(wanted["parentId"], "parentId");
    const to = await landing(unit.db, view, row, parentId, visibilityOf(wanted["visibility"]));
    if (parentId !== null && (await unit.db.query(`${BELOW} SELECT 1 FROM below WHERE id = $2`, [folderId, parentId])).rowCount !== 0) throw cycle();
    const turned = to.visibility !== row.visibility;
    let docs: string[] = [];
    if (turned) {
      const folders = await unit.db.query(`${BELOW} SELECT f.*, h.owner_id AS author_owner FROM doc_folders f ${AUTHOR("f")} WHERE f.id IN (SELECT id FROM below)`, [folderId]);
      const inside = await unit.db.query(
        `${BELOW} SELECT d.id, d.visibility, d.owner_id, d.created_by_type, d.created_by_id, h.owner_id AS author_owner FROM docs d ${AUTHOR("d")} WHERE d.folder_id IN (SELECT id FROM below)`,
        [folderId],
      );
      // All or nothing: every item inside is asked about.
      const may = (item: pg.QueryResultRow): boolean => (to.visibility === "private" ? mayTake(view, item) : item.owner_id === view.userId);
      if (![...folders.rows, ...inside.rows].every(may)) throw forbidden(view);
      docs = inside.rows.map((one) => one.id as string);
      await unit.db.query("UPDATE doc_folders SET visibility = $2, owner_id = $3 WHERE id = ANY($1)", [folders.rows.map((one) => one.id), to.visibility, to.ownerId]);
      await unit.db.query("UPDATE docs SET visibility = $2, owner_id = $3 WHERE id = ANY($1)", [docs, to.visibility, to.ownerId]);
    }
    const { rows } = await unit.db.query("UPDATE doc_folders SET parent_id = $2, position = NULL WHERE id = $1 RETURNING *", [folderId, parentId]);
    const moved = { ...(rows[0] as pg.QueryResultRow), author_owner: row.author_owner };
    if (turned) {
      await unit.emit(workspaceId, "docs.tree", {});
      const changed = await unit.db.query("SELECT id, revision FROM docs WHERE id = ANY($1)", [docs]);
      await unit.emitAll(workspaceId, "doc.changed", changed.rows.map((one) => ({ id: one.id, revision: one.revision })), {});
      if (to.visibility === "private") await cancelDocRuns(unit, workspaceId, docs, view.userId, tell);
    } else await treeChanged(unit, workspaceId, moved as never);
    return folderOf(view, moved);
  });
}

export async function reorder(feed: Feed, workspaceId: string, actor: Actor, wanted: Record<string, unknown>): Promise<void> {
  await writing(feed, workspaceId, actor, async (unit, view) => {
    const kind = wanted["kind"];
    if (kind !== "doc" && kind !== "folder") throw badRequest("kind is doc or folder");
    const ids = wanted["ids"];
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > REORDER_MAX || !ids.every((one) => typeof one === "string" && /^\w{1,100}$/.test(one)) || new Set(ids).size !== ids.length) {
      throw badRequest(`ids must be 1 to ${REORDER_MAX} different ids`);
    }
    const parentId = refOf(wanted["parentId"], "parentId");
    const sent = visibilityOf(wanted["visibility"]);
    const parent = await target(unit.db, view, parentId);
    const visibility: Visibility = parent?.visibility ?? sent ?? "workspace";
    const changeRequired = new Refusal(400, "visibility_change_required", "an order does not change visibility");
    if (sent !== null && sent !== visibility) throw changeRequired;
    const [table, column] = kind === "doc" ? ["docs", "folder_id"] : ["doc_folders", "parent_id"];
    const params: unknown[] = [workspaceId, ids];
    const found = await unit.db.query(`SELECT t.id, t.visibility FROM ${table} t WHERE t.workspace_id = $1 AND t.id = ANY($2) AND ${visible(view, params, "t")}`, params);
    if (found.rows.length !== ids.length) throw new Refusal(404, "not_found", "not found");
    if (found.rows.some((row) => row.visibility !== visibility)) throw changeRequired;
    if (kind === "folder" && parentId !== null) {
      const above = await unit.db.query(
        "WITH RECURSIVE above(id) AS (SELECT $1::text UNION SELECT f.parent_id FROM above a JOIN doc_folders f ON f.id = a.id WHERE f.parent_id IS NOT NULL) SELECT 1 FROM above WHERE id = ANY($2)",
        [parentId, ids],
      );
      if (above.rowCount !== 0) throw cycle();
    }
    const ownerId = visibility === "private" ? view.userId : null;
    const touched = kind === "folder" ? `, updated_at = ${Date.now()}` : "";
    // The neighbours placed by hand and not named come after those that are.
    await unit.db.query(
      `UPDATE ${table} t SET position = $5 + n.place${touched} FROM (SELECT id, row_number() OVER (ORDER BY position, id) AS place FROM ${table} ` +
        `WHERE workspace_id = $1 AND ${column} IS NOT DISTINCT FROM $2 AND visibility = $3 AND owner_id IS NOT DISTINCT FROM $4 AND position IS NOT NULL AND NOT id = ANY($6)) n WHERE t.id = n.id`,
      [workspaceId, parentId, visibility, ownerId, ids.length, ids],
    );
    await unit.db.query(`UPDATE ${table} t SET ${column} = $2, position = u.place${touched} FROM unnest($1::text[]) WITH ORDINALITY u(id, place) WHERE t.id = u.id`, [ids, parentId]);
    await treeChanged(unit, workspaceId, { visibility, owner_id: ownerId });
  });
}

function nameOf(value: unknown): string {
  const read = string(value, "name").trim();
  if (read === "" || longerThan(read, NAME_MAX)) throw badRequest(`name must be 1 to ${NAME_MAX} characters`);
  return read;
}

export async function createFolder(feed: Feed, workspaceId: string, actor: Actor, wanted: Record<string, unknown>): Promise<Record<string, unknown>> {
  return writing(feed, workspaceId, actor, async (unit, view) => {
    const name = nameOf(wanted["name"]);
    const place = await placeFor(unit.db, view, refOf(wanted["parentId"], "parentId"), visibilityOf(wanted["visibility"]));
    const by = authorOf(actor);
    const id = newId("fld");
    await unit.db.query(
      "INSERT INTO doc_folders (id, workspace_id, parent_id, name, visibility, owner_id, created_by_type, created_by_id, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)",
      [id, workspaceId, place.folderId, name, place.visibility, place.ownerId, by.type, by.id, Date.now()],
    );
    const row = await heldFolder(unit.db, view, id);
    await treeChanged(unit, workspaceId, row as never);
    return folderOf(view, row);
  });
}

export async function renameFolder(feed: Feed, workspaceId: string, actor: Actor, folderId: string, wanted: Record<string, unknown>): Promise<Record<string, unknown>> {
  return writing(feed, workspaceId, actor, async (unit, view) => {
    const row = await heldFolder(unit.db, view, folderId);
    const name = nameOf(wanted["name"]);
    if (name === row.name) return folderOf(view, row);
    await unit.db.query("UPDATE doc_folders SET name = $2, updated_at = $3 WHERE id = $1", [folderId, name, Date.now()]);
    await treeChanged(unit, workspaceId, row as never);
    return folderOf(view, await heldFolder(unit.db, view, folderId));
  });
}

export async function deleteFolder(feed: Feed, workspaceId: string, actor: Actor, folderId: string): Promise<void> {
  await writing(feed, workspaceId, actor, async (unit, view) => {
    const row = await heldFolder(unit.db, view, folderId);
    if (!mayOf(view, row).delete) throw forbidden(view);
    const inside = await unit.db.query("SELECT 1 FROM docs WHERE folder_id = $1 UNION ALL SELECT 1 FROM doc_folders WHERE parent_id = $1 LIMIT 1", [folderId]);
    if (inside.rowCount !== 0) throw new Refusal(409, "folder_not_empty", "only an empty folder is deleted");
    await unit.db.query("DELETE FROM doc_folders WHERE id = $1", [folderId]);
    await treeChanged(unit, workspaceId, row as never);
  });
}

export async function deleteDoc(feed: Feed, workspaceId: string, actor: Actor, docId: string, tell: Tell): Promise<void> {
  await writing(feed, workspaceId, actor, async (unit, view) => {
    const row = await heldDoc(unit.db, view, docId);
    if (!mayOf(view, row).delete) throw forbidden(view);
    await eraseDocs(unit, workspaceId, [row], tell);
  });
}
