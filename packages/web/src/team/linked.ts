/** Which of a text's links name something of the workspace; no React, so the checks can run it. */
import { parseRoute } from "./route";

export interface Linked {
  type: "task" | "doc" | "project";
  id: string;
}

const MENTION = /^mention:\/\/(task|doc|project)\/([\w-]+)$/;

/** A mention, or words that are only the address, is drawn as what it names; other words are kept. */
export const asChip = (url: string, words: string): boolean => url.startsWith("mention://") || words === url;

/** `page` is this page's address without its hash; a link to another workspace or site is left as it is. */
export function linkedOf(url: string, page: string, slug: string | null): Linked | null {
  const mention = MENTION.exec(url);
  if (mention !== null) return { type: mention[1] as Linked["type"], id: mention[2]! };
  const hash = url.startsWith("#/") ? url : url.startsWith(`${page}#/`) ? url.slice(page.length) : null;
  if (hash === null) return null;
  const route = parseRoute(hash);
  if (route.outside !== null || (route.slug !== null && route.slug !== slug) || route.id === null || !/^[\w-]+$/.test(route.id) || route.sub !== undefined) return null;
  if (route.section === "work" && route.page === "task") return { type: "task", id: route.id };
  if (route.section === "work" && route.page === "projects") return { type: "project", id: route.id };
  return route.section === "docs" && route.page === "d" ? { type: "doc", id: route.id } : null;
}
