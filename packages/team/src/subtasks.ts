import type pg from "pg";
import { transaction } from "./db.js";
import type { Feed } from "./feed.js";
import { notFound } from "./refusal.js";
import { requireSight } from "./sight.js";
import { heldTask } from "./tasks.js";
import { announceComment, commentRow } from "./thread.js";
import { asTyped } from "./text.js";

/** What a task made out of a thread starts from. */

const THREAD_MAX = 256;
const QUOTE_MAX = 40_000;

export async function commentSource(pool: pg.Pool, workspaceId: string, userId: string, commentId: string): Promise<{ taskId: string; title: string; quoted: string }> {
  return transaction(pool, async (db) => {
    const sight = await requireSight(db, workspaceId, userId);
    const held = await commentRow(db, commentId);
    if (held === undefined || held.workspace_id !== workspaceId || held.deleted) throw notFound();
    const task = await heldTask(db, sight, held.task_id);
    const { rows } = await db.query(
      "SELECT c.text, c.author_type, COALESCE(p.name, a.name, 'System') AS name FROM comments c " +
        "LEFT JOIN people p ON c.author_type = 'person' AND p.id = c.author_id LEFT JOIN agents a ON c.author_type = 'agent' AND a.id = c.author_id " +
        `WHERE c.top_id = $1 AND NOT c.deleted ORDER BY c.ord LIMIT ${THREAD_MAX}`,
      [held.top_id],
    );
    const plain = (text: string): string => text.replace(/\[([^\]]*)\]\(mention:\/\/[^)]*\)/g, "$1");
    const thread = rows.map((row) => `${row.name}:\n${plain(row.text)}`.replace(/^/gm, "> ")).join("\n>\n");
    const from = `From a comment on ${sight.prefix}-${task.number}:`;
    const title = plain(held.author_type === "person" ? asTyped(held.text) : held.text).trim().split("\n")[0]?.slice(0, 120) || String(task.title);
    return { taskId: held.task_id as string, title, quoted: `${from}\n\n${thread.slice(0, QUOTE_MAX)}` };
  });
}

/** The comment now names the task made of it. */
export async function announceSource(feed: Feed, commentId: string): Promise<void> {
  await feed.write(async (unit) => {
    const held = await commentRow(unit.db, commentId);
    if (held === undefined) return;
    await unit.db.query("SELECT 1 FROM workspaces WHERE id = $1 FOR NO KEY UPDATE", [held.workspace_id]);
    await announceComment(unit, held, "comment.changed");
  });
}
