import { href } from "../route";

export type ProjectTab = "overview" | "tasks" | "activity";

const KEY = "reemoat.team.projectTab";

export function lastTab(): ProjectTab {
  try {
    const held = window.localStorage.getItem(KEY);
    return held === "overview" || held === "activity" ? held : "tasks";
  } catch {
    return "tasks";
  }
}

export function keepTab(tab: ProjectTab): void {
  try {
    window.localStorage.setItem(KEY, tab);
  } catch {}
}

export const tabHref = (id: string, tab: ProjectTab): string => (tab === "tasks" ? href.projectTasks(id) : tab === "activity" ? href.projectActivity(id) : href.project(id));

export const projectHref = (id: string): string => tabHref(id, lastTab());
