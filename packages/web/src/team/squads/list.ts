/** The table of squads: its views, filter, order and columns, and what is kept of that on the device; no React. */
import type { Squad } from "./types";

export const COLUMNS = ["leader", "members", "createdBy", "created"] as const;
export type SquadColumn = (typeof COLUMNS)[number];
export const COLUMN_NAME: Record<SquadColumn, string> = { leader: "Leader", members: "Members", createdBy: "Created by", created: "Created" };

export const ORDERS = ["name", "leader", "members", "createdBy", "created"] as const;
export type Order = (typeof ORDERS)[number];
export const ORDER_NAME: Record<Order, string> = { name: "Name", leader: "Leader", members: "Members", createdBy: "Created by", created: "Created" };
export const FIRST_DIR: Record<Order, "asc" | "desc"> = { name: "asc", leader: "asc", members: "desc", createdBy: "asc", created: "desc" };

export type Which = "mine" | "all";

export interface Filter {
  leader: string[];
  createdBy: string[];
}

export interface Display {
  which: Which;
  order: Order;
  dir: "asc" | "desc";
  columns: SquadColumn[];
  filter: Filter;
}

export const NO_FILTER: Filter = { leader: [], createdBy: [] };
export const DEFAULT_DISPLAY: Display = { which: "mine", order: "name", dir: "asc", columns: [...COLUMNS], filter: NO_FILTER };

export const narrowed = (filter: Filter): boolean => filter.leader.length + filter.createdBy.length > 0;

/** `mine`: made by me, or I or an agent of mine is in it. */
export function inView<S extends Pick<Squad, "archivedAt" | "createdBy" | "leaderId" | "members">>(list: readonly S[], which: Which, me: string, myAgents: ReadonlySet<string>): S[] {
  return list.filter(
    (one) =>
      one.archivedAt === null &&
      (which === "all" || one.createdBy === me || myAgents.has(one.leaderId) || one.members.some((member) => (member.type === "person" ? member.id === me : myAgents.has(member.id)))),
  );
}

export function filtered<S extends Pick<Squad, "leaderId" | "createdBy">>(list: readonly S[], filter: Filter): S[] {
  const has = (wanted: readonly string[], held: string): boolean => wanted.length === 0 || wanted.includes(held);
  return list.filter((one) => has(filter.leader, one.leaderId) && has(filter.createdBy, one.createdBy));
}

export function ordered<S extends Pick<Squad, "name" | "leaderId" | "createdBy" | "createdAt" | "members">>(
  list: readonly S[],
  order: Order,
  dir: "asc" | "desc",
  names: { agent(id: string): string; person(id: string): string },
): S[] {
  const key = (one: S): number | string =>
    order === "name" ? one.name : order === "leader" ? names.agent(one.leaderId) : order === "createdBy" ? names.person(one.createdBy) : order === "members" ? one.members.length : one.createdAt;
  const way = dir === "asc" ? 1 : -1;
  return [...list].sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    const by = typeof x === "string" ? x.localeCompare(y as string) : x - (y as number);
    return by === 0 ? a.name.localeCompare(b.name) : by * way;
  });
}

type Shelf = Pick<Storage, "getItem" | "setItem">;
// Under the tasks' own prefix, so that signing out wipes it too.
const key = (w: string): string => `reemoat.team.display.${w}.squads`;

export function readListDisplay(shelf: Shelf, w: string): Display {
  try {
    const stored = JSON.parse(shelf.getItem(key(w)) ?? "null") as Partial<Display> | null;
    if (stored === null) return DEFAULT_DISPLAY;
    const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : []);
    const order = ORDERS.find((one) => one === stored.order) ?? DEFAULT_DISPLAY.order;
    return {
      which: stored.which === "all" ? "all" : "mine",
      order,
      dir: stored.dir === "asc" || stored.dir === "desc" ? stored.dir : FIRST_DIR[order],
      columns: Array.isArray(stored.columns) ? COLUMNS.filter((one) => stored.columns!.includes(one)) : DEFAULT_DISPLAY.columns,
      filter: { leader: strings(stored.filter?.leader), createdBy: strings(stored.filter?.createdBy) },
    };
  } catch {
    return DEFAULT_DISPLAY;
  }
}

export function writeListDisplay(shelf: Shelf, w: string, display: Display): void {
  try {
    shelf.setItem(key(w), JSON.stringify(display));
  } catch {
    // Kept for the life of the page only.
  }
}
