import { byPosition, closed } from "../ties";
import { isActive, STATUSES, type Priority, type Task, type TaskStatus } from "../types";

export type ViewName = "all" | "mine" | "working";
export type SortKey = "manual" | "updated" | "priority" | "title";

export interface BoardView {
  name: ViewName;
  assignee: string | null;
  priority: Priority | null;
  project: string | null;
  sort: SortKey;
  hidden: readonly TaskStatus[];
  description: boolean;
}

export const DEFAULT_VIEW: BoardView = { name: "all", assignee: null, priority: null, project: null, sort: "manual", hidden: ["cancelled"], description: false };

export const VIEW_NAME: Record<ViewName, string> = { all: "All tasks", mine: "My tasks", working: "Working now" };
export const SORT_NAME: Record<SortKey, string> = { manual: "Manual order", updated: "Last updated", priority: "Priority", title: "Title" };
export const NOBODY = "nobody";

export const working = (task: Task): boolean => isActive(task.run) && task.run?.status === "running";

export function visible(tasks: readonly Task[], view: BoardView, me: string | null): Task[] {
  return tasks.filter(
    (task) =>
      (view.name !== "mine" || me === null || task.createdBy === me || task.personId === me) &&
      (view.name !== "working" || working(task)) &&
      (view.assignee === null || (view.assignee === NOBODY ? task.agentId === null && (task.personId ?? null) === null : task.agentId === view.assignee || task.personId === view.assignee)) &&
      (view.priority === null || task.priority === view.priority) &&
      (view.project === null || (view.project === NOBODY ? task.projectId === null : task.projectId === view.project)),
  );
}

const RANK: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 };

function compare(a: Task, b: Task, sort: SortKey): number {
  if (sort === "manual") return byPosition(a, b);
  if (sort === "title") return a.title.localeCompare(b.title);
  const rank = sort === "priority" ? RANK[a.priority ?? "none"] - RANK[b.priority ?? "none"] : 0;
  return rank || b.updatedAt - a.updatedAt;
}

export const sorted = (tasks: Task[], sort: SortKey): Task[] => [...tasks].sort((a, b) => compare(a, b, sort));

/** Where a card dropped on a column will stand in it: a drop is an update, so it counts as the newest. */
export function dropIndex(column: readonly Task[], card: Task, sort: SortKey): number {
  const landed = { ...card, updatedAt: Number.MAX_SAFE_INTEGER };
  const others = sorted(column.filter((one) => one.id !== card.id), sort);
  const at = others.findIndex((one) => compare(landed, one, sort) <= 0);
  return at < 0 ? others.length : at;
}

/** A closed column only grows, so it is drawn in pieces; a long open one too. */
export const pageOf = (status: TaskStatus): number => (closed(status) ? 30 : 100);

export const columns = (view: BoardView): TaskStatus[] => STATUSES.filter((status) => !view.hidden.includes(status));

/** The view is kept for the life of the page, so opening a task and coming back changes nothing. */
let held = DEFAULT_VIEW;
export const heldView = (): BoardView => held;
export function holdView(next: BoardView): BoardView {
  held = next;
  return next;
}
