import type pg from "pg";
import { transaction } from "./db.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { badRequest, newId, notFound, Refusal } from "./refusal.js";
import { guest, need, projectCondition, requireSight, seesProject, type Sight } from "./sight.js";

export interface Project {
  id: string;
  name: string;
  access: string;
  /** The caller is in its list. */
  mine: boolean;
  /** Of a private one: who, beside the owners and admins in its list, decides who else is. */
  manager: string | null;
}

export const PROJECT_ACCESS = ["workspace", "private"];

/** The list, the creator first and then by who has been in it longest: the first that is still a member manages. */
const MANAGER =
  "CASE WHEN p.access = 'private' THEN (SELECT pp.user_id FROM project_people pp WHERE pp.project_id = p.id " +
  "ORDER BY (pp.user_id = p.created_by) DESC, pp.added_at, pp.user_id LIMIT 1) END AS manager";

const PEOPLE = "ARRAY(SELECT pp.user_id FROM project_people pp WHERE pp.project_id = p.id ORDER BY pp.added_at, pp.user_id) AS people";
const SELECT = `SELECT p.id, p.name, p.access, ${MANAGER}, ${PEOPLE} FROM projects p`;

interface Held {
  id: string;
  name: string;
  access: string;
  manager: string | null;
  people: string[];
}

const projectOf = (sight: Sight, row: Held): Project => ({ id: row.id, name: row.name, access: row.access, mine: sight.listed.has(row.id), manager: row.manager });

async function held(db: pg.PoolClient, workspaceId: string, projectId: string): Promise<Held> {
  const row = (await db.query(`${SELECT} WHERE p.id = $1 AND p.workspace_id = $2`, [projectId, workspaceId])).rows[0];
  if (row === undefined) throw notFound();
  return row as Held;
}

async function seen(db: pg.PoolClient, sight: Sight, projectId: string): Promise<Held> {
  const row = await held(db, sight.workspaceId, projectId);
  if (!seesProject(sight, row)) throw notFound();
  return row;
}

const manages = (sight: Sight, project: Held): boolean => {
  if (guest(sight)) return false;
  const boss = sight.role === "owner" || sight.role === "admin";
  return project.access === "workspace" ? boss : sight.listed.has(project.id) && (boss || project.manager === sight.userId);
};

function needManager(sight: Sight, project: Held): void {
  if (!manages(sight, project)) throw new Refusal(403, "forbidden", "you do not manage who sees this project");
}

/** Every change of a project is told with what it was, so that who lost sight of it is told it is gone. */
export async function announceProject(unit: Unit, workspaceId: string, projectId: string, kind: "project.created" | "project.changed" | "project.people", before?: Held): Promise<void> {
  const row = await held(unit.db, workspaceId, projectId);
  const data = { id: row.id, name: row.name, access: row.access, manager: row.manager, ...(kind === "project.people" ? { people: row.people } : {}) };
  await unit.emit(workspaceId, kind, data, before === undefined ? {} : { before: { access: before.access, people: before.people } });
}

export const heldProject = held;

export async function addPeople(db: pg.PoolClient, projectId: string, people: string[]): Promise<void> {
  const now = Date.now();
  for (const userId of people) await db.query("INSERT INTO project_people (project_id, user_id, added_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [projectId, userId, now]);
}

async function requireMembers(db: pg.PoolClient, workspaceId: string, people: string[]): Promise<void> {
  const { rows } = await db.query("SELECT count(*)::int AS n FROM members WHERE workspace_id = $1 AND user_id = ANY($2)", [workspaceId, people]);
  if (rows[0].n !== new Set(people).size) throw new Refusal(400, "bad_people", "only members of the workspace can be added");
}

const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";

export async function listProjects(pool: pg.Pool, workspaceId: string, userId: string): Promise<Project[]> {
  return transaction(
    pool,
    async (db) => {
      const sight = await requireSight(db, workspaceId, userId);
      const params: unknown[] = [workspaceId];
      const { rows } = await db.query(`${SELECT} WHERE p.workspace_id = $1 AND ${projectCondition(sight, params, "p")} ORDER BY p.created_at, p.id`, params);
      return (rows as Held[]).map((row) => projectOf(sight, row));
    },
    reading,
  );
}

export async function createProject(feed: Feed, workspaceId: string, userId: string, name: string, access: string): Promise<Project> {
  return feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner", "admin", "member");
    const id = newId("p");
    await unit.db.query("INSERT INTO projects (id, workspace_id, name, access, created_by, created_at) VALUES ($1, $2, $3, $4, $5, $6)", [id, workspaceId, name, access, userId, Date.now()]);
    if (access === "private") await addPeople(unit.db, id, [userId]);
    await announceProject(unit, workspaceId, id, "project.created");
    const sight = await requireSight(unit.db, workspaceId, userId);
    return projectOf(sight, await held(unit.db, workspaceId, id));
  });
}

