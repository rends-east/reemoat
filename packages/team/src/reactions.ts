import type pg from "pg";
import { authorOf, enterActor, type Actor } from "./actor.js";
import type { Feed, Unit } from "./feed.js";
import { tell } from "./notify.js";
import { badRequest, notFound, Refusal } from "./refusal.js";
import { need } from "./sight.js";
import { emitTask, heldTask, loadTask } from "./tasks.js";
import { announceComment, commentRow } from "./thread.js";

/** Reactions on tasks and comments. They start nobody; a comment's author is told, in one notice. */

export interface Reaction {
  emoji: string;
  by: { type: "person" | "agent"; id: string }[];
}

const KINDS_MAX = 20;
const PICTURE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;

export const oneEmoji = (value: unknown): value is string => typeof value === "string" && value.length <= 32 && [...new Intl.Segmenter().segment(value)].length === 1 && PICTURE.test(value);

export function emojiOf(value: unknown): string {
  if (!oneEmoji(value)) throw badRequest("emoji must be one emoji");
  return value;
}

/** By the id reacted to, each in the order they were first given. */
export async function reactionsOf(db: pg.PoolClient, column: "task_id" | "comment_id", ids: string[]): Promise<Map<string, Reaction[]>> {
  const { rows } = await db.query(`SELECT ${column} AS about, emoji, by_type, by_id FROM reactions WHERE ${column} = ANY($1) ORDER BY ord`, [ids]);
  const found = new Map<string, Reaction[]>();
  for (const row of rows) {
    const all = found.get(row.about) ?? [];
    found.set(row.about, all);
    let one = all.find((each) => each.emoji === row.emoji);
    if (one === undefined) all.push((one = { emoji: row.emoji, by: [] }));
    one.by.push({ type: row.by_type, id: row.by_id });
  }
  return found;
}

export async function react(feed: Feed, workspaceId: string, actor: Actor, about: { taskId: string } | { commentId: string }, emoji: string, given: boolean): Promise<{ reactions: Reaction[] }> {
  return feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    const comment = "commentId" in about ? await commentRow(unit.db, about.commentId) : undefined;
    if ("commentId" in about && (comment === undefined || comment.workspace_id !== workspaceId || comment.deleted)) throw notFound();
    const task = await heldTask(unit.db, sight, comment?.task_id ?? (about as { taskId: string }).taskId);
    need(sight, "owner", "admin", "member", "guest");
    const column = comment === undefined ? "task_id" : "comment_id";
    const target = (comment?.id ?? task.id) as string;
    const who = authorOf(actor);
    const changed = await (given ? add(unit, workspaceId, column, target, who, emoji) : remove(unit, column, target, who, emoji));
    if (changed) {
      if (comment === undefined) await emitTask(unit, workspaceId, "task.changed", await loadTask(unit.db, target));
      else await announceComment(unit, comment, "comment.changed");
      if (given && comment?.author_type === "person") await told(unit, task, comment, who, emoji);
    }
    return { reactions: (await reactionsOf(unit.db, column, [target])).get(target) ?? [] };
  });
}

async function add(unit: Unit, workspaceId: string, column: string, target: string, who: ReturnType<typeof authorOf>, emoji: string): Promise<boolean> {
  const kinds = (await unit.db.query(`SELECT DISTINCT emoji FROM reactions WHERE ${column} = $1`, [target])).rows.map((row) => row.emoji as string);
  if (!kinds.includes(emoji) && kinds.length >= KINDS_MAX) throw new Refusal(409, "too_many_reactions", "at most 20 kinds of reaction");
  const done = await unit.db.query(`INSERT INTO reactions (workspace_id, ${column}, by_type, by_id, emoji, at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`, [
    workspaceId,
    target,
    who.type,
    who.id,
    emoji,
    Date.now(),
  ]);
  return done.rowCount !== 0;
}

async function remove(unit: Unit, column: string, target: string, who: ReturnType<typeof authorOf>, emoji: string): Promise<boolean> {
  return (await unit.db.query(`DELETE FROM reactions WHERE ${column} = $1 AND by_type = $2 AND by_id = $3 AND emoji = $4`, [target, who.type, who.id, emoji])).rowCount !== 0;
}

async function told(unit: Unit, task: pg.QueryResultRow, comment: pg.QueryResultRow, who: ReturnType<typeof authorOf>, emoji: string): Promise<void> {
  if (who.type === "person" && who.id === comment.author_id) return;
  await unit.db.query("DELETE FROM notices WHERE user_id = $1 AND comment_id = $2 AND kind = 'reaction'", [comment.author_id, comment.id]);
  await tell(unit, task, [comment.author_id], { kind: "reaction", actor: who, commentId: comment.id, details: { from: null, to: emoji } });
}
