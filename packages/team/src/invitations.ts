import type pg from "pg";
import { transaction } from "./db.js";
import { enter, lockWorkspaces, type Feed, type Unit } from "./feed.js";
import type { Person } from "./identity.js";
import { announceMember, requireProjects } from "./members.js";
import { foldEmail } from "./people.js";
import { addPeople, announceProject, heldProject } from "./projects.js";
import { newId, notFound, Refusal } from "./refusal.js";
import { need, requireSight, seenProjects, sightOf, visibleProjects, type Role } from "./sight.js";

const LIFE_MS = 7 * 24 * 60 * 60_000;

export interface Invitation {
  id: string;
  email: string;
  role: Role;
  projects?: string[];
  invitedBy: string;
  createdAt: number;
  expiresAt: number;
  /** Ran out unanswered; kept so that it is not taken for accepted. */
  expired?: true;
}

/** `projects` is what the viewer is shown of the ones named; none for somebody who is not inside. */
function invitationOf(row: pg.QueryResultRow, projects: string[] | undefined): Invitation {
  const times = { createdAt: Number(row.created_at), expiresAt: Number(row.expires_at) };
  const invitation: Invitation = { id: row.id, email: row.email, role: row.role, invitedBy: row.invited_by, ...times };
  if (row.projects !== null && projects !== undefined) invitation.projects = projects;
  return invitation;
}

const stateOf = (row: pg.QueryResultRow): string => (row.state === "pending" && Number(row.expires_at) <= Date.now() ? "expired" : row.state);

const SENDS: [column: string, most: number, ms: number][] = [
  ["actor", 10, 10 * 60_000],
  ["workspace_id", 50, 24 * 60 * 60_000],
  ["email", 6, 24 * 60 * 60_000],
];

/** Counted by what was sent, so that withdrawing an invitation makes no room. */
async function requireRoomToInvite(unit: Unit, workspaceId: string, userId: string, email: string): Promise<void> {
  const of: Record<string, string> = { actor: userId, workspace_id: workspaceId, email };
  for (const [column, most, ms] of SENDS) {
    const { rows } = await unit.db.query(`SELECT count(*)::int AS n FROM invitation_sends WHERE ${column} = $1 AND at > $2`, [of[column], unit.now() - ms]);
    if (rows[0].n >= most) throw new Refusal(429, "invitation_rate_limited", "too many invitations; try again later");
  }
}

export async function invite(feed: Feed, workspaceId: string, userId: string, email: string, role: Role, projects: string[] | null): Promise<Invitation> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin");
    const wanted = role === "guest" ? await requireProjects(unit.db, sight, projects) : null;
    const holder = (await unit.db.query("SELECT id FROM people WHERE email = $1 AND email_verified ORDER BY updated_at DESC LIMIT 1", [email])).rows[0]?.id ?? null;
    const member = await unit.db.query("SELECT 1 FROM members m LEFT JOIN people e ON e.id = m.user_id WHERE m.workspace_id = $1 AND (e.email = $2 OR m.user_id = $3)", [workspaceId, email, holder]);
    if (member.rowCount !== 0) throw new Refusal(409, "already_member", "that person is already a member");
    const now = Date.now();
    await requireRoomToInvite(unit, workspaceId, userId, email);
    await unit.db.query("UPDATE invitations SET state = 'expired' WHERE workspace_id = $1 AND email = $2 AND state = 'pending' AND expires_at <= $3", [workspaceId, email, now]);
    const { rows } = await unit.db.query(
      "INSERT INTO invitations (id, workspace_id, email, role, projects, invited_by, state, created_at, expires_at, invitee) VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8, $9) " +
        "ON CONFLICT (workspace_id, email) WHERE state = 'pending' DO NOTHING RETURNING *",
      [newId("i"), workspaceId, email, role, wanted === null ? null : JSON.stringify(wanted), userId, now, now + LIFE_MS, holder],
    );
    if (rows[0] === undefined) throw new Refusal(409, "already_invited", "that address is already invited");
    await unit.db.query("INSERT INTO invitation_sends (workspace_id, actor, email, at) VALUES ($1, $2, $3, $4)", [workspaceId, userId, email, unit.now()]);
    return invitationOf(rows[0], wanted ?? undefined);
  });
}

export async function listInvitations(pool: pg.Pool, workspaceId: string, userId: string): Promise<Invitation[]> {
  return transaction(pool, async (db) => {
    const sight = await requireSight(db, workspaceId, userId);
    if (sight.role !== "owner" && sight.role !== "admin") return [];
    const visible = await visibleProjects(db, sight);
    const { rows } = await db.query(
      "SELECT i.*, (i.state = 'expired' OR i.expires_at <= $2) AS ran_out FROM invitations i WHERE i.workspace_id = $1 AND i.state IN ('pending', 'expired') " +
        "AND NOT EXISTS (SELECT 1 FROM members m JOIN people e ON e.id = m.user_id WHERE m.workspace_id = i.workspace_id AND e.email = i.email) ORDER BY i.created_at, i.id",
      [workspaceId, Date.now()],
    );
    // One row an address: the newest says how it stands.
    const newest = [...new Map(rows.map((row) => [row.email as string, row])).values()];
    return newest.map((row) => ({ ...invitationOf(row, seenProjects(sight, visible, row.projects ?? [])), ...(row.ran_out === true && { expired: true as const }) }));
  });
}

