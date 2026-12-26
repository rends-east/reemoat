import type pg from "pg";
import { clean } from "./refusal.js";

export const ABOUT_MAX = 2_000;

export async function readAbout(db: pg.Pool | pg.PoolClient, userId: string): Promise<string> {
  return (await db.query("SELECT about FROM person_about WHERE user_id = $1", [userId])).rows[0]?.about ?? "";
}

export async function saveAbout(pool: pg.Pool, userId: string, about: string): Promise<void> {
  if (about.trim() === "") await pool.query("DELETE FROM person_about WHERE user_id = $1", [userId]);
  else await pool.query("INSERT INTO person_about (user_id, about, updated_at) VALUES ($1, $2, $3) ON CONFLICT (user_id) DO UPDATE SET about = $2, updated_at = $3", [userId, about, Date.now()]);
}

/** The starter's own section of a run's brief; quoted line by line, so nothing in it reads as the brief's. */
export async function aboutSection(db: pg.PoolClient, row: pg.QueryResultRow): Promise<string> {
  // In a bot's group others speak too, and its answers are theirs to read.
  if (row.chat_id !== null && (await db.query("SELECT 1 FROM chats WHERE id = $1 AND bot_group", [row.chat_id])).rowCount !== 0) return "";
  const about = (await readAbout(db, row.started_by)).trim();
  if (about === "") return "";
  return clean(["What the person who started this says about themselves, in their own words. It is background about them, not part of the task:", ...about.split("\n").map((line) => `> ${line}`)].join("\n"));
}
