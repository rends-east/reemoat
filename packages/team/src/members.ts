import type { TeamServerMessage } from "@reemoat/protocol";
import type pg from "pg";
import { pauseAutopilots } from "./autopilots.js";
import { discardSessionsOf } from "./builder.js";
import { dropped } from "./drop.js";
import { rehome } from "./rehome.js";
import { dropCreator } from "./wakeups.js";
import { leaveSquads } from "./squads.js";
import { actorSight, type Actor } from "./actor.js";
import { transaction } from "./db.js";
import { dropPersonApps } from "./appdrop.js";
import { dropConsents } from "./mcpauth.js";
import { erasePrivate } from "./docruns.js";
import { unassign } from "./edits.js";
import { forget } from "./inbox.js";
import { dropPersonProperties } from "./properties.js";
import { forgetPerson } from "./messengers/hooks.js";
import { enter, FEED_LEFT, FEED_ROLE, type Feed, type Unit } from "./feed.js";
import { addPeople, announceProject, heldProject } from "./projects.js";
import { notFound, Refusal } from "./refusal.js";
import { dropPersonViews } from "./views.js";
import { guest, need, seenProjects, seesProject, visibleProjects, type Role, type Sight } from "./sight.js";

export interface Member {
  userId: string;
  name: string;
  email: string | null;
  role: Role;
  joinedAt: number;
  /** A guest's alone. */
  projects?: string[];
}

export interface Tell {
  cancel(machineId: string, runId: string): void;
  notify(machineId: string): void;
  /** Passes words into a turn under way; absent where nothing can be said to a machine. */
  say?(machineId: string, message: Extract<TeamServerMessage, { type: "say" }>): void;
  /** Says an agent again on the feed, once the write that changed it is committed. */
  agentChanged?(agentId: string): void;
}

const SELECT =
  'SELECT m.user_id AS "userId", COALESCE(e.name, \'\') AS name, e.email, m.role, m.created_at AS "joinedAt", ' +
  "ARRAY(SELECT pp.project_id FROM project_people pp JOIN projects p ON p.id = pp.project_id WHERE p.workspace_id = m.workspace_id AND pp.user_id = m.user_id) AS projects " +
  "FROM members m LEFT JOIN people e ON e.id = m.user_id WHERE m.workspace_id = $1";

function memberOf(row: pg.QueryResultRow): Member {
  const member: Member = { userId: row.userId, name: row.name, email: row.email, role: row.role, joinedAt: Number(row.joinedAt) };
  if (row.role === "guest") member.projects = row.projects;
  return member;
}

async function held(db: pg.PoolClient, workspaceId: string, userId: string): Promise<Member> {
  const row = (await db.query(`${SELECT} AND m.user_id = $2`, [workspaceId, userId])).rows[0];
  if (row === undefined) throw notFound();
  return memberOf(row);
}

export async function announceMember(unit: Unit, workspaceId: string, userId: string, kind: "member.added" | "member.changed"): Promise<void> {
  await unit.emit(workspaceId, kind, await held(unit.db, workspaceId, userId));
}

/** A guest sees every member who is not one, and the guests they share a project with. */
export async function listMembers(pool: pg.Pool, workspaceId: string, actor: Actor): Promise<Member[]> {
  return transaction(
    pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      const visible = await visibleProjects(db, sight);
      const { rows } = await db.query(`${SELECT} ORDER BY m.created_at, m.user_id`, [workspaceId]);
      return rows
        .map(memberOf)
        .filter((one) => !guest(sight) || one.role !== "guest" || one.userId === actor.userId || one.projects?.some((id) => visible.has(id)))
        .map(({ projects, ...one }) => {
          const shown = projects === undefined ? undefined : seenProjects(sight, visible, projects);
          return shown === undefined ? one : { ...one, projects: shown };
        });
    },
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
  );
}

/** 1 to 100 projects, each one the person naming them sees. */
export async function requireProjects(db: pg.PoolClient, sight: Sight, projects: string[] | null): Promise<string[]> {
  const wanted = [...new Set(projects ?? [])];
  const bad = new Refusal(400, "bad_projects", "name 1 to 100 projects you can see");
  if (wanted.length < 1 || wanted.length > 100) throw bad;
  const { rows } = await db.query("SELECT id, access FROM projects WHERE workspace_id = $1 AND id = ANY($2)", [sight.workspaceId, wanted]);
  if (rows.length !== wanted.length || rows.some((row) => !seesProject(sight, { id: row.id, access: row.access }))) throw bad;
  return wanted;
}

/** Places `userId` in exactly `projects`, leaving the private ones `sight` does not see as they are. */
async function place(unit: Unit, sight: Sight, userId: string, projects: string[]): Promise<void> {
  const { rows } = await unit.db.query(
    "SELECT p.id, p.access, EXISTS (SELECT 1 FROM project_people pp WHERE pp.project_id = p.id AND pp.user_id = $2) AS listed FROM projects p WHERE p.workspace_id = $1 ORDER BY p.id",
    [sight.workspaceId, userId],
  );
  for (const row of rows) {
    const wanted = projects.includes(row.id);
    if (wanted === row.listed || (!wanted && !seesProject(sight, { id: row.id, access: row.access }))) continue;
    const before = await heldProject(unit.db, sight.workspaceId, row.id);
    if (wanted) await addPeople(unit.db, row.id, [userId]);
    else await unit.db.query("DELETE FROM project_people WHERE project_id = $1 AND user_id = $2", [row.id, userId]);
    await announceProject(unit, sight.workspaceId, row.id, "project.people", before);
  }
}

