import type pg from "pg";
import { badRequest, clean } from "./refusal.js";

/** The person's own settings: kept with the account, empty where the machine's or the browser's own holds. */
export interface MySettings {
  timeZone: string | null;
  gitName: string | null;
  gitEmail: string | null;
}

const GIT_NAME_MAX = 100;
const GIT_EMAIL_MAX = 254;

function zone(value: unknown): string | null {
  if (value === null || value === "") return null;
  if (typeof value !== "string" || value.length > 64) throw badRequest("timeZone must be a time zone's name");
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
  } catch {
    throw badRequest("there is no time zone of that name");
  }
  return value;
}

// Git reads `<`, `>` and line breaks as the end of a name, so none may stand in one.
function gitName(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string") throw badRequest("gitName must be text");
  const name = value.trim();
  if (/[<>\p{Cc}\u2028\u2029]/u.test(name)) throw badRequest("A commit name may hold no <, > or line break");
  if (name.length > GIT_NAME_MAX) throw badRequest(`A commit name is at most ${GIT_NAME_MAX} characters`);
  return name === "" ? null : clean(name);
}

function gitEmail(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== "string") throw badRequest("gitEmail must be text");
  const email = value.trim();
  if (email === "") return null;
  if (email.length > GIT_EMAIL_MAX || !/^[^\s<>@\p{Cc}]+@[^\s<>@\p{Cc}]+$/u.test(email)) throw badRequest("That is not an email address");
  return email;
}

export async function mySettings(db: pg.Pool, userId: string): Promise<MySettings> {
  const row = (await db.query("SELECT time_zone, git_name, git_email FROM people WHERE id = $1", [userId])).rows[0];
  return { timeZone: row?.time_zone ?? null, gitName: row?.git_name ?? null, gitEmail: row?.git_email ?? null };
}

export async function saveMySettings(db: pg.Pool, userId: string, wanted: Record<string, unknown>): Promise<MySettings> {
  const changes: [string, string | null][] = [];
  if (wanted["timeZone"] !== undefined) changes.push(["time_zone", zone(wanted["timeZone"])]);
  if (wanted["gitName"] !== undefined) changes.push(["git_name", gitName(wanted["gitName"])]);
  if (wanted["gitEmail"] !== undefined) changes.push(["git_email", gitEmail(wanted["gitEmail"])]);
  if (changes.length > 0) {
    await db.query(`UPDATE people SET ${changes.map(([column], index) => `${column} = $${index + 2}`).join(", ")} WHERE id = $1`, [userId, ...changes.map(([, value]) => value)]);
  }
  return mySettings(db, userId);
}
