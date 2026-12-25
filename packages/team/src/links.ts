import { randomBytes } from "node:crypto";
import type pg from "pg";
import { enter, lockWorkspaces, type Feed } from "./feed.js";
import type { Person } from "./identity.js";
import { announceMember } from "./members.js";
import { foldEmail, nameOf } from "./people.js";
import { notFound, Refusal } from "./refusal.js";
import { need } from "./sight.js";

export interface Link {
  code: string;
  role: string;
  expiresAt: number | null;
  usesLeft: number | null;
  createdBy: string;
}

const linkOf = (row: pg.QueryResultRow): Link => ({
  code: row.code,
  role: row.role,
  expiresAt: row.expires_at === null ? null : Number(row.expires_at),
  usesLeft: row.uses_left,
  createdBy: row.created_by,
});

export async function createLink(feed: Feed, workspaceId: string, userId: string, wanted: () => { role: string; hours: number | null; uses: number | null }): Promise<Link> {
  return feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner", "admin");
    const { role, hours, uses } = wanted();
    const now = Date.now();
    await unit.db.query("DELETE FROM links WHERE workspace_id = $1", [workspaceId]);
    const { rows } = await unit.db.query("INSERT INTO links (code, workspace_id, role, created_by, created_at, expires_at, uses_left) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *", [
      randomBytes(18).toString("base64url"),
      workspaceId,
      role,
      userId,
      now,
      hours === null ? null : now + hours * 3_600_000,
      uses,
    ]);
    return linkOf(rows[0]);
  });
}

export async function listLinks(feed: Feed, workspaceId: string, userId: string): Promise<Link[]> {
  return feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner", "admin");
    return (await unit.db.query("SELECT * FROM links WHERE workspace_id = $1", [workspaceId])).rows.map(linkOf);
  });
}

export async function revokeLinks(feed: Feed, workspaceId: string, userId: string): Promise<void> {
  await feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner", "admin");
    await unit.db.query("DELETE FROM links WHERE workspace_id = $1", [workspaceId]);
  });
}

/** Unknown, revoked, expired and used up answer alike. */
const LIVE = "SELECT l.*, w.name AS workspace_name, w.slug AS workspace_slug FROM links l JOIN workspaces w ON w.id = l.workspace_id " +
  "WHERE l.code = $1 AND (l.expires_at IS NULL OR l.expires_at > $2) AND (l.uses_left IS NULL OR l.uses_left > 0)";

export async function showLink(pool: pg.Pool, code: string): Promise<object> {
  const row = (await pool.query(LIVE, [code, Date.now()])).rows[0];
  if (row === undefined) throw notFound();
  return { workspace: { name: row.workspace_name, slug: row.workspace_slug }, createdBy: { name: await nameOf(pool, row.created_by) }, role: row.role };
}

export async function joinByLink(feed: Feed, person: Person, code: string): Promise<object> {
  return feed.write(async (unit) => {
    const found = (await unit.db.query("SELECT workspace_id FROM links WHERE code = $1", [code])).rows[0];
    if (found === undefined) throw notFound();
    await lockWorkspaces(unit.db, [found.workspace_id]);
    const row = (await unit.db.query(LIVE, [code, Date.now()])).rows[0];
    if (row === undefined) throw notFound();
    const workspaceId = row.workspace_id as string;
    const join = "INSERT INTO members (workspace_id, user_id, role, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING";
    const joined = await unit.db.query(join, [workspaceId, person.id, row.role, Date.now()]);
    if (joined.rowCount === 0) throw new Refusal(409, "already_member", "you are already a member");
    await unit.db.query("UPDATE links SET uses_left = uses_left - 1 WHERE code = $1", [code]);
    const proven = person.emailVerified && person.email !== null ? foldEmail(person.email) : null;
    const answered = "UPDATE invitations SET state = 'accepted', accepted_by = $3 WHERE workspace_id = $1 AND (email = $2 OR invitee = $3) AND state = 'pending'";
    await unit.db.query(answered, [workspaceId, proven, person.id]);
    await announceMember(unit, workspaceId, person.id, "member.added");
    return { workspace: { id: workspaceId, name: row.workspace_name, slug: row.workspace_slug }, role: row.role };
  });
}