/**
 * What goes with somebody who leaves, is removed or becomes a guest: their agents are put away and unfinished runs
 * on their machines, of their agents and started by them are cancelled.
 */
async function depart(unit: Unit, workspaceId: string, userId: string, tell: Tell, except?: string): Promise<void> {
  await discardSessionsOf(unit, workspaceId, userId, tell);
  const theirs = "SELECT a.id FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.workspace_id = $1 AND (h.owner_id = $2 OR a.created_by = $2)";
  const open = await unit.db.query(
    `SELECT r.*, (r.agent_id IN (${theirs}) OR r.machine_id IN (SELECT id FROM machines WHERE owner_id = $2)) AS owned FROM runs r WHERE r.workspace_id = $1 AND r.status IN ('queued', 'claimed', 'waiting_folder', 'running') ` +
      `AND (r.started_by = $2 OR r.agent_id IN (${theirs}) OR r.machine_id IN (SELECT id FROM machines WHERE owner_id = $2)) ORDER BY r.ord`,
    [workspaceId, userId],
  );
  await unit.db.query(`UPDATE agents SET archived = true WHERE id IN (${theirs}) AND NOT archived`, [workspaceId, userId]);
  // A list left empty would admit everyone, so whoever listed only them is left private.
  await unit.db.query(
    "UPDATE agents a SET access_targets = COALESCE((SELECT json_agg(t) FROM json_array_elements(a.access_targets) t WHERE t->>'id' IS DISTINCT FROM $2), '[]'::json), " +
      "access_mode = CASE WHEN EXISTS (SELECT 1 FROM json_array_elements(a.access_targets) t WHERE t->>'id' IS DISTINCT FROM $2) THEN a.access_mode ELSE 'private' END " +
      "WHERE a.workspace_id = $1 AND EXISTS (SELECT 1 FROM json_array_elements(a.access_targets) t WHERE t->>'id' = $2)",
    [workspaceId, userId],
  );
  for (const one of open.rows) {
    // Somebody else's words behind a waiting run of theirs go on in that person's name.
    if (!one.owned && one.status === "queued") {
      const moved = await rehome(unit, one, (id) => id !== userId, tell);
      if (moved !== null && moved !== "none") continue;
    }
    await dropped(unit, one, one.owned ? "owner_left" : "invocation_not_allowed", tell, { except });
  }
  await erasePrivate(unit, workspaceId, userId, tell);
  await unit.db.query("UPDATE skills SET people = array_remove(people, $2) WHERE workspace_id = $1", [workspaceId, userId]);
  await dropPersonApps(unit, workspaceId, userId);
  await dropConsents(unit.db, workspaceId, userId);
  await pauseAutopilots(unit, workspaceId, { creator: userId });
  await dropCreator(unit, workspaceId, userId);
  await unit.db.query("DELETE FROM quick_actions WHERE workspace_id = $1 AND owner_id = $2 AND visibility = 'private'", [workspaceId, userId]);
  await unit.db.query("DELETE FROM pinned_agents WHERE workspace_id = $1 AND user_id = $2", [workspaceId, userId]);
  await unit.db.query("DELETE FROM autopilot_collaborators c USING autopilots a WHERE a.id = c.autopilot_id AND a.workspace_id = $1 AND c.user_id = $2", [workspaceId, userId]);
  await unit.db.query("UPDATE autopilots SET subscribers = array_remove(subscribers, $2) WHERE workspace_id = $1 AND $2 = ANY(subscribers)", [workspaceId, userId]);
  await leaveSquads(unit, workspaceId, userId);
  await forgetPerson(unit.db, workspaceId, userId);
}

/** Every place of theirs, the private ones included. */
async function unplace(unit: Unit, workspaceId: string, userId: string): Promise<void> {
  const places = "SELECT pp.project_id FROM project_people pp JOIN projects p ON p.id = pp.project_id WHERE p.workspace_id = $1 AND pp.user_id = $2 ORDER BY 1";
  const { rows } = await unit.db.query(places, [workspaceId, userId]);
  for (const row of rows) {
    const before = await heldProject(unit.db, workspaceId, row.project_id);
    await unit.db.query("DELETE FROM project_people WHERE project_id = $1 AND user_id = $2", [row.project_id, userId]);
    await announceProject(unit, workspaceId, row.project_id, "project.people", before);
  }
}

async function requireAnotherOwner(db: pg.PoolClient, workspaceId: string, member: Member): Promise<void> {
  if (member.role !== "owner") return;
  const { rows } = await db.query("SELECT count(*)::int AS n FROM members WHERE workspace_id = $1 AND role = 'owner'", [workspaceId]);
  if (rows[0].n < 2) throw new Refusal(400, "last_owner", "a workspace keeps at least one owner");
}

