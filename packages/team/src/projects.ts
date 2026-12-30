import type pg from "pg";
import { pauseAutopilots } from "./autopilots.js";
import { described, settleCheckin } from "./checkins.js";
import { transaction } from "./db.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { badRequest, newId, notFound, Refusal } from "./refusal.js";
import { longerThan, longText } from "./text.js";
import { ownerJoined } from "./notify.js";
import { guest, need, projectCondition, requireSight, seesProject, sightOf, type Sight } from "./sight.js";

export interface Project {
  id: string;
  name: string;
  /** One emoji. */
  icon: string | null;
  access: string;
  /** The caller is in its list. */
  mine: boolean;
  /** Of a private one: who, beside the owners and admins in its list, decides who else is. */
  manager: string | null;
  /** Not shown to a guest. */
  description?: string;
  status: string;
  priority: string;
  leadType: string | null;
  leadId: string | null;
  startOn: string | null;
  dueOn: string | null;
  archived: boolean;
  createdBy: string;
  /** Null for the workspace's default. */
  processId: string | null;
  /** The folder it is listed in; not told to a guest. */
  folderId?: string | null;
  progress: { total: number; done: number; cancelled: number };
}

export const PROJECT_STATUSES = ["planned", "in_progress", "paused", "completed", "cancelled"];
export const LEAD_TYPES = ["person", "agent"];

export interface ProjectFields {
  icon?: string | null;
  description?: string;
  status?: string;
  priority?: string;
  leadType?: string | null;
  leadId?: string | null;
  startOn?: string | null;
  dueOn?: string | null;
}

export const PROJECT_ACCESS = ["workspace", "private"];

const ABOUT_MAX = 8_000;

/** What an agent is told of a project: null unless each of `people` sees it, and no description where one is a guest. */
export async function toldProject(db: pg.PoolClient, workspaceId: string, projectId: string | null, people: string[]): Promise<{ id: string; name: string; description: string } | null> {
  const project = projectId === null ? undefined : (await db.query("SELECT id, access, name, description FROM projects WHERE id = $1", [projectId])).rows[0];
  if (project === undefined) return null;
  let outsider = false;
  for (const person of people) {
    const sight = await sightOf(db, workspaceId, person);
    if (sight === null || !seesProject(sight, project as { id: string; access: string })) return null;
    outsider ||= guest(sight);
  }
  const text = outsider ? "" : String(project.description).trim();
  return { id: project.id as string, name: project.name as string, description: longerThan(text, ABOUT_MAX) ? `${[...text].slice(0, ABOUT_MAX).join("")}…` : text };
}

/** The list, the creator first and then by who has been in it longest: the first that is still a member manages. */
const MANAGER =
  "CASE WHEN p.access = 'private' THEN (SELECT pp.user_id FROM project_people pp WHERE pp.project_id = p.id " +
  "ORDER BY (pp.user_id = p.created_by) DESC, pp.added_at, pp.user_id LIMIT 1) END AS manager";

const PEOPLE = "ARRAY(SELECT pp.user_id FROM project_people pp WHERE pp.project_id = p.id ORDER BY pp.added_at, pp.user_id) AS people";
const PROGRESS =
  "(SELECT json_build_object('total', count(*), 'done', count(*) FILTER (WHERE k.category = 'done'), 'cancelled', count(*) FILTER (WHERE k.category = 'closed')) " +
  "FROM tasks k WHERE k.project_id = p.id) AS progress";
const FIELDS =
  'p.icon, p.description, p.status, p.priority, p.lead_type AS "leadType", p.lead_id AS "leadId", p.start_on AS "startOn", p.due_on AS "dueOn", p.archived, p.created_by AS "createdBy", p.process_id AS "processId", p.folder_id AS "folderId"';
const SELECT = `SELECT p.id, p.name, p.access, ${MANAGER}, ${PEOPLE}, ${FIELDS}, ${PROGRESS} FROM projects p`;

type Held = Required<Omit<Project, "mine">> & { people: string[] };

export function shownProject(sight: Sight, row: Held): Project {
  const { people: _people, description, folderId, ...shown } = row;
  return { ...shown, mine: sight.listed.has(row.id), ...(guest(sight) ? {} : { description, folderId }) };
}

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
  const { people, ...fields } = row;
  const data = { ...fields, ...(kind === "project.people" ? { people } : {}) };
  await unit.emit(workspaceId, kind, data, before === undefined ? {} : { before: { access: before.access, people: before.people } });
  unit.defer(`checkin ${projectId}`, () => settleCheckin(unit, projectId));
}

