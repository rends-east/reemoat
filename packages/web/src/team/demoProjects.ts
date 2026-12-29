import { ApiError } from "../http";
import { addressProblem, refProblem, repoKey } from "./git/model";
import type { ResourceBody } from "./git/types";
import type { TeamClient } from "./api";
import { MACHINES, ME } from "./demoData";
import { folderName } from "./projects/PlaceDialog";
import { isEmoji } from "./reactions/words";
import type { PlaceBody, Project, ProjectFolder, ProjectPlace, Task } from "./types";

type ProjectCalls = Pick<TeamClient, "projects" | "projectFolders" | "createProjectFolder" | "renameProjectFolder" | "moveProjectFolder" | "deleteProjectFolder" | "fileProject" | "createProject" | "patchProject" | "archiveProject" | "deleteProject" | "projectPlaces" | "addPlace" | "changePlace" | "removePlace">;

interface World {
  people: Pick<TeamClient, "createProject" | "patchProject" | "addPeople" | "removePerson" | "projectPeople">;
  projects: Project[];
  folders: ProjectFolder[];
  tasks: Task[];
  publish(event: { kind: "folder.changed"; data: ProjectFolder } | { kind: "folder.deleted"; data: { id: string } } | { kind: "project.created" | "project.changed"; data: Project } | { kind: "project.gone"; data: { id: string } }): void;
  changed(task: Task): void;
  erase(taskId: string): Promise<void>;
  addResource(projectId: string, body: ResourceBody): Promise<unknown>;
  choose(projectId: string, processId: string): Promise<unknown>;
}

