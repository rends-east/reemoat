import type pg from "pg";
import { transaction } from "./db.js";
import { lockWorkspaces, type Feed } from "./feed.js";
import { expelDeleted, type Tell } from "./members.js";
import { Refusal } from "./refusal.js";
import type { Store } from "./store.js";
import { eraseWorkspace } from "./workspaces.js";

/** What goes of an account identity has deleted: its memberships, and its name, address and picture. Its writings stay. */

export const DELETED_NAME = "Deleted account";

/** The workspaces the account alone owns and somebody else is in: what stands in the way of deleting it. */
export async function soleOwned(pool: pg.Pool, userId: string): Promise<{ id: string; name: string }[]> {
  const { rows } = await pool.query(
    "SELECT w.id, w.name FROM members m JOIN workspaces w ON w.id = m.workspace_id WHERE m.user_id = $1 AND m.role = 'owner' " +
      "AND NOT EXISTS (SELECT 1 FROM members o WHERE o.workspace_id = w.id AND o.user_id <> $1 AND o.role = 'owner') " +
      "AND EXISTS (SELECT 1 FROM members o WHERE o.workspace_id = w.id AND o.user_id <> $1) ORDER BY w.name, w.id",
    [userId],
  );
  return rows as { id: string; name: string }[];
}

/** Refuses the deletion of an account that is the only owner of a workspace somebody else is in. */
export async function requireErasable(pool: pg.Pool, userId: string): Promise<void> {
  const rows = await soleOwned(pool, userId);
  if (rows.length === 0) return;
  const named = rows.map((row) => row.name).join(", ");
  throw new Refusal(409, "sole_owner", `this account is the only owner of: ${named}. Make somebody else an owner there first.`, { workspaces: rows });
}

export interface Erasing {
  pool: pg.Pool;
  feed: Feed;
  store: Store | null;
  tell: Tell;
  forgetKeys(workspaceId: string): Promise<unknown>;
}

/** The same value with the person's name and address out of it, wherever an object says it is about them. */
function unnamed(value: unknown, userId: string, email: string | null): unknown {
  if (Array.isArray(value)) return value.map((one) => unnamed(one, userId, email));
  if (typeof value !== "object" || value === null) return email !== null && value === email ? null : value;
  const out = Object.fromEntries(Object.entries(value).map(([key, one]) => [key, unnamed(one, userId, email)]));
  // A property's history says a person in words beside their id.
  for (const said of ["from", "to"]) if (out[`${said}Id`] === userId && typeof out[said] === "string") out[said] = DELETED_NAME;
  if (out["id"] === userId || out["userId"] === userId) {
    if ("name" in out) out["name"] = DELETED_NAME;
    if ("email" in out) out["email"] = null;
  }
  for (const [key, one] of Object.entries(value)) {
    const named = `${key.replace(/Id$/, "")}Name`;
    if (one === userId && key.endsWith("Id") && named in out) out[named] = DELETED_NAME;
  }
  return out;
}

/** What the feed has said is still read for a week. */
async function unnameFeed(db: pg.PoolClient, userId: string, email: string | null): Promise<void> {
  for (const said of ["from", "to"]) {
    await db.query(`UPDATE history SET data = jsonb_set(data::jsonb, '{${said}}', to_jsonb($2::text))::json WHERE kind = 'property' AND data->>'${said}Id' = $1`, [userId, DELETED_NAME]);
  }
  const { rows } = await db.query("SELECT workspace_id, seq, data FROM feed WHERE strpos(data::text, $1) > 0 OR strpos(data::text, $2) > 0 FOR UPDATE", [userId, email ?? userId]);
  for (const row of rows) {
    await db.query("UPDATE feed SET data = $3 WHERE workspace_id = $1 AND seq = $2", [row.workspace_id, row.seq, JSON.stringify(unnamed(row.data, userId, email))]);
  }
}

async function erase({ pool, feed, store, tell, forgetKeys }: Erasing, userId: string): Promise<void> {
  // Named first, so what is told of the leaving already has no name or address in it.
  await transaction(pool, async (db) => {
    const held = (await db.query("SELECT name, email FROM people WHERE id = $1", [userId])).rows[0];
    await unnameFeed(db, userId, held?.email ?? null);
    await db.query("DELETE FROM person_about WHERE user_id = $1", [userId]);
    await db.query("DELETE FROM invitations i USING people p WHERE p.id = $1 AND i.state = 'pending' AND (i.email = p.email OR i.invitee = p.id)", [userId]);
    await db.query(
      "INSERT INTO people (id, name, email, email_verified, updated_at, deleted) VALUES ($1, $2, NULL, false, $3, true) " +
        "ON CONFLICT (id) DO UPDATE SET name = $2, email = NULL, email_verified = false, updated_at = $3, deleted = true, time_zone = NULL, git_name = NULL, git_email = NULL",
      [userId, DELETED_NAME, Date.now()],
    );
  });
  const mine = await pool.query("SELECT workspace_id FROM members WHERE user_id = $1 ORDER BY 1", [userId]);
  for (const { workspace_id: workspaceId } of mine.rows) {
    let gone = false;
    await feed.write(async (unit) => {
      gone = false;
      await lockWorkspaces(unit.db, [workspaceId]);
      const others = (await unit.db.query("SELECT user_id, role FROM members WHERE workspace_id = $1 AND user_id <> $2 ORDER BY array_position(ARRAY['owner', 'admin', 'member', 'guest'], role), created_at, user_id", [workspaceId, userId])).rows;
      if (others.length === 0) {
        gone = true;
        return eraseWorkspace(feed, unit, store, workspaceId, tell.cancel);
      }
      // Somebody may have joined, or the other owner left, since it was asked: the eldest admin, else member, takes over.
      if (others[0].role !== "owner" && others[0].role !== "guest") await unit.db.query("UPDATE members SET role = 'owner' WHERE workspace_id = $1 AND user_id = $2 AND EXISTS (SELECT 1 FROM members WHERE workspace_id = $1 AND user_id = $3 AND role = 'owner')", [workspaceId, others[0].user_id, userId]);
      await expelDeleted(feed, unit, workspaceId, userId, tell);
    });
    if (gone) await forgetKeys(workspaceId);
  }
  await pool.query("DELETE FROM account_erasures WHERE user_id = $1", [userId]);
}

/** Every deletion not yet carried through; one that fails stays for the next pass. */
export async function eraseAccounts(context: Erasing, onWarning: (message: string) => void): Promise<void> {
  const { rows } = await context.pool.query("SELECT user_id FROM account_erasures ORDER BY at");
  for (const row of rows) await erase(context, row.user_id).catch((error: unknown) => onWarning(`account erasure: ${String(error)}`));
}

export async function accountDeleted(context: Erasing, userId: string, onWarning: (message: string) => void): Promise<void> {
  await context.pool.query("INSERT INTO account_erasures (user_id, at) VALUES ($1, $2) ON CONFLICT DO NOTHING", [userId, Date.now()]);
  await eraseAccounts(context, onWarning);
}