export const heldProject = held;
export const seenHeldProject = seen;

/** Its numbers may have changed: said once, at the end of the write. */
export function progressed(unit: Unit, workspaceId: string, projectId: string | null): void {
  if (projectId === null) return;
  unit.defer(`progress ${projectId}`, async () => {
    if ((await unit.db.query("SELECT 1 FROM projects WHERE id = $1", [projectId])).rowCount !== 0) await announceProject(unit, workspaceId, projectId, "project.changed");
  });
}

/** Writes what was sent of the fields; the lead starts and stops nothing. */
async function setFields(unit: Unit, sight: Sight, before: Held, after: { access: string }, change: ProjectFields): Promise<void> {
  const gone = change.leadType === null || change.leadId === null;
  const leadType = gone ? null : (change.leadType ?? before.leadType);
  const leadId = gone ? null : (change.leadId ?? before.leadId);
  if ((leadType === null) !== (leadId === null)) throw badRequest("a lead is a leadType and a leadId");
  if (leadType !== before.leadType || leadId !== before.leadId) {
    if (after.access === "private") needManager(sight, { ...before, access: "private", manager: before.manager ?? sight.userId });
    if (leadType !== null) {
      const found =
        leadType === "person"
          ? await unit.db.query("SELECT 1 FROM members WHERE workspace_id = $1 AND user_id = $2", [sight.workspaceId, leadId])
          : await unit.db.query("SELECT h.removed_at FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.workspace_id = $1 AND a.id = $2 AND NOT a.archived AND NOT a.builder", [sight.workspaceId, leadId]);
      if (found.rowCount === 0) throw notFound();
      if (leadType === "agent" && found.rows[0].removed_at !== null) throw new Refusal(403, "agent_runtime_required", "the machine of that agent was removed");
      if (leadType === "person" && after.access === "private") await addPeople(unit.db, before.id, [leadId as string]);
    }
  }
  if (change.description !== undefined && change.description !== before.description) await described(unit.db, before.id);
  await unit.db.query("UPDATE projects SET description = $2, status = $3, priority = $4, lead_type = $5, lead_id = $6, start_on = $7, due_on = $8, icon = $9 WHERE id = $1", [
    before.id,
    change.description === undefined ? before.description : longText(change.description, "description", before.description),
    change.status ?? before.status,
    change.priority ?? before.priority,
    leadType,
    leadId,
    change.startOn === undefined ? before.startOn : change.startOn,
    change.dueOn === undefined ? before.dueOn : change.dueOn,
    change.icon === undefined ? before.icon : change.icon,
  ]);
}

export async function archiveProject(feed: Feed, workspaceId: string, userId: string, projectId: string, archived: boolean): Promise<Project> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin", "member");
    const before = await seen(unit.db, sight, projectId);
    if (before.archived === archived) throw new Refusal(409, archived ? "project_archived" : "project_not_archived", archived ? "that project is archived" : "that project is not archived");
    await unit.db.query("UPDATE projects SET archived = $2 WHERE id = $1", [projectId, archived]);
    await announceProject(unit, workspaceId, projectId, "project.changed");
    if (archived) await pauseAutopilots(unit, workspaceId, { project: projectId });
    return shownProject(sight, await held(unit.db, workspaceId, projectId));
  });
}

export async function addPeople(db: pg.PoolClient, projectId: string, people: string[], now = Date.now()): Promise<void> {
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
      const followed = new Set((await db.query("SELECT project_id FROM project_followers WHERE workspace_id = $1 AND user_id = $2", [workspaceId, userId])).rows.map((row) => row.project_id as string));
      return (rows as Held[]).map((row) => ({ ...shownProject(sight, row), following: followed.has(row.id) }));
    },
    reading,
  );
}

export async function readProject(pool: pg.Pool, workspaceId: string, userId: string, projectId: string): Promise<Project> {
  return transaction(
    pool,
    async (db) => {
      const sight = await requireSight(db, workspaceId, userId);
      const row = await seen(db, sight, projectId);
      const following = (await db.query("SELECT 1 FROM project_followers WHERE project_id = $1 AND user_id = $2", [projectId, userId])).rowCount !== 0;
      return { ...shownProject(sight, row), following };
    },
    reading,
  );
}

