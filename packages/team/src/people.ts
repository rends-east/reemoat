import type pg from "pg";
import type { Person } from "./identity.js";
import { clean } from "./refusal.js";

export async function rememberPerson(pool: pg.Pool, person: Person): Promise<void> {
  await pool.query(
    "INSERT INTO people (id, name, email, email_verified, updated_at) VALUES ($1, $2, $3, $4, $5) " +
      "ON CONFLICT (id) DO UPDATE SET name = $2, email = $3, email_verified = $4, updated_at = $5 WHERE NOT people.deleted",
    [person.id, clean(person.name), person.email === null ? null : foldEmail(person.email), person.emailVerified, Date.now()],
  );
}

export const foldEmail = (email: string): string => clean(email).trim().toLowerCase();

export async function nameOf(db: pg.PoolClient | pg.Pool, userId: string): Promise<string> {
  return (await db.query("SELECT name FROM people WHERE id = $1", [userId])).rows[0]?.name ?? "";
}
