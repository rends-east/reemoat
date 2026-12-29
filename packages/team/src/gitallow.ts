import type pg from "pg";
import { gitChanged, type Git } from "./gitconnections.js";
import { lockWorkspaces } from "./feed.js";
import { allowEntry, type GitOutside } from "./gitoutside.js";
import { notFound, Refusal } from "./refusal.js";

/** The addresses inside the network that code hosts may have, as an admin of this server keeps them beside the variable's. */

const MAX = 50;

const stored = async (db: pg.Pool | pg.PoolClient): Promise<pg.QueryResultRow[]> => (await db.query("SELECT * FROM git_allow ORDER BY added_at, entry")).rows;

export async function adoptAllowed(db: pg.Pool, outside: GitOutside): Promise<void> {
  outside.allow((await stored(db)).map((row) => row.entry as string));
}

export async function listAllowed(git: Git): Promise<{ entries: { entry: string; from: "page" | "settings"; addedAt: number | null }[] }> {
  return {
    entries: [
      ...git.outside.fromSettings.map((entry) => ({ entry, from: "settings" as const, addedAt: null })),
      ...(await stored(git.pool)).map((row) => ({ entry: row.entry as string, from: "page" as const, addedAt: Number(row.added_at) })),
    ],
  };
}

export async function addAllowed(git: Git, userId: string, value: unknown): Promise<Awaited<ReturnType<typeof listAllowed>>> {
  const entry = allowEntry(value);
  if (entry === null) throw new Refusal(400, "bad_entry", "an entry is a host, a host:port or a range as 192.168.1.0/24, and not link-local or in 224.0.0.0/4");
  await git.feed.write(async (unit) => {
    // Two adding at once would both see room.
    await unit.db.query("SELECT pg_advisory_xact_lock(hashtext('reemoat-team-git-allow'))");
    const held = await stored(unit.db);
    if (git.outside.fromSettings.includes(entry) || held.some((row) => row.entry === entry)) throw new Refusal(409, "entry_exists", "that entry is here already");
    if (held.length >= MAX) throw new Refusal(409, "too_many_entries", `at most ${MAX} entries are kept`);
    const refused = (await unit.db.query("SELECT id, workspace_id FROM git_connections WHERE problem = 'address_not_allowed'")).rows;
    const locked = await lockWorkspaces(unit.db, [...new Set(refused.map((row) => row.workspace_id as string))]);
    await unit.db.query("INSERT INTO git_allow (entry, added_by, added_at) VALUES ($1, $2, $3)", [entry, userId, unit.now()]);
    const ids = refused.map((row) => row.id as string);
    await unit.db.query("UPDATE git_connections SET problem = NULL, blocked_until = NULL WHERE id = ANY($1)", [ids]);
    await unit.db.query("UPDATE git_repos SET due_at = 0 WHERE connection_id = ANY($1)", [ids]);
    for (const workspaceId of locked) await gitChanged(unit, workspaceId);
  });
  await adoptAllowed(git.pool, git.outside);
  git.feed.onDue();
  return listAllowed(git);
}

export async function removeAllowed(git: Git, value: string): Promise<void> {
  const entry = allowEntry(value) ?? value;
  if (git.outside.fromSettings.includes(entry)) throw new Refusal(409, "entry_from_settings", "that entry is set by the server's variable");
  if ((await git.pool.query("DELETE FROM git_allow WHERE entry = $1", [entry])).rowCount === 0) throw notFound();
  await adoptAllowed(git.pool, git.outside);
}