/** `more` is what else is made with it, in the same write. */
export async function createProject(
  feed: Feed,
  workspaceId: string,
  userId: string,
  name: string,
  access: string,
  fields: ProjectFields,
  more: (unit: Unit, projectId: string) => Promise<void> = async () => {},
): Promise<Project> {
  return feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner", "admin", "member");
    const id = newId("p");
    await unit.db.query("INSERT INTO projects (id, workspace_id, name, access, created_by, created_at) VALUES ($1, $2, $3, $4, $5, $6)", [id, workspaceId, name, access, userId, Date.now()]);
    if (access === "private") await addPeople(unit.db, id, [userId]);
    const made = await requireSight(unit.db, workspaceId, userId);
    await setFields(unit, made, await held(unit.db, workspaceId, id), { access }, fields);
    await announceProject(unit, workspaceId, id, "project.created");
    await more(unit, id);
    const sight = await requireSight(unit.db, workspaceId, userId);
    return shownProject(sight, await held(unit.db, workspaceId, id));
  });
}

export async function changeProject(
  feed: Feed,
  workspaceId: string,
  userId: string,
  projectId: string,
  change: ProjectFields & { name?: string; access?: string; people?: string[]; dropPeople?: string[] },
): Promise<Project> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin", "member");
    const before = await seen(unit.db, sight, projectId);
    const access = change.access ?? before.access;
    const people = change.people ?? [];
    const gone = [...new Set(change.dropPeople ?? [])];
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
    const closing = access === "private" && before.access === "workspace";
    // Closing is an owner's or an admin's, who is then in the list and manages it.
    if (gone.length > 0 && !closing) needManager(sight, before);
    if (gone.some((one) => people.includes(one))) throw new Refusal(400, "bad_people", "a person is added or taken out, not both");
    await unit.db.query("UPDATE projects SET name = $2, access = $3 WHERE id = $1", [projectId, change.name ?? before.name, access]);
    await addPeople(unit.db, projectId, closing ? [userId, ...people] : people);
    for (const one of gone) {
      if ((await unit.db.query("DELETE FROM project_people WHERE project_id = $1 AND user_id = $2", [projectId, one])).rowCount === 0) throw notFound();
    }
    await setFields(unit, await requireSight(unit.db, workspaceId, userId), await held(unit.db, workspaceId, projectId), { access }, change);
    if (closing) {
      const now = await held(unit.db, workspaceId, projectId);
      // Later than whoever closed it, who stays the first in the list.
      if (now.leadType === "person" && (await unit.db.query("SELECT 1 FROM members WHERE workspace_id = $1 AND user_id = $2", [workspaceId, now.leadId])).rowCount !== 0) {
        await addPeople(unit.db, projectId, [now.leadId as string], Date.now() + 1);
      }
    }
    await announceProject(unit, workspaceId, projectId, "project.changed", before);
    if (people.length > 0 || gone.length > 0) await announceProject(unit, workspaceId, projectId, "project.people");
    const mine = await requireSight(unit.db, workspaceId, userId);
    return shownProject(mine, await held(unit.db, workspaceId, projectId));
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
    await addedPeople(unit, sight, before, people);
    return peopleIn(unit.db, workspaceId, projectId);
  });
}

async function addedPeople(unit: Unit, sight: Sight, before: Held, people: string[]): Promise<void> {
  needManager(sight, before);
  await requireMembers(unit.db, sight.workspaceId, people);
  await addPeople(unit.db, before.id, people);
  await announceProject(unit, sight.workspaceId, before.id, "project.people", before);
}

/** `addToProject` inside another write. */
export const peopleGiven = async (unit: Unit, sight: Sight, projectId: string, people: string[]): Promise<void> =>
  addedPeople(unit, sight, await seen(unit.db, sight, projectId), people);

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
      for (const row of rows as Held[]) projects.push({ id: row.id, name: row.name, icon: row.icon, access: row.access, people: await peopleIn(db, workspaceId, row.id) });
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
      await ownerJoined(unit, workspaceId, before, before.people, userId);
    }
    const sight = await requireSight(unit.db, workspaceId, userId);
    return shownProject(sight, await held(unit.db, workspaceId, projectId));
  });
}
