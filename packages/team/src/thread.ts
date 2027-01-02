import type pg from "pg";
import { causeOf, happened } from "./wakeevents.js";
import type { Unit } from "./feed.js";
import { viaOf } from "./actor.js";
import { attach, fileOf, type TeamFile } from "./files.js";
import type { Mention } from "./mentions.js";
import { commented } from "./notify.js";
import { newId } from "./refusal.js";
import { emitTask, loadTask } from "./tasks.js";

import { reactionsOf, type Reaction } from "./reactions.js";
import { readQuestion, type Question } from "@reemoat/protocol";

export interface SystemLine {
  code: string;
  runId?: string;
  targets?: string[];
  detail?: unknown;
  reason?: string;
  by?: { type: "person"; id: string };
}

export interface Waiting {
  for: { personId: string; answeredAt: number | null }[];
  agentIds: string[];
}

export interface Comment {
  id: string;
  taskId: string;
  parentId: string | null;
  author: { type: "person" | "agent" | "system"; id: string };
  kind: string;
  text: string;
  mentions: { type: string; id: string }[];
  runId: string | null;
  revision: number;
  createdAt: number;
  editedAt: number | null;
  resolved: { at: number; by: string } | null;
  pinned: { at: number; by: string } | null;
  deleted: boolean;
  system: SystemLine | null;
  files: TeamFile[];
  reactions: Reaction[];
  subtaskIds: string[];
  waiting: Waiting | null;
  question?: Question;
  via?: { client: string };
}

function commentOf(row: pg.QueryResultRow, files: TeamFile[], reactions: Reaction[], subtaskIds: string[], waiting: Waiting | null): Comment {
  return {
    id: row.id,
    taskId: row.task_id,
    parentId: row.parent_id,
    author: { type: row.author_type, id: row.author_id },
    kind: row.kind,
    text: row.text,
    mentions: (row.mentions as Mention[]).map(({ type, id }) => ({ type, id })),
    runId: row.run_id,
    revision: row.revision,
    createdAt: Number(row.created_at),
    editedAt: row.edited_at === null ? null : Number(row.edited_at),
    resolved: row.resolved_at === null ? null : { at: Number(row.resolved_at), by: row.resolved_by },
    pinned: row.pinned_at === null ? null : { at: Number(row.pinned_at), by: row.pinned_by },
    deleted: row.deleted,
    system: row.system,
    files,
    reactions,
    subtaskIds,
    waiting,
    ...(row.question == null ? {} : { question: readQuestion(row.question) as Question }),
    ...(row.via == null ? {} : { via: { client: row.via as string } }),
  };
}

export async function commentsOf(db: pg.PoolClient, rows: pg.QueryResultRow[]): Promise<Comment[]> {
  const found = await db.query("SELECT * FROM files WHERE comment_id = ANY($1) ORDER BY ord", [rows.map((row) => row.id)]);
  const files = found.rows.map(fileOf);
  const ids = rows.map((row) => row.id as string);
  const reactions = await reactionsOf(db, "comment_id", ids);
  const made = (await db.query("SELECT id, from_comment FROM tasks WHERE from_comment = ANY($1) ORDER BY number", [ids])).rows;
  const waits = await waitingOn(db, ids);
  return rows.map((row) =>
    commentOf(row, files.filter((file) => file.commentId === row.id), reactions.get(row.id) ?? [], made.filter((one) => one.from_comment === row.id).map((one) => one.id as string), waits.get(row.id) ?? null),
  );
}

async function waitingOn(db: pg.PoolClient, ids: string[]): Promise<Map<string, Waiting>> {
  const { rows } = await db.query("SELECT w.comment_id, w.held, p.person_id, p.answered_at FROM waits w JOIN wait_people p ON p.comment_id = w.comment_id WHERE w.comment_id = ANY($1) ORDER BY p.place", [ids]);
  const found = new Map<string, Waiting>();
  for (const row of rows) {
    let held = found.get(row.comment_id);
    if (held === undefined) found.set(row.comment_id, (held = { for: [], agentIds: (row.held as { agentId: string }[]).map((one) => one.agentId) }));
    held.for.push({ personId: row.person_id, answeredAt: row.answered_at === null ? null : Number(row.answered_at) });
  }
  return found;
}