const RANK: Record<Role, number> = { guest: 0, member: 1, admin: 2, owner: 3 };
const invites = (role: Role): boolean => role === "owner" || role === "admin";

/** The join link and waiting invitations that end with somebody's place; `left` is the role they keep, null where they are put out. */
async function endInvites(db: pg.PoolClient, workspaceId: string, member: Member, left: Role | null, putOut: boolean): Promise<void> {
  if (putOut) await db.query("DELETE FROM links WHERE workspace_id = $1", [workspaceId]);
  else {
    const higher = left === null ? [] : (Object.keys(RANK) as Role[]).filter((role) => RANK[role] > RANK[left]);
    await db.query("DELETE FROM links WHERE workspace_id = $1 AND (created_by = $2 OR role = ANY($3))", [workspaceId, member.userId, higher]);
  }
  if (left === null || (invites(member.role) && !invites(left))) await db.query("DELETE FROM invitations WHERE workspace_id = $1 AND invited_by = $2 AND state = 'pending'", [workspaceId, member.userId]);
}

async function expel(feed: Feed, unit: Unit, workspaceId: string, member: Member, tell: Tell, putOut = false): Promise<void> {
  await requireAnotherOwner(unit.db, workspaceId, member);
  await endInvites(unit.db, workspaceId, member, null, putOut);
  await depart(unit, workspaceId, member.userId, tell, member.userId);
  await unassign(unit, workspaceId, member.userId);
  await dropPersonProperties(unit, workspaceId, member.userId);
  await forget(unit, workspaceId, member.userId);
  await unplace(unit, workspaceId, member.userId);
  await dropPersonViews(unit, workspaceId, member.userId, true);
  await unit.db.query("DELETE FROM project_followers WHERE workspace_id = $1 AND user_id = $2", [workspaceId, member.userId]);
  await unit.db.query("DELETE FROM members WHERE workspace_id = $1 AND user_id = $2", [workspaceId, member.userId]);
  await unit.emit(workspaceId, "member.removed", { userId: member.userId, name: member.name, email: member.email, role: member.role });
  unit.after(() => feed.kick(workspaceId, member.userId, FEED_LEFT));
}

/** A deleted account leaves whatever its role: its workspace has been given another owner where it needed one. */
export async function expelDeleted(feed: Feed, unit: Unit, workspaceId: string, userId: string, tell: Tell): Promise<void> {
  await expel(feed, unit, workspaceId, await held(unit.db, workspaceId, userId), tell);
}

export async function leaveWorkspace(feed: Feed, workspaceId: string, userId: string, tell: Tell): Promise<void> {
  await feed.write(async (unit) => {
    await enter(unit, workspaceId, userId);
    await expel(feed, unit, workspaceId, await held(unit.db, workspaceId, userId), tell);
  });
}

export async function removeMember(feed: Feed, workspaceId: string, userId: string, gone: string, tell: Tell): Promise<void> {
  await feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin");
    const member = await held(unit.db, workspaceId, gone);
    if (member.role === "owner") need(sight, "owner");
    await expel(feed, unit, workspaceId, member, tell, gone !== userId);
  });
}

export async function changeRole(feed: Feed, workspaceId: string, userId: string, whom: string, role: Role, projects: string[] | null, tell: Tell): Promise<Member> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin");
    const member = await held(unit.db, workspaceId, whom);
    if (role === "owner" || member.role === "owner") need(sight, "owner");
    if (role !== "owner") await requireAnotherOwner(unit.db, workspaceId, member);
    const wanted = role === "guest" ? await requireProjects(unit.db, sight, projects) : null;
    const changed = role !== member.role;
    if (changed) await unit.db.query("UPDATE members SET role = $3, pinned_at = CASE WHEN $3 <> 'guest' THEN pinned_at END WHERE workspace_id = $1 AND user_id = $2", [workspaceId, whom, role]);
    if (changed && RANK[role] < RANK[member.role]) await endInvites(unit.db, workspaceId, member, role, false);
    if (changed && role === "guest") {
      await depart(unit, workspaceId, whom, tell);
      await dropPersonViews(unit, workspaceId, whom, false);
    }
    if (wanted !== null) await place(unit, sight, whom, wanted);
    if (changed || wanted !== null) await announceMember(unit, workspaceId, whom, "member.changed");
    if (changed) unit.after(() => feed.kick(workspaceId, whom, FEED_ROLE));
    return held(unit.db, workspaceId, whom);
  });
}

export async function setGuestProjects(feed: Feed, workspaceId: string, userId: string, whom: string, projects: string[] | null): Promise<Member> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin");
    const member = await held(unit.db, workspaceId, whom);
    if (member.role !== "guest") throw new Refusal(409, "not_a_guest", "only a guest has a list of projects");
    await place(unit, sight, whom, await requireProjects(unit.db, sight, projects));
    await announceMember(unit, workspaceId, whom, "member.changed");
    return held(unit.db, workspaceId, whom);
  });
}
