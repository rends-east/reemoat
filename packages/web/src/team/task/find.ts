/** Words looked for in a task's own text and its comments; no React, so the checks can run it. */
import { decomposed } from "../talk";
import type { Comment, Task } from "../types";

export interface Hit {
  /** The comment it is in; null in the title or the description. */
  commentId: string | null;
  where: "Title" | "Description" | "Comment";
  excerpt: string;
}

const AROUND = 40;

function excerpt(text: string, needle: string): string | null {
  const flat = text.replace(/\s+/g, " ").trim();
  const at = flat.toLowerCase().indexOf(needle);
  if (at < 0) return null;
  const from = Math.max(0, at - AROUND);
  const to = at + needle.length + AROUND;
  return `${from > 0 ? "…" : ""}${flat.slice(from, to)}${to < flat.length ? "…" : ""}`;
}

export function findInTask(query: string, task: Pick<Task, "title" | "description">, comments: readonly Pick<Comment, "id" | "text" | "deleted">[]): Hit[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return [];
  const places: [Hit["where"], string | null, string][] = [["Title", null, task.title], ["Description", null, task.description]];
  for (const one of comments) if (!one.deleted) places.push(["Comment", one.id, decomposed(one.text).text]);
  return places.flatMap(([where, commentId, text]) => {
    const found = excerpt(text, needle);
    return found === null ? [] : [{ where, commentId, excerpt: found }];
  });
}
