import type { Route } from "../route";

export function presetOf(route: Pick<Route, "section" | "page" | "id">, views: readonly { id: string; scope: string; projectId?: string | null }[] | null, projects: readonly { id: string; archived: boolean }[]): { projectId?: string } {
  if (route.section !== "work" || route.id === null) return {};
  const id = route.page === "projects" || route.page === "of" ? route.id : route.page === "views" ? views?.find((one) => one.id === route.id && one.scope === "project")?.projectId : undefined;
  return id != null && projects.some((one) => one.id === id && !one.archived) ? { projectId: id } : {};
}