export async function withdrawInvitation(feed: Feed, workspaceId: string, userId: string, invitationId: string): Promise<void> {
  await feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner", "admin");
    const gone = await unit.db.query("DELETE FROM invitations WHERE id = $1 AND workspace_id = $2 AND state IN ('pending', 'expired') RETURNING email", [invitationId, workspaceId]);
    if (gone.rowCount === 0) throw notFound();
    // An older one that ran out would take its place.
    await unit.db.query("DELETE FROM invitations WHERE workspace_id = $1 AND email = $2 AND state = 'expired'", [workspaceId, gone.rows[0].email]);
  });
}

const OWN =
  "SELECT i.*, w.name AS workspace_name, w.slug AS workspace_slug, COALESCE(p.name, '') AS inviter_name FROM invitations i " +
  "JOIN workspaces w ON w.id = i.workspace_id LEFT JOIN people p ON p.id = i.invited_by";

async function own(db: pg.Pool, person: Person, row: pg.QueryResultRow): Promise<object> {
  const sight = await sightOf(db, row.workspace_id, person.id);
  const visible = sight === null ? new Set<string>() : await visibleProjects(db, sight);
  return {
    ...invitationOf(row, seenProjects(sight, visible, row.projects ?? [])),
    workspace: { id: row.workspace_id, name: row.workspace_name, slug: row.workspace_slug },
    inviter: { name: row.inviter_name },
    state: stateOf(row),
  };
}

/** The address a person holds verified, folded, or null. */
const proven = (person: Person): string | null => (person.emailVerified && person.email !== null ? foldEmail(person.email) : null);

/** It is whoever's who holds its address, and also whoever held it when it was made and has another one since. */
const addressed = (person: Person, row: pg.QueryResultRow): boolean =>
  proven(person) === row.email || (row.invitee === person.id && (person.email === null || foldEmail(person.email) !== row.email));

function requireAddressee(person: Person, row: pg.QueryResultRow | undefined): asserts row is pg.QueryResultRow {
  if (row === undefined) throw notFound();
  if (!addressed(person, row)) throw new Refusal(403, "forbidden", "that invitation is for another address, or yours is not verified");
}

export async function ownInvitations(pool: pg.Pool, person: Person): Promise<object[]> {
  const { rows } = await pool.query(`${OWN} WHERE (i.email = $1 OR i.invitee = $2) AND i.state = 'pending' AND i.expires_at > $3 ORDER BY i.created_at, i.id`, [
    proven(person),
    person.id,
    Date.now(),
  ]);
  return Promise.all(rows.filter((row) => addressed(person, row)).map((row) => own(pool, person, row)));
}

export async function ownInvitation(pool: pg.Pool, person: Person, invitationId: string): Promise<object> {
  const row = (await pool.query(`${OWN} WHERE i.id = $1`, [invitationId])).rows[0];
  requireAddressee(person, row);
  return own(pool, person, row);
}

/** The invitation as of its workspace's lock. */
async function locked(unit: Unit, person: Person, invitationId: string): Promise<pg.QueryResultRow> {
  const found = (await unit.db.query("SELECT workspace_id FROM invitations WHERE id = $1", [invitationId])).rows[0];
  if (found !== undefined) await lockWorkspaces(unit.db, [found.workspace_id]);
  const row = (await unit.db.query(`${OWN} WHERE i.id = $1`, [invitationId])).rows[0];
  requireAddressee(person, row);
  return row;
}

export async function acceptInvitation(feed: Feed, person: Person, invitationId: string): Promise<object> {
  return feed.write(async (unit) => {
    const row = await locked(unit, person, invitationId);
    const workspaceId = row.workspace_id as string;
    const workspace = { id: workspaceId, name: row.workspace_name, slug: row.workspace_slug };
    const member = (await unit.db.query("SELECT role FROM members WHERE workspace_id = $1 AND user_id = $2", [workspaceId, person.id])).rows[0];
    if (row.state === "accepted" && row.accepted_by === person.id && member !== undefined) return { workspace, role: member.role };
    const state = stateOf(row);
    if (state === "expired") throw new Refusal(410, "expired", "that invitation has expired");
    if (state !== "pending") throw new Refusal(400, "not_pending", "that invitation is no longer waiting");
    if (member !== undefined) throw new Refusal(409, "already_member", "you are already a member");
    await unit.db.query("INSERT INTO members (workspace_id, user_id, role, created_at) VALUES ($1, $2, $3, $4)", [workspaceId, person.id, row.role, Date.now()]);
    for (const projectId of (row.projects ?? []) as string[]) {
      // One deleted since is passed over.
      if ((await unit.db.query("SELECT 1 FROM projects WHERE id = $1 AND workspace_id = $2", [projectId, workspaceId])).rowCount === 0) continue;
      const before = await heldProject(unit.db, workspaceId, projectId);
      await addPeople(unit.db, projectId, [person.id]);
      await announceProject(unit, workspaceId, projectId, "project.people", before);
    }
    await unit.db.query("UPDATE invitations SET state = 'accepted', accepted_by = $2 WHERE id = $1", [invitationId, person.id]);
    await announceMember(unit, workspaceId, person.id, "member.added");
    return { workspace, role: row.role };
  });
}

export async function declineInvitation(feed: Feed, person: Person, invitationId: string): Promise<void> {
  await feed.write(async (unit) => {
    const row = await locked(unit, person, invitationId);
    if (stateOf(row) === "pending") await unit.db.query("UPDATE invitations SET state = 'declined' WHERE id = $1", [invitationId]);
  });
}
