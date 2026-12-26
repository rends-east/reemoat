/** The tree, the outline, task boxes, links and where a quote stands. No React, so the checks can run it. */
import type { Doc, DocFolder } from "./types";

export const SORTS = ["manual", "title", "updated", "created"] as const;
export type Sort = (typeof SORTS)[number];
export const SORT_NAME: Record<Sort, string> = { manual: "Manual order", title: "By title", updated: "Last changed", created: "Newest" };

export const titled = (title: string): string => title || "Untitled";

export interface Branch {
  folder: DocFolder;
  folders: Branch[];
  docs: Doc[];
  /** Documents here and below. */
  count: number;
  touched: number;
}

const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

interface Sortable {
  position: number | null;
  createdAt: number;
}

function order<T>(sort: Sort, name: (one: T) => string, touched: (one: T) => number, held: (one: T) => Sortable): (a: T, b: T) => number {
  return (a, b) => {
    if (sort === "title") return byName.compare(name(a), name(b));
    if (sort === "updated") return touched(b) - touched(a);
    if (sort === "created") return held(b).createdAt - held(a).createdAt;
    // Placed ones first; the rest by title and then age, as the server lists them.
    return (held(a).position ?? Infinity) - (held(b).position ?? Infinity) || name(a).toLowerCase().localeCompare(name(b).toLowerCase()) || held(a).createdAt - held(b).createdAt;
  };
}

/** One side of the tree: folders first, then documents. A parent that is not shown puts its own at the root. */
export function tree(folders: readonly DocFolder[], docs: readonly Doc[], sort: Sort): { folders: Branch[]; docs: Doc[] } {
  const known = new Set(folders.map((one) => one.id));
  const under = (parent: string | null): { folders: Branch[]; docs: Doc[] } => {
    const inner = folders
      .filter((one) => (one.parentId !== null && known.has(one.parentId) ? one.parentId : null) === parent)
      .map((folder): Branch => {
        const held = under(folder.id);
        return {
          folder, ...held,
          count: held.docs.length + held.folders.reduce((sum, one) => sum + one.count, 0),
          touched: Math.max(folder.updatedAt, ...held.docs.map((one) => one.updatedAt), ...held.folders.map((one) => one.touched)),
        };
      });
    inner.sort(order<Branch>(sort, (one) => one.folder.name, (one) => one.touched, (one) => one.folder));
    const own = docs.filter((one) => (one.folderId !== null && known.has(one.folderId) ? one.folderId : null) === parent);
    own.sort(order<Doc>(sort, (one) => titled(one.title), (one) => one.updatedAt, (one) => one));
    return { folders: inner, docs: own };
  };
  return under(null);
}

/** The folders a document or folder sits in, nearest first. */
export function parents(folders: readonly DocFolder[], parent: string | null): string[] {
  const found: string[] = [];
  for (let at = parent; at !== null && !found.includes(at); at = folders.find((one) => one.id === at)?.parentId ?? null) found.push(at);
  return found;
}

/** `ids` with `moved` before `before`, or last. */
export function reordered(ids: readonly string[], moved: string, before: string | null): string[] {
  const rest = ids.filter((one) => one !== moved);
  const at = before === null ? rest.length : rest.indexOf(before);
  rest.splice(at < 0 ? rest.length : at, 0, moved);
  return rest;
}

