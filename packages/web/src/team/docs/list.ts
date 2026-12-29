/** The first page's table: its order and columns, and what is kept of that on the device; no React. */
import { titled, tree, type Branch } from "./model.js";
import type { Doc, DocFolder, Visibility } from "./types.js";

export const SIDE_NAME: Record<Visibility, string> = { workspace: "Workspace", private: "Only me" };

export const DOC_COLUMNS = ["editedBy", "edited"] as const;
export type DocColumn = (typeof DOC_COLUMNS)[number];
export const DOC_COLUMN_NAME: Record<DocColumn, string> = { editedBy: "Edited by", edited: "Edited" };

export const DOC_ORDERS = ["tree", "name", "editedBy", "edited"] as const;
export type DocOrder = (typeof DOC_ORDERS)[number];
export const DOC_ORDER_NAME: Record<DocOrder, string> = { tree: "As in the tree", name: "Name", editedBy: "Edited by", edited: "Edited" };
export const DOC_FIRST_DIR: Record<DocOrder, "asc" | "desc"> = { tree: "asc", name: "asc", editedBy: "asc", edited: "desc" };

export interface DocDisplay {
  which: Visibility;
  order: DocOrder;
  dir: "asc" | "desc";
  columns: DocColumn[];
}

export const DEFAULT_DOC_DISPLAY: DocDisplay = { which: "workspace", order: "tree", dir: "asc", columns: [...DOC_COLUMNS] };

/** The folders a thing lies in, outermost first. */
export function folderPath(folders: readonly DocFolder[], parent: string | null): DocFolder[] {
  const found: DocFolder[] = [];
  for (let at = parent; at !== null; ) {
    const one = folders.find((each) => each.id === at);
    if (one === undefined || found.includes(one)) break;
    found.unshift(one);
    at = one.parentId;
  }
  return found;
}

/** The documents as the tree shows them top to bottom, in its own order. */
export function asInTree(folders: readonly DocFolder[], docs: readonly Doc[]): Doc[] {
  const walk = (level: { folders: Branch[]; docs: Doc[] }): Doc[] => [...level.folders.flatMap(walk), ...level.docs];
  return walk(tree(folders, docs, "manual"));
}

export function orderedDocs(folders: readonly DocFolder[], docs: readonly Doc[], order: DocOrder, dir: "asc" | "desc", who: (doc: Doc) => string): Doc[] {
  const laid = asInTree(folders, docs);
  const way = dir === "asc" ? 1 : -1;
  if (order === "tree") return way === 1 ? laid : laid.reverse();
  const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  const by = (a: Doc, b: Doc): number =>
    order === "name" ? byName.compare(titled(a.title), titled(b.title)) : order === "editedBy" ? byName.compare(who(a), who(b)) : a.updatedAt - b.updatedAt;
  return laid.sort((a, b) => by(a, b) * way || byName.compare(titled(a.title), titled(b.title)));
}

type Shelf = Pick<Storage, "getItem" | "setItem">;
// Under the tasks' own prefix, so that signing out wipes it too.
const key = (w: string): string => `reemoat.team.display.${w}.docs`;

export function readDocDisplay(shelf: Shelf, w: string): DocDisplay {
  try {
    const stored = JSON.parse(shelf.getItem(key(w)) ?? "null") as Partial<DocDisplay> | null;
    if (stored === null) return DEFAULT_DOC_DISPLAY;
    const order = DOC_ORDERS.find((one) => one === stored.order) ?? DEFAULT_DOC_DISPLAY.order;
    return {
      which: stored.which === "private" ? "private" : "workspace",
      order,
      dir: stored.dir === "asc" || stored.dir === "desc" ? stored.dir : DOC_FIRST_DIR[order],
      columns: Array.isArray(stored.columns) ? DOC_COLUMNS.filter((one) => stored.columns!.includes(one)) : DEFAULT_DOC_DISPLAY.columns,
    };
  } catch {
    return DEFAULT_DOC_DISPLAY;
  }
}

export function writeDocDisplay(shelf: Shelf, w: string, display: DocDisplay): void {
  try {
    shelf.setItem(key(w), JSON.stringify(display));
  } catch {
    // Kept for the life of the page only.
  }
}
