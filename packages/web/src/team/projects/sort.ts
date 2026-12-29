/** The order a pressed column head gives the list of projects; no React. */
import type { Priority, Project, ProjectStatus } from "../types";
import { progressOf } from "./words.js";

export const SORT_BY = ["name", "status", "priority", "lead", "progress", "dates"] as const;
export type SortBy = (typeof SORT_BY)[number];
export type Sort = { by: SortBy; turned: boolean } | null;

const STATUS_AT: Record<ProjectStatus, number> = { planned: 0, in_progress: 1, paused: 2, completed: 3, cancelled: 4 };
const PRIORITY_AT: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 };

/** A first press sorts, a second turns it round, a third gives the person's own order back. */
export const pressed = (sort: Sort, by: SortBy): Sort => (sort?.by !== by ? { by, turned: false } : sort.turned ? null : { by, turned: true });

const words = (a: string, b: string): number => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });
const share = (project: Project): number | null => {
  const { done, total } = progressOf(project);
  return total === 0 ? null : done / total;
};

/** `leadName` answers null for a project with no lead. */
export function sorted(projects: readonly Project[], sort: Sort, leadName: (project: Project) => string | null): Project[] {
  if (sort === null) return [...projects];
  const value: Record<SortBy, (project: Project) => string | number | null> = {
    name: (one) => one.name,
    status: (one) => STATUS_AT[one.status],
    priority: (one) => (one.priority === "none" ? null : PRIORITY_AT[one.priority]),
    lead: leadName,
    progress: share,
    dates: (one) => one.dueOn ?? one.startOn,
  };
  const of = value[sort.by];
  const way = sort.turned ? -1 : 1;
  return [...projects].sort((a, b) => {
    const x = of(a);
    const y = of(b);
    // What has no value stands last whichever way the head is turned.
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return way * (typeof x === "number" ? x - (y as number) : words(x, y as string));
  });
}

const SLOT = "reemoat.team.projects.sort";

export function readSort(storage: Pick<Storage, "getItem"> | null): Sort {
  try {
    const held = JSON.parse(storage?.getItem(SLOT) ?? "null") as { by?: unknown; turned?: unknown } | null;
    return held !== null && SORT_BY.includes(held.by as SortBy) ? { by: held.by as SortBy, turned: held.turned === true } : null;
  } catch {
    // Unreadable or refused: the person's own order.
    return null;
  }
}

export function writeSort(storage: Pick<Storage, "setItem"> | null, sort: Sort): void {
  try {
    storage?.setItem(SLOT, JSON.stringify(sort));
  } catch {
    // Not remembered, which costs one press next time.
  }
}
