/** What the palette offers before anything is typed, and how it ranks what is; no React, so the checks can run it. */
export interface Recent {
  type: "task" | "project" | "doc" | "chat";
  id: string;
}

export interface Shelf {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const RECENT_PREFIX = "reemoat.team.recent.";
const KEPT = 30;

export function readRecent(shelf: Shelf, w: string): Recent[] {
  try {
    const stored: unknown = JSON.parse(shelf.getItem(RECENT_PREFIX + w) ?? "[]");
    return Array.isArray(stored) ? stored.filter((one): one is Recent => typeof one?.id === "string" && ["task", "project", "doc", "chat"].includes(one?.type)) : [];
  } catch {
    return [];
  }
}

export function noteRecent(shelf: Shelf, w: string, opened: Recent): void {
  const rest = readRecent(shelf, w).filter((one) => one.type !== opened.type || one.id !== opened.id);
  try {
    shelf.setItem(RECENT_PREFIX + w, JSON.stringify([opened, ...rest].slice(0, KEPT)));
  } catch {
    // Without storage the palette simply has no recent rows.
  }
}

/** What an address opens, where it is one thing that can be opened again. */
export function openedBy(route: { section: string; page: string; id: string | null }): Recent | null {
  const { section, page, id } = route;
  if (id === null) return null;
  if (section === "chat") return { type: "chat", id };
  if (section === "docs") return page === "d" ? { type: "doc", id } : null;
  if (section !== "work") return null;
  return page === "task" ? { type: "task", id } : page === "projects" || page === "of" ? { type: "project", id } : null;
}

/** 0 exact, 1 the name's start, 2 a word's start, 3 inside; null for no match. */
export function rank(name: string, needle: string): number | null {
  const held = name.toLowerCase();
  const sought = needle.toLowerCase();
  const at = held.indexOf(sought);
  if (at < 0) return null;
  if (held === sought) return 0;
  if (at === 0) return 1;
  for (let next = at; next >= 0; next = held.indexOf(sought, next + 1)) if (/[^\p{L}\p{N}]/u.test(held[next - 1]!)) return 2;
  return 3;
}

interface Ranked {
  name: string;
  description?: string;
  status: string;
  archived: boolean;
}

/** By name, then by description; closed ones lower and archived ones lower still. */
export function rankProjects<T extends Ranked>(projects: readonly T[], needle: string): { project: T; rank: number }[] {
  const words = needle.toLowerCase().split(/\s+/).filter((one) => one !== "");
  const holds = (text: string): boolean => words.every((word) => text.toLowerCase().includes(word));
  return projects
    .flatMap((project) => {
      const named = rank(project.name, needle) ?? (holds(project.name) ? 4 : holds(`${project.name} ${project.description ?? ""}`) ? 5 : null);
      if (named === null) return [];
      return [{ project, rank: named + (project.archived ? 20 : project.status === "completed" || project.status === "cancelled" ? 10 : 0) }];
    })
    .sort((a, b) => a.rank - b.rank || a.project.name.localeCompare(b.project.name));
}

export const byRank = <T>(list: readonly T[], name: (one: T) => string, needle: string): { one: T; rank: number }[] =>
  list
    .flatMap((one) => {
      const found = rank(name(one), needle);
      return found === null ? [] : [{ one, rank: found }];
    })
    .sort((a, b) => a.rank - b.rank || name(a.one).localeCompare(name(b.one)));
