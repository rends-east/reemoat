import { DEFAULT } from "./boards.js";
import type { Feed, Unit } from "./feed.js";
import { filed } from "./folders.js";
import { resourceGiven } from "./gitrepos.js";
import { placeGiven } from "./places.js";
import { chosen } from "./processes.js";
import { createProject, peopleGiven, type Project, type ProjectFields } from "./projects.js";
import { badRequest, Refusal } from "./refusal.js";
import { requireSight, type Sight } from "./sight.js";

/** What a project may be made with beside its fields; each needs the right its own route does. */
export interface Extras {
  repos: unknown;
  places: unknown;
  processId: string | null;
  folderId: unknown;
  people: string[];
}

async function repoGiven(unit: Unit, sight: Sight, projectId: string, one: unknown, at: number): Promise<void> {
  try {
    if (typeof one !== "object" || one === null || Array.isArray(one)) throw badRequest("a repository is {url, folders?}");
    const read = one as Record<string, unknown>;
    await resourceGiven(unit, sight, projectId, { ...read, type: "repo", sparsePaths: read["folders"] ?? read["sparsePaths"] });
  } catch (error) {
    if (error instanceof Refusal) throw new Refusal(error.status, error.code, error.message, { at });
    throw error;
  }
}

async function folderGiven(unit: Unit, sight: Sight, projectId: string, one: unknown, at: number): Promise<void> {
  try {
    if (typeof one !== "object" || one === null || Array.isArray(one)) throw badRequest("a folder is {machineId, path, mode?, label?}");
    await placeGiven(unit, sight, projectId, one as Record<string, unknown>);
  } catch (error) {
    if (error instanceof Refusal) throw new Refusal(error.status, error.code, error.message, { at, field: "places" });
    throw error;
  }
}

/** All of it or nothing, told as if done one by one. */
export function makeProject(feed: Feed, workspaceId: string, userId: string, name: string, access: string, fields: ProjectFields, extras: Extras): Promise<Project> {
  const repos = extras.repos ?? [];
  if (!Array.isArray(repos)) throw badRequest("repos is a list of {url, folders?}");
  const places = extras.places ?? [];
  if (!Array.isArray(places)) throw badRequest("places is a list of {machineId, path, mode?, label?}");
  return createProject(feed, workspaceId, userId, name, access, fields, async (unit, projectId) => {
    const sight = await requireSight(unit.db, workspaceId, userId);
    if (extras.people.length > 0) await peopleGiven(unit, sight, projectId, extras.people);
    for (const [at, one] of repos.entries()) await repoGiven(unit, sight, projectId, one, at);
    for (const [at, one] of places.entries()) await folderGiven(unit, sight, projectId, one, at);
    if (extras.folderId !== undefined && extras.folderId !== null) await filed(unit, sight, { projectId, folderId: extras.folderId });
    // The default is what it has already, and nobody's to choose.
    if (extras.processId !== null && extras.processId !== DEFAULT) await chosen(unit, sight, projectId, extras.processId, undefined, false);
  });
}