export async function changeProject(
  feed: Feed,
  workspaceId: string,
  userId: string,
  projectId: string,
  change: { name?: string; access?: string; people?: string[] },
): Promise<Project> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin", "member");
    const before = await seen(unit.db, sight, projectId);
    const access = change.access ?? before.access;
    const people = change.people ?? [];
    if (access !== before.access) {
      // Closing is an owner's or an admin's; opening is also the manager's.
      if (access === "private") need(sight, "owner", "admin");
      else needManager(sight, before);
    }
    if (people.length > 0) {
      if (access === "workspace" && before.access === "private") throw badRequest("nobody is added by opening a project");
      if (access === before.access) needManager(sight, before);
      await requireMembers(unit.db, workspaceId, people);
    }
    await unit.db.query("UPDATE projects SET name = $2, access = $3 WHERE id = $1", [projectId, change.name ?? before.name, access]);
    await addPeople(unit.db, projectId, access === "private" && before.access === "workspace" ? [userId, ...people] : people);
    await announceProject(unit, workspaceId, projectId, "project.changed", before);
    const mine = await requireSight(unit.db, workspaceId, userId);
    return projectOf(mine, await held(unit.db, workspaceId, projectId));
  });
}

export async function listPeople(pool: pg.Pool, workspaceId: string, userId: string, projectId: string): Promise<object[]> {
  return transaction(
    pool,
    async (db) => {
      const sight = await requireSight(db, workspaceId, userId);
      await seen(db, sight, projectId);
      need(sight, "owner", "admin", "member");
      return peopleIn(db, workspaceId, projectId);
    },
    reading,
  );
}

async function peopleIn(db: pg.PoolClient, workspaceId: string, projectId: string): Promise<object[]> {
  const { rows } = await db.query(
    'SELECT pp.user_id AS "userId", COALESCE(e.name, \'\') AS name, e.email, m.role FROM project_people pp ' +
      "JOIN members m ON m.user_id = pp.user_id AND m.workspace_id = $1 LEFT JOIN people e ON e.id = pp.user_id " +
      "WHERE pp.project_id = $2 ORDER BY pp.added_at, pp.user_id",
    [workspaceId, projectId],
  );
  return rows;
}

export async function addToProject(feed: Feed, workspaceId: string, userId: string, projectId: string, people: string[]): Promise<object[]> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin", "member");
    const before = await seen(unit.db, sight, projectId);
    needManager(sight, before);
    await requireMembers(unit.db, workspaceId, people);
    await addPeople(unit.db, projectId, people);
    await announceProject(unit, workspaceId, projectId, "project.people", before);
    return peopleIn(unit.db, workspaceId, projectId);
  });
}

export async function removeFromProject(feed: Feed, workspaceId: string, userId: string, projectId: string, gone: string): Promise<void> {
  await feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin", "member");
    const before = await seen(unit.db, sight, projectId);
    needManager(sight, before);
    const removed = await unit.db.query("DELETE FROM project_people WHERE project_id = $1 AND user_id = $2", [projectId, gone]);
    if (removed.rowCount === 0) throw notFound();
    await announceProject(unit, workspaceId, projectId, "project.people", before);
  });
}

/** An owner sees what private projects there are and who is in them, never what is inside. */
export async function listPrivate(pool: pg.Pool, workspaceId: string, userId: string): Promise<object[]> {
  return transaction(
    pool,
    async (db) => {
      need(await requireSight(db, workspaceId, userId), "owner");
      const { rows } = await db.query(`${SELECT} WHERE p.workspace_id = $1 AND p.access = 'private' ORDER BY p.created_at, p.id`, [workspaceId]);
      const projects: object[] = [];
      for (const row of rows as Held[]) projects.push({ id: row.id, name: row.name, access: row.access, people: await peopleIn(db, workspaceId, row.id) });
      return projects;
    },
    reading,
  );
}

export async function joinProject(feed: Feed, workspaceId: string, userId: string, projectId: string): Promise<Project> {
  return feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner");
    const before = await held(unit.db, workspaceId, projectId);
    if (before.access !== "private") throw new Refusal(400, "not_private", "that project is not private");
    if (!before.people.includes(userId)) {
      await addPeople(unit.db, projectId, [userId]);
      await announceProject(unit, workspaceId, projectId, "project.people", before);
    }
    const sight = await requireSight(unit.db, workspaceId, userId);
    return projectOf(sight, await held(unit.db, workspaceId, projectId));
  });
}
