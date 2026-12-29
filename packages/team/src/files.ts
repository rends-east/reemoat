import type { IncomingMessage } from "node:http";
import { happened } from "./wakeevents.js";
import type pg from "pg";
import { actorSight, authorOf, enterActor, type Actor } from "./actor.js";
import { transaction } from "./db.js";
import { seesDocFile } from "./docsight.js";
import type { Feed, Unit } from "./feed.js";
import { lookAt } from "./filetype.js";
import { requireRoom } from "./limits.js";
import { badRequest, clean, newId, notFound, Refusal } from "./refusal.js";
import { guest, need, type Sight } from "./sight.js";
import type { Store } from "./store.js";
import { heldTask } from "./tasks.js";
import { announceComment, announceTask, commentRow } from "./thread.js";

/** A workspace's files: taking them in, who reads them, and what takes them away. */

export const FILE_MAX = 100 * 1024 * 1024;
const NAME_MAX = 255;
const STALE_MS = 24 * 60 * 60_000;

export interface TeamFile {
  id: string;
  name: string;
  size: number;
  type: string;
  width: number | null;
  height: number | null;
  taskId: string | null;
  commentId: string | null;
  by: { type: "person" | "agent"; id: string };
  createdAt: number;
}

export function fileOf(row: pg.QueryResultRow): TeamFile {
  return {
    id: row.id,
    name: row.name,
    size: Number(row.size),
    type: row.type,
    width: row.width,
    height: row.height,
    taskId: row.task_id,
    commentId: row.comment_id,
    by: { type: row.by_type, id: row.by_id },
    createdAt: Number(row.created_at),
  };
}

export function requireStore(store: Store | null): Store {
  if (store === null) throw new Refusal(503, "files_not_configured", "this server keeps no files");
  return store;
}

/** The last part of what was sent, without control characters. */
export function fileName(sent: string): string {
  const last = clean(sent).split(/[/\\]/).at(-1) ?? "";
  const read = [...last.replace(/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu, "")].slice(0, NAME_MAX).join("").trim();
  return read === "" || read === "." || read === ".." ? "file" : read;
}

const tooLarge = (): Refusal => new Refusal(413, "file_too_large", "a file is at most 100 MiB");

/** The request's bytes as they come, refused past the limit; the rest of a refused body is read and dropped. */
async function* bytesOf(incoming: IncomingMessage): AsyncGenerator<Buffer> {
  let size = 0;
  try {
    for await (const chunk of incoming.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > FILE_MAX) throw tooLarge();
      yield chunk;
    }
  } catch (error) {
    if (error instanceof Refusal) throw error;
    throw badRequest("the upload broke off");
  }
  if (!incoming.complete) throw badRequest("the upload broke off");
  if (size === 0) throw badRequest("a file is not empty");
}

async function peek(store: Store, id: string, at: number, length: number): Promise<Buffer> {
  const stream = await store.read(id, { start: at, end: at + length - 1 });
  if (stream === null) return Buffer.alloc(0);
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

/** The bytes are kept first; a row that cannot be made takes them away again. */
export async function upload(feed: Feed, pool: pg.Pool, store: Store, workspaceId: string, actor: Actor, name: string, incoming: IncomingMessage, answer = false, kept = false): Promise<TeamFile> {
  try {
    const sight = await transaction(pool, (db) => actorSight(db, workspaceId, actor));
    if (kept) need(sight, "owner", "admin", "member");
    if (actor.run?.group === true && !answer) throw new Refusal(403, "run_forbidden", "an agent may not do this");
    if (kept && answer) throw badRequest("a file is a document's or an answer's");
    // A file that goes with a chat's answer.
    const turn = answer ? actor.run : null;
    if (answer && turn?.chatId == null) throw badRequest("only a chat's agent sends a file with its answer");
    if (Number(incoming.headers["content-length"] ?? 0) > FILE_MAX) throw tooLarge();
    await requireRoom(pool, sight.workspaceId, Number(incoming.headers["content-length"] ?? 0));
    const id = newId("f");
    const size = await store.put(id, bytesOf(incoming));
    try {
      const look = await lookAt((at, length) => peek(store, id, at, length), name);
      const who = authorOf(actor);
      return await feed.write(async (unit) => {
        await enterActor(unit, workspaceId, actor);
        await requireRoom(unit.db, workspaceId, size);
        const { rows } = await unit.db.query(
          "INSERT INTO files (id, workspace_id, name, size, type, width, height, by_type, by_id, created_at, chat_id, run_id, kept) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *",
          [id, workspaceId, name, size, look.type, look.width, look.height, who.type, who.id, Date.now(), turn?.chatId ?? null, turn?.id ?? null, kept],
        );
        return fileOf(rows[0]);
      });
    } catch (error) {
      await store.remove(id);
      throw error;
    }
  } finally {
    // Whatever was not read is let go of, so the answer can be read.
    incoming.resume();
  }
}

/** Gives `ids`, the writer's own free drafts or what the comment already has, to a task or one of its comments. */
export async function attach(db: pg.PoolClient, workspaceId: string, by: { type: string; id: string }, ids: string[], taskId: string, commentId: string | null): Promise<void> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return;
  const { rowCount } = await db.query(
    "UPDATE files SET task_id = $5, comment_id = $6 WHERE id = ANY($1) AND workspace_id = $2 AND by_type = $3 AND by_id = $4 " +
      "AND chat_id IS NULL AND NOT kept AND (task_id IS NULL OR ($6::text IS NOT NULL AND comment_id = $6))",
    [wanted, workspaceId, by.type, by.id, taskId, commentId],
  );
  if (rowCount !== wanted.length) throw new Refusal(409, "file_taken", "only your own files that are not attached elsewhere can be attached");
}

