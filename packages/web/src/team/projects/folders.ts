import type { Project, ProjectFolder } from "../types";
import { ordered } from "./order.js";

export interface Branch {
  folder: ProjectFolder;
  folders: Branch[];
  projects: Project[];
}

export interface Shelf {
  folders: Branch[];
  projects: Project[];
}

const byName = (a: { name: string; id: string }, b: { name: string; id: string }): number => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id.localeCompare(b.id);

/** A project whose folder is not held is listed at the top. */
export function shelve(folders: readonly ProjectFolder[], projects: readonly Project[]): Shelf {
  const known = new Set(folders.map((one) => one.id));
  const home = (id: string | null | undefined): string | null => (id != null && known.has(id) ? id : null);
  const level = (parent: string | null): Shelf => ({
    folders: folders.filter((one) => home(one.parentId) === parent).sort(byName).map((folder) => ({ folder, ...level(folder.id) })),
    projects: projects.filter((one) => home(one.folderId) === parent).sort(byName),
  });
  return level(null);
}

export interface Part {
  folder: ProjectFolder | null;
  depth: number;
  projects: Project[];
}

/** Folders in the order drawn, each with its own projects, then the ones in no folder, which stand last whenever a folder exists. */
export function parts(folders: readonly ProjectFolder[], projects: readonly Project[]): Part[] {
  const shelf = shelve(folders, projects);
  const walk = (branches: Branch[], depth: number): Part[] => branches.flatMap((one) => [{ folder: one.folder, depth, projects: one.projects }, ...walk(one.folders, depth + 1)]);
  const out = walk(shelf.folders, 0);
  if (out.length > 0 || shelf.projects.length > 0) out.push({ folder: null, depth: 0, projects: shelf.projects });
  return out;
}

/** Every project in the side panel's order: a level's folders first, then its projects as the person put them. */
export function arranged(folders: readonly ProjectFolder[], projects: readonly Project[], order: readonly string[]): Project[] {
  const walk = (shelf: Shelf): Project[] => [...shelf.folders.flatMap(walk), ...ordered(shelf.projects, order)];
  return walk(shelve(folders, projects));
}

/** Every folder in the order drawn with its depth; `without` leaves out a folder and what is inside it. */
export function flat(folders: readonly ProjectFolder[], without: string | null = null): { folder: ProjectFolder; depth: number }[] {
  const walk = (branches: Branch[], depth: number): { folder: ProjectFolder; depth: number }[] =>
    branches.flatMap((one) => (one.folder.id === without ? [] : [{ folder: one.folder, depth }, ...walk(one.folders, depth + 1)]));
  return walk(shelve(folders, []).folders, 0);
}

const count = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`;

export function deleteWords(folders: readonly ProjectFolder[], projects: readonly Project[], folder: ProjectFolder): string {
  const inner = folders.filter((one) => one.parentId === folder.id).length;
  const held = projects.filter((one) => one.folderId === folder.id).length;
  if (inner + held === 0) return "No project is deleted.";
  const moved = [inner > 0 ? count(inner, "folder") : "", held > 0 ? count(held, "project") : ""].filter(Boolean).join(" and ");
  const to = folders.find((one) => one.id === folder.parentId);
  return `${moved} ${inner + held === 1 ? "moves" : "move"} up to ${to === undefined ? "the top of the list" : `“${to.name}”`}. No project is deleted.`;
}

const slot = (workspace: string): string => `reemoat.team.folders.shut.${workspace}`;
const openSlot = (workspace: string): string => `reemoat.team.projects.open.${workspace}`;

function readIds(storage: Pick<Storage, "getItem"> | null, key: string): string[] {
  try {
    const held: unknown = JSON.parse(storage?.getItem(key) ?? "[]");
    return Array.isArray(held) ? held.filter((one): one is string => typeof one === "string") : [];
  } catch {
    // Unreadable or refused: nothing is remembered.
    return [];
  }
}

function writeIds(storage: Pick<Storage, "setItem"> | null, key: string, ids: readonly string[]): void {
  try {
    storage?.setItem(key, JSON.stringify(ids));
  } catch {
    // Not remembered, which costs one press next time.
  }
}

/** Folders are open unless shut; projects are shut unless opened. */
export const readShut = (storage: Pick<Storage, "getItem"> | null, workspace: string): string[] => readIds(storage, slot(workspace));
export const writeShut = (storage: Pick<Storage, "setItem"> | null, workspace: string, shut: readonly string[]): void => writeIds(storage, slot(workspace), shut);
export const readOpen = (storage: Pick<Storage, "getItem"> | null, workspace: string): string[] => readIds(storage, openSlot(workspace));
export const writeOpen = (storage: Pick<Storage, "setItem"> | null, workspace: string, open: readonly string[]): void => writeIds(storage, openSlot(workspace), open);