export const fullComment = async (db: pg.PoolClient, row: pg.QueryResultRow): Promise<Comment> => (await commentsOf(db, [row]))[0] as Comment;

export async function commentRow(db: pg.PoolClient, id: string): Promise<pg.QueryResultRow | undefined> {
  return (await db.query("SELECT * FROM comments WHERE id = $1", [id])).rows[0];
}

export async function projectOf(db: pg.PoolClient, taskId: string): Promise<string | null> {
  return (await db.query("SELECT project_id FROM tasks WHERE id = $1", [taskId])).rows[0]?.project_id ?? null;
}

export async function announceComment(unit: Unit, row: pg.QueryResultRow, kind: "comment.created" | "comment.changed" | "comment.deleted"): Promise<void> {
  const data = kind === "comment.deleted" ? { id: row.id, taskId: row.task_id } : await fullComment(unit.db, row);
  await unit.emit(row.workspace_id, kind, data, { project: await projectOf(unit.db, row.task_id) });
}

export async function announceTask(unit: Unit, workspaceId: string, taskId: string): Promise<void> {
  await emitTask(unit, workspaceId, "task.changed", await loadTask(unit.db, taskId));
}

export interface NewComment {
  taskId: string;
  parent: pg.QueryResultRow | null;
  author: Comment["author"];
  kind: string;
  text: string;
  mentions: Mention[];
  runId?: string | null;
  system?: SystemLine | null;
  fileIds?: string[];
  question?: Question;
}

export async function writeComment(unit: Unit, workspaceId: string, wanted: NewComment): Promise<pg.QueryResultRow> {
  const id = newId("c");
  const now = Date.now();
  const top = wanted.parent === null ? id : (wanted.parent.top_id as string);
  const { rows } = await unit.db.query(
    "INSERT INTO comments (id, workspace_id, task_id, parent_id, top_id, author_type, author_id, kind, text, mentions, run_id, created_at, system, via, question) " +
      "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING *",
    [
      id,
      workspaceId,
      wanted.taskId,
      wanted.parent?.id ?? null,
      top,
      wanted.author.type,
      wanted.author.id,
      wanted.kind,
      wanted.text,
      JSON.stringify(wanted.mentions),
      wanted.runId ?? null,
      now,
      wanted.system === undefined || wanted.system === null ? null : JSON.stringify(wanted.system),
      viaOf(unit, wanted.author),
      wanted.question === undefined ? null : JSON.stringify(wanted.question),
    ],
  );
  const row = rows[0] as pg.QueryResultRow;
  await attach(unit.db, workspaceId, wanted.author, wanted.fileIds ?? [], wanted.taskId, id);
  await unit.db.query("UPDATE tasks SET updated_at = $2 WHERE id = $1", [wanted.taskId, now]);
  await announceComment(unit, row, "comment.created");
  if (wanted.system == null) {
    const by = { workspaceId, taskId: wanted.taskId, actor: wanted.author, runId: wanted.author.type === "agent" ? (wanted.runId ?? causeOf(unit)) : null };
    happened(unit, { ...by, kind: "comment.created", ref: id });
    for (const file of wanted.fileIds ?? []) happened(unit, { ...by, kind: "file.added", ref: file });
  }
  if (wanted.parent !== null && wanted.system == null) {
    const reopened = await unit.db.query("UPDATE comments SET resolved_at = NULL, resolved_by = NULL WHERE id = $1 AND resolved_at IS NOT NULL RETURNING *", [top]);
    if (reopened.rows[0] !== undefined) await announceComment(unit, reopened.rows[0], "comment.changed");
  }
  await announceTask(unit, workspaceId, wanted.taskId);
  await commented(unit, row);
  return row;
}

export function systemLine(unit: Unit, workspaceId: string, taskId: string, parent: pg.QueryResultRow | null, text: string, system: SystemLine): Promise<pg.QueryResultRow> {
  return writeComment(unit, workspaceId, { taskId, parent, author: { type: "system", id: "system" }, kind: "system", text, mentions: [], system });
}