/** Takes rows out in the transaction; the bytes go once it is in. */
export async function discard(unit: Unit, store: Store | null, condition: string, params: unknown[]): Promise<number> {
  const { rows } = await unit.db.query(`DELETE FROM files WHERE ${condition} RETURNING id`, params);
  // Bytes that would not go are left to the sweep.
  if (store !== null && rows.length > 0) unit.after(() => void Promise.all(rows.map((row) => store.remove(row.id).catch(() => {}))));
  return rows.length;
}

/** The file, if `actor` may read it: whoever sees its task, or for a draft who sent it. */
export async function heldFile(db: pg.PoolClient, sight: Sight, actor: Actor, fileId: string): Promise<pg.QueryResultRow> {
  const row = (await db.query("SELECT * FROM files WHERE id = $1 AND workspace_id = $2", [fileId, sight.workspaceId])).rows[0];
  if (row === undefined) throw notFound();
  if (actor.run?.group === true && row.chat_id !== actor.run.chatId) throw new Refusal(403, "run_forbidden", "an agent may not do this");
  if (row.kept) {
    // A document's file: its sender's, and otherwise by the documents that hold it; never another's to a guest.
    const who = authorOf(actor);
    if ((row.by_type !== who.type || row.by_id !== who.id) && (guest(sight) || !(await seesDocFile(db, sight, actor, fileId)))) throw notFound();
  } else if (row.chat_id !== null) {
    // Its chat's person, and the agent of one of that chat's runs.
    const chat = await db.query("SELECT 1 FROM chats WHERE id = $1 AND user_id = $2", [row.chat_id, sight.userId]);
    if (guest(sight) || (actor.run === null ? chat.rowCount === 0 : actor.run.chatId !== row.chat_id)) throw notFound();
  } else if (row.task_id !== null) await heldTask(db, sight, row.task_id);
  else {
    const who = authorOf(actor);
    if (row.by_type !== who.type || row.by_id !== who.id) throw notFound();
  }
  return row;
}

const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";

export async function readFileRow(pool: pg.Pool, workspaceId: string, actor: Actor, fileId: string): Promise<TeamFile> {
  return transaction(pool, async (db) => fileOf(await heldFile(db, await actorSight(db, workspaceId, actor), actor, fileId)), reading);
}

export async function taskFiles(pool: pg.Pool, workspaceId: string, actor: Actor, taskId: string): Promise<TeamFile[]> {
  return transaction(
    pool,
    async (db) => {
      await heldTask(db, await actorSight(db, workspaceId, actor), taskId);
      return (await db.query("SELECT * FROM files WHERE task_id = $1 ORDER BY ord", [taskId])).rows.map(fileOf);
    },
    reading,
  );
}

export async function attachToTask(feed: Feed, workspaceId: string, actor: Actor, taskId: string, ids: string[]): Promise<TeamFile[]> {
  return feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    await heldTask(unit.db, sight, taskId);
    need(sight, "owner", "admin", "member");
    await attach(unit.db, workspaceId, authorOf(actor), ids, taskId, null);
    if (ids.length > 0) {
      await unit.db.query("UPDATE tasks SET updated_at = $2 WHERE id = $1", [taskId, Date.now()]);
      await announceTask(unit, workspaceId, taskId);
    }
    for (const id of ids) happened(unit, { workspaceId, taskId, actor: authorOf(actor), runId: actor.run?.id ?? null, kind: "file.added", ref: id });
    const { rows } = await unit.db.query("SELECT * FROM files WHERE id = ANY($1) ORDER BY ord", [ids]);
    return rows.map(fileOf);
  });
}

export async function deleteFile(feed: Feed, store: Store, workspaceId: string, actor: Actor, fileId: string): Promise<void> {
  await feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    const row = await heldFile(unit.db, sight, actor, fileId);
    // A chat's files go with its messages and drafts.
    if (row.chat_id !== null) throw new Refusal(409, "file_taken", "that file belongs to a chat");
    if (guest(sight) && !row.kept) need(sight, "owner");
    if (row.by_type !== "person" || row.by_id !== actor.userId) need(sight, "owner", "admin");
    await discard(unit, store, "id = $1", [fileId]);
    if (row.task_id === null) return;
    happened(unit, { workspaceId, taskId: row.task_id, actor: authorOf(actor), runId: actor.run?.id ?? null, kind: "file.removed", ref: fileId });
    const comment = row.comment_id === null ? undefined : await commentRow(unit.db, row.comment_id);
    if (comment !== undefined) await announceComment(unit, comment, "comment.changed");
    else await announceTask(unit, workspaceId, row.task_id);
  });
}

/** Drafts nobody attached, and bytes with no row, once a day old. */
export async function sweep(pool: pg.Pool, store: Store): Promise<void> {
  const before = Date.now() - STALE_MS;
  const drafts = await pool.query("DELETE FROM files WHERE task_id IS NULL AND chat_id IS NULL AND NOT kept AND created_at < $1 RETURNING id", [before]);
  for (const row of drafts.rows) await store.remove(row.id);
  const old = (await store.list()).filter((one) => one.at < before);
  if (old.length === 0) return;
  const held = await pool.query("SELECT id FROM files WHERE id = ANY($1)", [old.map((one) => one.id)]);
  const kept = new Set(held.rows.map((row) => row.id as string));
  for (const one of old) if (!kept.has(one.id)) await store.remove(one.id);
}