const FENCE = /^\s{0,3}(```|~~~)/;

/** The lines outside fenced code, numbered from 1. */
function prose(content: string): { line: number; text: string }[] {
  let fence: string | null = null;
  return content.split("\n").flatMap((text, at) => {
    const mark = FENCE.exec(text)?.[1] ?? null;
    if (mark !== null) {
      fence = fence === null ? mark : fence === mark ? null : fence;
      return [];
    }
    return fence === null ? [{ line: at + 1, text }] : [];
  });
}

export function outline(content: string): { line: number; level: number; text: string }[] {
  return prose(content).flatMap(({ line, text }) => {
    const found = /^(#{1,3})\s+(.*?)\s*#*\s*$/.exec(text);
    const words = plain(found?.[2] ?? "").text.trim();
    return found === null || words === "" ? [] : [{ line, level: found[1]!.length, text: words }];
  });
}

const BOX = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\]\s?)(.*)$/;

export function taskBox(content: string, line: number): { done: boolean; text: string } | null {
  const found = BOX.exec(content.split("\n")[line - 1] ?? "");
  return found === null ? null : { done: found[2] !== " ", text: (found[4] ?? "").trim() };
}

export function toggled(content: string, line: number): string {
  const lines = content.split("\n");
  lines[line - 1] = (lines[line - 1] ?? "").replace(BOX, (_all, head: string, mark: string, shut: string, rest: string) => `${head}${mark === " " ? "x" : " "}${shut}${rest}`);
  return lines.join("\n");
}

/** `!file[…]` drawn as a plain link, every one of a line, code left as written; no line is added or taken. */
export function fileLinks(content: string): string {
  let fence = "";
  return content
    .split("\n")
    .map((line) => {
      const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
      if (fence !== "") {
        if (mark !== undefined && mark.startsWith(fence)) fence = "";
        return line;
      }
      if (mark !== undefined) {
        fence = mark;
        return line;
      }
      return line.replace(/(`+)[^`]*\1|!file\[/g, (found) => (found === "!file[" ? "[" : found));
    })
    .join("\n");
}

export const hasTaskLink = (text: string): boolean => /\(mention:\/\/task\//.test(text);

/** The task's link put after a list item's words; unchanged where the item has gone or changed. */
export function linkItem(content: string, line: number, item: string, link: string): string {
  const lines = content.split("\n");
  const at = taskBox(content, line)?.text === item ? line - 1 : lines.findIndex((_one, index) => taskBox(content, index + 1)?.text === item);
  if (at < 0) return content;
  lines[at] = `${lines[at]!.trimEnd()} ${link}`;
  return lines.join("\n");
}

export const linkLabel = (name: string): string => name.replace(/[[\]\n\\]/g, "").trim() || "Untitled";

export const docLink = (type: "agent" | "member" | "project" | "task" | "doc", id: string, name: string): string =>
  `[${type === "agent" || type === "member" ? "@" : ""}${linkLabel(name)}](mention://${type}/${id})`;

/** Markdown with its marks taken off and runs of space as one, and where each character left was. */
export function plain(source: string): { text: string; at: number[] } {
  let text = "";
  const at: number[] = [];
  const skipped = /^(?:!?\[|\]\([^)\n]*\)|[*_~`])/;
  const lead = /^[ \t]*(?:#{1,6}[ \t]+|>[ \t]*|(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)/;
  for (let i = 0; i < source.length; ) {
    const start = i === 0 || source[i - 1] === "\n" ? lead.exec(source.slice(i, i + 40)) : null;
    const mark = start ?? skipped.exec(source.slice(i, i + 600));
    if (mark !== null) {
      i += mark[0].length;
      continue;
    }
    const space = /\s/.test(source[i]!);
    if (!space || (text !== "" && !text.endsWith(" "))) {
      text += space ? " " : source[i]!;
      at.push(i);
    }
    i += 1;
  }
  return { text, at };
}

const shared = (a: string, b: string, fromEnd: boolean): number => {
  let n = 0;
  while (n < a.length && n < b.length && (fromEnd ? a[a.length - 1 - n] === b[b.length - 1 - n] : a[n] === b[n])) n += 1;
  return n;
};

/** Where the quoted words stand in the source now, the one whose surroundings match best; null once they are gone. */
export function anchor(content: string, quote: string, prefix = "", suffix = ""): { start: number; end: number } | null {
  const whole = plain(content);
  const wanted = plain(quote).text.trim();
  if (wanted === "") return null;
  const [before, after] = [plain(prefix).text.trimEnd(), plain(suffix).text.trim()];
  let best: { from: number; score: number } | null = null;
  for (let from = whole.text.indexOf(wanted); from >= 0; from = whole.text.indexOf(wanted, from + 1)) {
    const score = shared(whole.text.slice(0, from).trimEnd(), before, true) + shared(whole.text.slice(from + wanted.length).trimStart(), after, false);
    if (best === null || score > best.score) best = { from, score };
  }
  return best === null ? null : { start: whole.at[best.from]!, end: whole.at[best.from + wanted.length - 1]! + 1 };
}
