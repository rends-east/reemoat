import type pg from "pg";
import { actorSight, enterActor, type Actor } from "./actor.js";
import { transaction } from "./db.js";
import type { Feed, Unit } from "./feed.js";
import { announceProject, heldProject, seenHeldProject, shownProject, type Project } from "./projects.js";
import { badRequest, newId, notFound, Refusal } from "./refusal.js";
import { guest, need, type Sight } from "./sight.js";

/** A folder groups projects in a list; it grants and takes no access. */
export interface Folder {
  id: string;
  parentId: string | null;
  name: string;
}

const NAME_MAX = 64;
const SELECT = 'SELECT id, parent_id AS "parentId", name FROM project_folders';

function nameOf(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (name === "" || [...name].length > NAME_MAX || /\p{Cc}/u.test(name)) throw new Refusal(400, "bad_name", `a folder's name is 1 to ${NAME_MAX} characters`);
  return name;
}

function refOf(value: unknown, what: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || !/^\w{1,100}$/.test(value)) throw badRequest(`${what} is a folder's id or null`);
  return value;
}

const found = async (db: pg.PoolClient, workspaceId: string, id: string): Promise<Folder | undefined> =>
  (await db.query(`${SELECT} WHERE id = $1 AND workspace_id = $2`, [id, workspaceId])).rows[0];

async function held(db: pg.PoolClient, workspaceId: string, id: string): Promise<Folder> {
  const folder = await found(db, workspaceId, id);
  if (folder === undefined) throw notFound();
  return folder;
}

async function parentOf(db: pg.PoolClient, workspaceId: string, value: unknown): Promise<string | null> {
  const id = refOf(value, "parentId");
  if (id !== null && (await found(db, workspaceId, id)) === undefined) throw new Refusal(400, "parent_not_found", "there is no such parent folder");
  return id;
}

async function needFree(db: pg.PoolClient, workspaceId: string, parentId: string | null, names: string[], but: string | null): Promise<void> {
  const { rows } = await db.query(`${SELECT} WHERE workspace_id = $1 AND parent_id IS NOT DISTINCT FROM $2 AND id IS DISTINCT FROM $3`, [workspaceId, parentId, but]);
  const taken = new Set(rows.map((row) => (row.name as string).toLowerCase()));
  if (names.some((name) => taken.has(name.toLowerCase()))) throw new Refusal(409, "name_taken", "a folder of that name is already there");
}

/** Only members write, and every write holds the workspace's lock. */
async function writing<T>(feed: Feed, workspaceId: string, actor: Actor, work: (unit: Unit, sight: Sight) => Promise<T>): Promise<T> {
  return feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    need(sight, "owner", "admin", "member");
    return work(unit, sight);
  });
}

const told = (unit: Unit, workspaceId: string, folder: Folder): Promise<void> => unit.emit(workspaceId, "folder.changed", folder, { staff: true });

export async function listFolders(pool: pg.Pool, workspaceId: string, actor: Actor): Promise<{ folders: Folder[] }> {
  return transaction(
    pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      if (guest(sight)) return { folders: [] };
      return { folders: (await db.query(`${SELECT} WHERE workspace_id = $1 ORDER BY lower(name), id`, [workspaceId])).rows as Folder[] };
    },
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
  );
}

export const createFolder = (feed: Feed, workspaceId: string, actor: Actor, wanted: Record<string, unknown>): Promise<Folder> =>
  writing(feed, workspaceId, actor, async (unit) => {
    const name = nameOf(wanted["name"]);
    const parentId = await parentOf(unit.db, workspaceId, wanted["parentId"]);
    await needFree(unit.db, workspaceId, parentId, [name], null);
    const folder = { id: newId("pf"), parentId, name };
    await unit.db.query("INSERT INTO project_folders (id, workspace_id, parent_id, name, created_at) VALUES ($1, $2, $3, $4, $5)", [folder.id, workspaceId, parentId, name, Date.now()]);
    await told(unit, workspaceId, folder);
    return folder;
  });

