import { go, parseRoute } from "../route";

const KEY = "reemoatCame";
let returning = false;

const held = (): { came: string | null } | null => (window.history.state as { [KEY]?: { came: string | null } } | null)?.[KEY] ?? null;

export const stamped = (): boolean => held() !== null;

export const came = (): string | null => held()?.came ?? null;

export function stamp(from: string | null): void {
  window.history.replaceState({ ...(window.history.state as object | null), [KEY]: { came: from } }, "");
}

export function wayBack(fallback: string): void {
  returning = true;
  if (came() === null) go(fallback);
  else window.history.back();
}

export function tookBack(): boolean {
  const was = returning;
  returning = false;
  return was;
}

export function backWords(to: string, named: Record<"task" | "project" | "view", (id: string) => string | undefined>): string {
  const { section, page, id } = parseRoute(to);
  if (section !== "work") return "Back";
  if (page === "task" && id !== null) return `Back to ${named.task(id) ?? "the task"}`;
  if (page === "views" && id !== null) return `Back to ${named.view(id) ?? "the view"}`;
  if ((page === "projects" || page === "of") && id !== null) return `Back to ${named.project(id) ?? "the project"}`;
  if (page === "inbox") return "Back to the inbox";
  if (page === "mine") return "Back to my tasks";
  if (page === "projects") return "Back to the projects";
  return page === "" ? "Back to the board" : "Back";
}
