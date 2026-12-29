/** The table of autopilots: what it shows, in which order, and what is kept of that on the device; no React. */
import type { ListedAutopilot } from "./types";

export const COLUMNS = ["assignee", "trigger", "lastRun", "nextRun", "mode", "createdBy", "created"] as const;
export type AutoColumn = (typeof COLUMNS)[number];
export const COLUMN_NAME: Record<AutoColumn, string> = { assignee: "Assignee", trigger: "Trigger", lastRun: "Last run", nextRun: "Next run", mode: "Mode", createdBy: "Created by", created: "Created" };

export const ORDERS = ["lastRun", "nextRun", "name", "created"] as const;
export type Order = (typeof ORDERS)[number];
export const ORDER_NAME: Record<Order, string> = { lastRun: "Last run", nextRun: "Next run", name: "Name", created: "Created" };
/** The way round each order starts: the newest first, but the soonest next run and the alphabet. */
export const FIRST_DIR: Record<Order, "asc" | "desc"> = { lastRun: "desc", nextRun: "asc", name: "asc", created: "desc" };

export type TriggerFilter = "schedule" | "webhook" | "none";
export const TRIGGER_NAME: Record<TriggerFilter, string> = { schedule: "Schedule", webhook: "Webhook", none: "By hand" };
export const MODE_NAME = { create_task: "Creates a task", run_only: "Runs only" } as const;

export interface Filter {
  /** `agent:<id>` or `squad:<id>`. */
  assignee: string[];
  trigger: TriggerFilter[];
  mode: ListedAutopilot["mode"][];
  createdBy: string[];
}

export interface Display {
  order: Order;
  dir: "asc" | "desc";
  columns: AutoColumn[];
  filter: Filter;
}

export const NO_FILTER: Filter = { assignee: [], trigger: [], mode: [], createdBy: [] };
export const DEFAULT_DISPLAY: Display = { order: "lastRun", dir: "desc", columns: ["assignee", "trigger", "lastRun", "nextRun"], filter: NO_FILTER };

export const narrowed = (filter: Filter): boolean => Object.values(filter).some((one) => one.length > 0);

export type Which = "all" | "active" | "paused";

export function inView(list: readonly ListedAutopilot[], which: Which): ListedAutopilot[] {
  return list.filter((one) => one.status !== "archived" && (which === "all" || one.status === which));
}

export function filtered(list: readonly ListedAutopilot[], filter: Filter): ListedAutopilot[] {
  const has = <T>(wanted: readonly T[], ...held: T[]): boolean => wanted.length === 0 || held.some((one) => wanted.includes(one));
  return list.filter(
    (one) =>
      has(filter.assignee, `${one.assignee.type}:${one.assignee.id}`) &&
      has<TriggerFilter>(filter.trigger, ...(one.triggerKinds.length === 0 ? (["none"] as const) : one.triggerKinds)) &&
      has(filter.mode, one.mode) &&
      has(filter.createdBy, one.createdBy),
  );
}

/** One that never ran, or has no next time, stands last whichever way round. */
export function ordered(list: readonly ListedAutopilot[], order: Order, dir: "asc" | "desc"): ListedAutopilot[] {
  const key = (one: ListedAutopilot): number | string | null => (order === "name" ? one.title : order === "created" ? (one.createdAt ?? null) : order === "lastRun" ? one.lastRunAt : one.nextRunAt);
  const way = dir === "asc" ? 1 : -1;
  return [...list].sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    if (x === null || y === null) return x === y ? a.title.localeCompare(b.title) : x === null ? 1 : -1;
    const by = typeof x === "string" ? x.localeCompare(y as string) : x - (y as number);
    return by === 0 ? a.title.localeCompare(b.title) : by * way;
  });
}

type Shelf = Pick<Storage, "getItem" | "setItem">;
// Under the tasks' own prefix, so that signing out wipes it too.
const key = (w: string): string => `reemoat.team.display.${w}.autopilots`;

export function readListDisplay(shelf: Shelf, w: string): Display {
  try {
    const stored = JSON.parse(shelf.getItem(key(w)) ?? "null") as Partial<Display> | null;
    if (stored === null) return DEFAULT_DISPLAY;
    const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : []);
    const order = ORDERS.find((one) => one === stored.order) ?? DEFAULT_DISPLAY.order;
    return {
      order,
      dir: stored.dir === "asc" || stored.dir === "desc" ? stored.dir : FIRST_DIR[order],
      columns: Array.isArray(stored.columns) ? COLUMNS.filter((one) => stored.columns!.includes(one)) : DEFAULT_DISPLAY.columns,
      filter: {
        assignee: strings(stored.filter?.assignee),
        trigger: strings(stored.filter?.trigger) as TriggerFilter[],
        mode: strings(stored.filter?.mode) as ListedAutopilot["mode"][],
        createdBy: strings(stored.filter?.createdBy),
      },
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
