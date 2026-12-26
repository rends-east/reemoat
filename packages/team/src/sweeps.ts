import type pg from "pg";

const DAY_MS = 24 * 60 * 60_000;

/** What is kept only so that a repeat is known: a comment's key for a week, a task's and a sent invitation for a day. */
export async function sweepKeys(pool: pg.Pool, now: number): Promise<void> {
  await pool.query("DELETE FROM comment_keys WHERE created_at < $1", [now - 7 * DAY_MS]);
  await pool.query("DELETE FROM task_keys WHERE created_at < $1", [now - DAY_MS]);
  await pool.query("DELETE FROM invitation_sends WHERE at < $1", [now - DAY_MS]);
}