/** Projects of the stand-in: their fields, archive, deletion and the numbers of their tasks. */
export function demoProjects({ people, projects, folders, tasks, publish, changed, erase, addResource, choose }: World): { calls: ProjectCalls; recount(): void; requireOpen(projectId: string | null): void } {
  const progress = (id: string): Project["progress"] => {
    const own = tasks.filter((task) => task.projectId === id);
    return { total: own.length, done: own.filter((task) => task.status === "done").length, cancelled: own.filter((task) => task.status === "cancelled").length };
  };
  const find = (id: string): Project => {
    const found = projects.find((one) => one.id === id);
    if (found === undefined) throw new ApiError(404, "not_found", "No such project");
    return found;
  };
  const say = (project: Project): Project => {
    project.progress = progress(project.id);
    publish({ kind: "project.changed", data: { ...project } });
    return { ...project };
  };
  for (const project of projects) project.progress = progress(project.id);
  let made = 0;
  const folder = (id: string): ProjectFolder => {
    const found = folders.find((one) => one.id === id);
    if (found === undefined) throw new ApiError(404, "not_found", "No such folder");
    return found;
  };
  const free = (parentId: string | null, names: string[], but: string | null): void => {
    const taken = new Set(folders.filter((one) => one.parentId === parentId && one.id !== but).map((one) => one.name.toLowerCase()));
    if (names.some((name) => taken.has(name.toLowerCase()))) throw new ApiError(409, "name_taken", "a folder of that name is already there");
  };
  const told = (one: ProjectFolder): ProjectFolder => {
    publish({ kind: "folder.changed", data: { ...one } });
    return { ...one };
  };
  const below = (id: string, parentId: string | null): boolean => parentId !== null && (parentId === id || below(id, folder(parentId).parentId));
  const places = new Map<string, ProjectPlace[]>([["p_web", [{ id: "pl_1", machineId: "m_mira", machineName: "mira-laptop", label: "site", path: "/home/mira/site", mode: "worktree" }]]]);
  const machine = (id: string) => MACHINES.find((one) => one.id === id);
  const checked = (body: PlaceBody, detail?: { at: number; field: string }): void => {
    const on = machine(body.machineId);
    if (on === undefined) throw new ApiError(404, "machine_not_found", "no such machine", detail);
    if (!on.mine) throw new ApiError(403, "machine_not_yours", "only the machine's person adds a folder on it", detail);
    if (!/^(\/|[A-Za-z]:\\)/.test(body.path) || body.path.length > 4096) throw new ApiError(400, "bad_request", "path is not absolute", detail);
  };
  const keep = (projectId: string, body: PlaceBody): ProjectPlace => {
    const one = { id: `pl_${++made + 1}`, machineId: body.machineId, machineName: machine(body.machineId)?.name ?? "", label: body.label?.trim() || folderName(body.path), path: body.path, mode: body.mode };
    places.set(projectId, [...(places.get(projectId) ?? []), one]);
    return { ...one };
  };
  return {
    recount: () => {
      for (const project of projects) if (JSON.stringify(project.progress) !== JSON.stringify(progress(project.id))) say(project);
    },
    requireOpen: (projectId) => {
      if (projectId !== null && find(projectId).archived) throw new ApiError(409, "project_archived", "that project is archived");
    },
    calls: {
      projects: async () => projects.map((one) => ({ ...one, progress: progress(one.id) })),
      projectFolders: async () => folders.map((one) => ({ ...one })),
      createProjectFolder: async (_w, name, parentId) => {
        free(parentId, [name], null);
        const one = { id: `pf_${++made}`, parentId, name };
        folders.push(one);
        return told(one);
      },
      renameProjectFolder: async (_w, id, name) => {
        const one = folder(id);
        free(one.parentId, [name], id);
        one.name = name;
        return told(one);
      },
      moveProjectFolder: async (_w, id, parentId) => {
        const one = folder(id);
        if (below(id, parentId)) throw new ApiError(400, "folder_cycle", "a folder does not go inside itself");
        free(parentId, [one.name], id);
        one.parentId = parentId;
        return told(one);
      },
      deleteProjectFolder: async (_w, id) => {
        const gone = folder(id);
        const children = folders.filter((one) => one.parentId === id);
        free(gone.parentId, children.map((one) => one.name), id);
        folders.splice(folders.indexOf(gone), 1);
        for (const child of children) {
          child.parentId = gone.parentId;
          told(child);
        }
        for (const project of projects.filter((one) => one.folderId === id)) {
          project.folderId = gone.parentId;
          say(project);
        }
        publish({ kind: "folder.deleted", data: { id } });
      },
      fileProject: async (_w, id, folderId) => {
        if (folderId !== null) folder(folderId);
        const project = find(id);
        project.folderId = folderId;
        return say(project);
      },
      projectPlaces: async (_w, id) =>
        (places.get(find(id).id) ?? []).map((one) => ({ ...one, machineName: machine(one.machineId)?.name ?? one.machineName, path: machine(one.machineId)?.mine === true ? one.path : null })),
      addPlace: async (_w, id, body) => {
        checked(body);
        if ((places.get(find(id).id) ?? []).some((one) => one.machineId === body.machineId)) throw new ApiError(409, "place_exists", "one folder a machine");
        const one = keep(id, body);
        say(find(id));
        return one;
      },
      changePlace: async (_w, id, placeId, body) => {
        const one = (places.get(id) ?? []).find((each) => each.id === placeId);
        if (one === undefined) throw new ApiError(404, "not_found", "No such folder");
        if (machine(one.machineId)?.mine !== true) throw new ApiError(403, "forbidden", "only the machine's person changes this folder");
        Object.assign(one, { path: body.path, mode: body.mode, label: body.label?.trim() || folderName(body.path) });
        say(find(id));
        return { ...one };
      },
      removePlace: async (_w, id, placeId) => {
        places.set(find(id).id, (places.get(id) ?? []).filter((one) => one.id !== placeId));
        say(find(id));
      },
      createProject: async (w, name, access, fields) => {
        const { repos = [], places: folders_ = [], processId, folderId, people: added = [], openLead: _open, ...own } = fields ?? {};
        for (const [at, place] of folders_.entries()) checked(place, { at, field: "places" });
        if (own.icon != null && !isEmoji(own.icon)) throw new ApiError(400, "bad_icon", "emoji must be one emoji");
        const keys = new Set<string>();
        for (const [at, repo] of repos.entries()) {
          const bad = addressProblem(repo.url);
          if (bad !== null) throw new ApiError(400, "bad_request", bad, { at });
          if (repo.ref !== undefined && refProblem(repo.ref) !== null) throw new ApiError(400, "bad_request", "ref is not a name git takes", { at });
          const key = repoKey(repo.url) ?? repo.url;
          if (keys.has(key)) throw new ApiError(409, "repo_listed", "the project has that repository already", { at });
          keys.add(key);
        }
        if (folderId != null) folder(folderId);
        const { id } = await people.createProject(w, name, access);
        const made = Object.assign(find(id), own, folderId != null && { folderId });
        const lead = access === "private" && own.leadType === "person" && own.leadId != null ? [own.leadId] : [];
        const listed = (await people.projectPeople(w, id)).map((one) => one.userId);
        const more = [...new Set([...added, ...lead])].filter((one) => !listed.includes(one));
        if (more.length > 0) await people.addPeople(w, id, more);
        for (const place of folders_) keep(id, place);
        for (const repo of repos) await addResource(id, { type: "repo", url: repo.url, label: null, ref: repo.ref ?? null, defaultBranch: null, sparsePaths: repo.folders ?? null });
        publish({ kind: "project.created", data: { ...made } });
        if (processId != null && processId !== "default") await choose(id, processId);
        return { ...made };
      },
      patchProject: async (w, id, patch) => {
        const { name, access, people: added = [], dropPeople = [], ...fields } = patch;
        if (fields.icon != null && !isEmoji(fields.icon)) throw new ApiError(400, "bad_icon", "emoji must be one emoji");
        const before = find(id).access;
        await people.patchProject(w, id, { name, access });
        const project = Object.assign(find(id), fields);
        const listed = async (): Promise<string[]> => (await people.projectPeople(w, id)).map((one) => one.userId);
        const lead = project.access === "private" && project.leadType === "person" && project.leadId != null && (before !== "private" || fields.leadId != null) ? [project.leadId] : [];
        const now = await listed();
        const more = [...new Set([...added, ...lead])].filter((one) => !now.includes(one) && !dropPeople.includes(one));
        if (more.length > 0) await people.addPeople(w, id, more);
        for (const one of dropPeople) await people.removePerson(w, id, one);
        if (dropPeople.includes(ME) && project.access === "private") project.mine = false;
        return say(project);
      },
      archiveProject: async (_w, id, archived) => {
        const project = find(id);
        if (project.archived === archived) {
          throw new ApiError(409, archived ? "project_archived" : "project_not_archived", archived ? "that project is archived" : "that project is not archived");
        }
        project.archived = archived;
        return say(project);
      },
      deleteProject: async (_w, id, choice) => {
        const project = find(id);
        const own = tasks.filter((task) => task.projectId === id);
        if (choice === null && project.access === "private" && own.length > 0) throw new ApiError(409, "private_tasks", "say what becomes of its tasks", { count: own.length });
        projects.splice(projects.indexOf(project), 1);
        for (const task of own) {
          if (choice === "delete") await erase(task.id);
          else {
            task.projectId = null;
            changed(task);
          }
        }
        publish({ kind: "project.gone", data: { id } });
      },
    },
  };
}
