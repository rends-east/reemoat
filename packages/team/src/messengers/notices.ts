import type pg from "pg";
import { masked } from "../answer.js";
import { transaction } from "../db.js";
import { personSees } from "../docsight.js";
import { seenByWhom, sightOf, taskCondition } from "../sight.js";
import { redact, type Context } from "./context.js";
import { plainMentions } from "./format.js";
import type { Adapter } from "./types.js";
import { asTyped } from "../text.js";

/** An inbox notice as words for a messenger; who may see it is asked here, as it is sent. */

const MAX = 4_000;
const SAID: Record<string, string> = {
  assigned: "Assigned to you",
  unassigned: "No longer assigned to you",
  assignee_changed: "Assignee changed",
  task_created: "New task",
  mentioned: "You were mentioned",
  new_comment: "New comment",
  status_changed: "Status changed",
  priority_changed: "Priority changed",
  start_date_changed: "Start date changed",
  due_date_changed: "Due date changed",
  task_failed: "Task failed",
  subtasks_done: "Subtasks are done",
  agent_question: "Waiting for your answer",
  question_follow_up: "Follow up",
  doc_mentioned: "You were mentioned in a document",
  doc_comment: "New comment on a document",
  autopilot_paused: "Autopilot paused",
  agent_approval: "An agent asks for approval",
  project_owner_joined: "An owner joined your private project",
};

const flat = (text: string): string => text.replace(/\[([^\]]*)\]\(mention:\/\/[^)]*\)/g, "$1").trim();

async function found(db: pg.PoolClient, ord: string, now: number): Promise<{ notice: pg.QueryResultRow; title: string; excerpt: string; slug: string } | null> {
  const notice = (await db.query("SELECT * FROM notices WHERE ord = $1 AND NOT retired", [ord])).rows[0];
  if (notice === undefined) return null;
  const sight = await sightOf(db, notice.workspace_id, notice.user_id);
  if (sight === null) return null;
  const slug = (await db.query("SELECT slug FROM workspaces WHERE id = $1", [notice.workspace_id])).rows[0].slug as string;
  const excerpt = notice.comment_id === null || notice.doc_id !== null ? String(notice.details?.excerpt ?? "") : ((await db.query("SELECT text FROM comments WHERE id = $1 AND NOT deleted", [notice.comment_id])).rows[0]?.text ?? "");
  if (notice.doc_id !== null) {
    const doc = (await db.query("SELECT title, visibility, owner_id FROM docs WHERE id = $1", [notice.doc_id])).rows[0];
    if (doc === undefined || !(await personSees(db, notice.workspace_id, notice.user_id, doc as { visibility: string; owner_id: string | null }))) return null;
    return { notice, title: doc.title, excerpt, slug };
  }
  if (notice.project_id !== null) return (await seenByWhom(db, notice.workspace_id, notice.project_id, [notice.user_id])).length === 0 ? null : { notice, title: String(notice.details?.title ?? ""), excerpt, slug };
  if (notice.autopilot_id !== null || notice.agent_id !== null) return sight.role === "guest" ? null : { notice, title: String(notice.details?.title ?? ""), excerpt, slug };
  const params: unknown[] = [notice.workspace_id, notice.user_id, now];
  const seen = taskCondition(sight, params, "t.project_id");
  const task = (await db.query(`SELECT t.number, t.title FROM tasks t WHERE t.workspace_id = $1 AND t.id = $${params.push(notice.task_id)} AND $2::text IS NOT NULL AND $3::bigint > 0 AND ${seen}`, params)).rows[0];
  return task === undefined ? null : { notice, title: `${sight.prefix}-${task.number} ${task.title}`, excerpt, slug };
}

/** Null where the notice is gone or its person may no longer see what it is about. */
export async function noticeText(ctx: Context, ord: string, adapter: Adapter, keys: Record<string, string>): Promise<{ userId: string; text: string } | null> {
  const read = await transaction(ctx.pool, (db) => found(db, ord, ctx.feed.now()));
  if (read === null) return null;
  const url = ctx.publicUrl?.startsWith("https://") === true ? `${ctx.publicUrl.replace(/\/+$/, "")}/#/w/${read.slug}/work/inbox` : "";
  const words = plainMentions(redact(masked([SAID[read.notice.kind] ?? "Notice", read.title, flat(asTyped(read.excerpt))].filter((part) => part !== "").join("\n")), adapter, keys));
  const room = MAX - (url === "" ? 0 : url.length + 1);
  return { userId: read.notice.user_id, text: [[...words].slice(0, room).join(""), url].filter((part) => part !== "").join("\n") };
}
