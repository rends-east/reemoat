import { ApiError } from "../http";
import type { TeamClient } from "./api";
import type { Project, Task } from "./types";

type ProjectCalls = Pick<TeamClient, "projects" | "createProject" | "patchProject" | "archiveProject" | "deleteProject">;

interface World {
  people: Pick<TeamClient, "createProject" | "patchProject" | "addPeople">;
  projects: Project[];
  tasks: Task[];
  publish(event: { kind: "project.created" | "project.changed"; data: Project } | { kind: "project.gone"; data: { id: string } }): void;
  changed(task: Task): void;
  erase(taskId: string): Promise<void>;
}

/** Projects of the stand-in: their fields, archive, deletion and the numbers of their tasks. */
export function demoProjects({ people, projects, tasks, publish, changed, erase }: World): { calls: ProjectCalls; recount(): void; requireOpen(projectId: string | null): void } {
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
  return {
    recount: () => {
      for (const project of projects) if (JSON.stringify(project.progress) !== JSON.stringify(progress(project.id))) say(project);
    },
    requireOpen: (projectId) => {
      if (projectId !== null && find(projectId).archived) throw new ApiError(409, "project_archived", "that project is archived");
    },
    calls: {
      projects: async () => projects.map((one) => ({ ...one, progress: progress(one.id) })),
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
