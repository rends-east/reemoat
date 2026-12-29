import { ApiError } from "../../http";
import { projectRights, rightsOf } from "../roles";
import { localDay } from "../ties";
import type { Access, Project, ProjectStatus, Role, Task } from "../types";

export const PROJECT_STATUS_NAME: Record<ProjectStatus, string> = { planned: "Planned", in_progress: "In progress", paused: "Paused", completed: "Completed", cancelled: "Cancelled" };

export const ACCESS_NAME: Record<Access, string> = { workspace: "Open to the workspace", private: "Private" };
export const accessItems = (Object.keys(ACCESS_NAME) as Access[]).map((value) => ({ value, label: ACCESS_NAME[value] }));

const REFUSALS: Record<string, string> = {
  project_archived: "That project is archived, so no task can be made in it or moved into it. Restore it first, or choose another.",
  project_not_archived: "That project is not archived, so there is nothing to restore.",
};

export const projectRefusal = (cause: unknown): string | null => (ApiError.isApiError(cause) ? (REFUSALS[cause.code] ?? null) : null);

/** Cancelled tasks count on neither side. */
export function progressOf({ progress }: Pick<Project, "progress">): { done: number; total: number } {
  return { done: progress.done, total: progress.total - progress.cancelled };
}

export const late = (project: Pick<Project, "dueOn" | "status">, now: number): boolean =>
  project.dueOn !== null && project.status !== "completed" && project.status !== "cancelled" && project.dueOn < localDay(now);

/** Completed and cancelled work has left the side panel and the pickers. */
export const finished = (project: Pick<Project, "status">): boolean => project.status === "completed" || project.status === "cancelled";

/** The projects new work may go to, and the one already held. */
export const offered = (projects: readonly Project[], held: string | null): Project[] => projects.filter((one) => one.id === held || (!one.archived && !finished(one)));

/** What a picker offers, the one a task is already in staying named. */
export function pickable(projects: readonly Project[], held: string | null): { value: string; label: string }[] {
  return offered(projects, held).map((one) => ({ value: one.id, label: one.archived ? `${one.name} (archived)` : one.name }));
}

export interface ProjectCan {
  /** Its name, fields and archive. */
  edit: boolean;
  lead: boolean;
  remove: boolean;
}

export function projectCan(role: Role, me: string, project: Pick<Project, "access" | "mine" | "manager" | "createdBy">): ProjectCan {
  const rights = rightsOf(role);
  const edit = projectRights(role, me, project).rename;
  return {
    edit,
    lead: edit && (project.access === "workspace" || projectRights(role, me, project).people),
    remove: rights.write && (rights.people || project.createdBy === me) && (project.access === "workspace" || project.mine),
  };
}

/** Deleting the tasks too takes an owner or admin, unless every one of them is the asker's own. */
export function mayDeleteAll(role: Role, me: string, project: Pick<Project, "id" | "progress">, tasks: readonly Pick<Task, "projectId" | "createdBy">[]): boolean {
  if (rightsOf(role).people) return true;
  const own = tasks.filter((task) => task.projectId === project.id && task.createdBy === me).length;
  return rightsOf(role).write && own >= project.progress.total;
}

export const countWords = (count: number): string => `${count} ${count === 1 ? "task" : "tasks"}`;
