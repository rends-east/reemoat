import { ApiError } from "../http";
import type { TeamClient } from "./api";
import type { Project, ProjectFolder, Task } from "./types";

type ProjectCalls = Pick<TeamClient, "projects" | "projectFolders" | "createProjectFolder" | "renameProjectFolder" | "moveProjectFolder" | "deleteProjectFolder" | "fileProject" | "createProject" | "patchProject" | "archiveProject" | "deleteProject">;

interface World {
  people: Pick<TeamClient, "createProject" | "patchProject" | "addPeople">;
  projects: Project[];
  folders: ProjectFolder[];
  tasks: Task[];
  publish(event: { kind: "folder.changed"; data: ProjectFolder } | { kind: "folder.deleted"; data: { id: string } } | { kind: "project.created" | "project.changed"; data: Project } | { kind: "project.gone"; data: { id: string } }): void;
  changed(task: Task): void;
  erase(taskId: string): Promise<void>;
}

/** Projects of the stand-in: their fields, archive, deletion and the numbers of their tasks. */
export function demoProjects({ people, projects, folders, tasks, publish, changed, erase }: World): { calls: ProjectCalls; recount(): void; requireOpen(projectId: string | null): void } {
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
      createProject: async (w, name, access, fields) => {
        const { id } = await people.createProject(w, name, access);
        const made = Object.assign(find(id), fields);
        publish({ kind: "project.created", data: { ...made } });
        return { ...made };
      },
      patchProject: async (w, id, patch) => {
        const { name, access, people: added, ...fields } = patch;
        await people.patchProject(w, id, { name, access });
        const project = Object.assign(find(id), fields);
        if (project.access === "private" && fields.leadType === "person" && fields.leadId != null) await people.addPeople(w, id, [fields.leadId]);
        if (added !== undefined) await people.addPeople(w, id, added);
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
