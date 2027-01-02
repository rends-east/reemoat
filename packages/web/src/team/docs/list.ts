import { titled, tree, type Branch } from "./model.js";
import type { Doc, DocFolder, Visibility } from "./types.js";

export const SIDE_NAME: Record<Visibility, string> = { workspace: "Workspace", private: "Only me" };

export const DOC_COLUMNS = ["where", "editedBy", "edited"] as const;
export type DocColumn = (typeof DOC_COLUMNS)[number];
export const DOC_COLUMN_NAME: Record<DocColumn, string> = { where: "Where", editedBy: "Edited by", edited: "Edited" };

export const DOC_ORDERS = ["tree", "name", "where", "editedBy", "edited"] as const;
export type DocOrder = (typeof DOC_ORDERS)[number];
export const DOC_ORDER_NAME: Record<DocOrder, string> = { tree: "As in the tree", name: "Name", where: "Where", editedBy: "Edited by", edited: "Edited" };
export const DOC_FIRST_DIR: Record<DocOrder, "asc" | "desc"> = { tree: "asc", name: "asc", where: "asc", editedBy: "asc", edited: "desc" };

export interface DocDisplay {
  order: DocOrder;
  dir: "asc" | "desc";
  columns: DocColumn[];
}

export const DEFAULT_DOC_DISPLAY: DocDisplay = { order: "tree", dir: "asc", columns: [...DOC_COLUMNS] };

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

export function asInTree(folders: readonly DocFolder[], docs: readonly Doc[]): Doc[] {
  const walk = (level: { folders: Branch[]; docs: Doc[] }): Doc[] => [...level.folders.flatMap(walk), ...level.docs];
  return walk(tree(folders, docs, "manual"));
}

export function orderedDocs(folders: readonly DocFolder[], docs: readonly Doc[], order: DocOrder, dir: "asc" | "desc", who: (doc: Doc) => string): Doc[] {
  const laid = asInTree(folders, docs);
  const way = dir === "asc" ? 1 : -1;
  if (order === "tree") return way === 1 ? laid : laid.reverse();
  const byName = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
  const place = (doc: Doc): string => [SIDE_NAME[doc.visibility], ...folderPath(folders, doc.folderId).map((one) => one.name)].join(" / ");
  const by = (a: Doc, b: Doc): number =>
    order === "name" ? byName.compare(titled(a.title), titled(b.title)) : order === "where" ? byName.compare(place(a), place(b)) : order === "editedBy" ? byName.compare(who(a), who(b)) : a.updatedAt - b.updatedAt;
  return laid.sort((a, b) => by(a, b) * way || byName.compare(titled(a.title), titled(b.title)));
}

type Shelf = Pick<Storage, "getItem" | "setItem">;
const key = (w: string): string => `reemoat.team.display.${w}.docs`;

export function readDocDisplay(shelf: Shelf, w: string): DocDisplay {
  try {
    const stored = JSON.parse(shelf.getItem(key(w)) ?? "null") as (Partial<DocDisplay> & { where?: boolean }) | null;
    if (stored === null) return DEFAULT_DOC_DISPLAY;
    const order = DOC_ORDERS.find((one) => one === stored.order) ?? DEFAULT_DOC_DISPLAY.order;
    return {
      order,
      dir: stored.dir === "asc" || stored.dir === "desc" ? stored.dir : DOC_FIRST_DIR[order],
      columns: Array.isArray(stored.columns) ? DOC_COLUMNS.filter((one) => (one === "where" ? stored.where !== false : stored.columns!.includes(one))) : DEFAULT_DOC_DISPLAY.columns,
    };
  } catch {
    return DEFAULT_DOC_DISPLAY;
  }
}

export function writeDocDisplay(shelf: Shelf, w: string, display: DocDisplay): void {
  try {
    shelf.setItem(key(w), JSON.stringify({ ...display, where: display.columns.includes("where") }));
  } catch {}
}