export const renameFolder = (feed: Feed, workspaceId: string, actor: Actor, id: string, wanted: Record<string, unknown>): Promise<Folder> =>
  writing(feed, workspaceId, actor, async (unit) => {
    const before = await held(unit.db, workspaceId, id);
    const name = nameOf(wanted["name"]);
    if (name === before.name) return before;
    await needFree(unit.db, workspaceId, before.parentId, [name], id);
    await unit.db.query("UPDATE project_folders SET name = $2 WHERE id = $1", [id, name]);
    await told(unit, workspaceId, { ...before, name });
    return { ...before, name };
  });

export const moveFolder = (feed: Feed, workspaceId: string, actor: Actor, id: string, wanted: Record<string, unknown>): Promise<Folder> =>
  writing(feed, workspaceId, actor, async (unit) => {
    const before = await held(unit.db, workspaceId, id);
    if (wanted["parentId"] === undefined) throw badRequest("parentId is a folder's id or null");
    const parentId = await parentOf(unit.db, workspaceId, wanted["parentId"]);
    if (parentId === before.parentId) return before;
    const inside = await unit.db.query(
      "WITH RECURSIVE below(id) AS (SELECT $1::text UNION SELECT f.id FROM below b JOIN project_folders f ON f.parent_id = b.id) SELECT 1 FROM below WHERE id = $2",
      [id, parentId],
    );
    if (inside.rowCount !== 0) throw new Refusal(400, "folder_cycle", "a folder does not go inside itself");
    await needFree(unit.db, workspaceId, parentId, [before.name], id);
    await unit.db.query("UPDATE project_folders SET parent_id = $2 WHERE id = $1", [id, parentId]);
    await told(unit, workspaceId, { ...before, parentId });
    return { ...before, parentId };
  });

/** What was inside goes one level up; refused whole where a subfolder's name is taken there. */
export const deleteFolder = (feed: Feed, workspaceId: string, actor: Actor, id: string): Promise<void> =>
  writing(feed, workspaceId, actor, async (unit) => {
    const gone = await held(unit.db, workspaceId, id);
    const children = (await unit.db.query(`${SELECT} WHERE parent_id = $1`, [id])).rows as Folder[];
    await needFree(unit.db, workspaceId, gone.parentId, children.map((one) => one.name), id);
    await unit.db.query("UPDATE project_folders SET parent_id = $2 WHERE parent_id = $1", [id, gone.parentId]);
    const lifted = (await unit.db.query("UPDATE projects SET folder_id = $2 WHERE folder_id = $1 RETURNING id", [id, gone.parentId])).rows;
    await unit.db.query("DELETE FROM project_folders WHERE id = $1", [id]);
    for (const child of children) await told(unit, workspaceId, { ...child, parentId: gone.parentId });
    for (const project of lifted) await announceProject(unit, workspaceId, project.id as string, "project.changed");
    await unit.emit(workspaceId, "folder.deleted", { id }, { staff: true });
  });

export const fileProject = (feed: Feed, workspaceId: string, actor: Actor, wanted: Record<string, unknown>): Promise<Project> =>
  writing(feed, workspaceId, actor, (unit, sight) => filed(unit, sight, wanted));

/** `fileProject` inside another write, the right to it already asked. */
export async function filed(unit: Unit, sight: Sight, wanted: Record<string, unknown>): Promise<Project> {
  const { workspaceId } = sight;
  const projectId = wanted["projectId"];
  if (typeof projectId !== "string") throw badRequest("projectId is required");
  if (wanted["folderId"] === undefined) throw badRequest("folderId is a folder's id or null");
  const before = await seenHeldProject(unit.db, sight, projectId);
  const folderId = refOf(wanted["folderId"], "folderId");
  if (folderId !== null) await held(unit.db, workspaceId, folderId);
  if (folderId !== before.folderId) {
    await unit.db.query("UPDATE projects SET folder_id = $2 WHERE id = $1", [projectId, folderId]);
    await announceProject(unit, workspaceId, projectId, "project.changed");
  }
  return shownProject(sight, await heldProject(unit.db, workspaceId, projectId));
}
