/** The workspace's statuses, the seven and its own; no React, so the checks can run it. */
import type { LabelColor } from "./types";

export const CATEGORIES = ["unstarted", "started", "done", "closed"] as const;
export type Category = (typeof CATEGORIES)[number];
export const STATUS_ICONS = ["dotted", "circle", "half", "quarter", "check", "slash", "cross"] as const;
export type StatusIcon = (typeof STATUS_ICONS)[number];
export const ICON_NAME: Record<StatusIcon, string> = { dotted: "Dotted", circle: "Circle", half: "Half", quarter: "Quarter", check: "Check", slash: "Slash", cross: "Cross" };
export const CATEGORY_NAME: Record<Category, string> = { unstarted: "Not started", started: "Started", done: "Done", closed: "Closed" };

export interface Status {
  key: string;
  name: string;
  description: string;
  category: Category;
  color: LabelColor;
  parking: boolean;
  archived: boolean;
  /** Null or missing: drawn by its category. */
  icon?: StatusIcon | null;
}

export interface StatusInput {
  name: string;
  category: Category;
  description?: string;
  color?: LabelColor;
  parking?: boolean;
  icon?: StatusIcon | null;
}

export type StatusPatch = Partial<Pick<Status, "name" | "description" | "color" | "parking" | "icon">> & { position?: number; archived?: false };

const system = (key: string, name: string, category: Category, color: LabelColor): Status => ({
  key, name, category, color, description: "", parking: key === "backlog", archived: false,
});

export const SYSTEM: readonly Status[] = [
  system("backlog", "Backlog", "unstarted", "gray"),
  system("todo", "To do", "unstarted", "gray"),
  system("in_progress", "In progress", "started", "yellow"),
  system("in_review", "In review", "started", "blue"),
  system("blocked", "Blocked", "started", "red"),
  system("done", "Done", "done", "green"),
  system("cancelled", "Cancelled", "closed", "gray"),
];

/** What a built-in one does in the team server; Backlog's holds only while it parks. */
export const builtInWords = (status: Status): string =>
  ({
    backlog: status.parking ? "Parked: an assigned agent starts when the task leaves." : "",
    todo: "Where a new task starts.",
    in_progress: "An agent sets it when it begins the work.",
    in_review: "An agent sets it when the work is ready to be looked at.",
    blocked: "A process goes here only when a step names it.",
    done: "Finished work.",
    cancelled: "Closed without being done.",
  })[status.key] ?? "";

export const STATUS_REFUSALS: Record<string, string> = {
  status_taken: "There is already a status of that name.",
  too_many_statuses: "A workspace holds at most 40 statuses of its own. Archive one first.",
  status_archived: "That status is archived.",
  status_has_handoff: "A process hands work on at that status, so it cannot be a parking one.",
  status_in_process: "A process still uses that status.",
};

export const inUseWords = (name: string, count: number): string =>
  `${count === 1 ? "1 task is" : `${count} tasks are`} in ${name}. Move ${count === 1 ? "it" : "them"} to another status, then archive it.`;

export const isSystem = (key: string): boolean => SYSTEM.some((one) => one.key === key);

/** A key nobody has told of is named by itself and counts as not started. */
export const statusOf = (all: readonly Status[], key: string): Status => all.find((one) => one.key === key) ?? system(key, key, "unstarted", "gray");

export const statusName = (all: readonly Status[], key: string): string => statusOf(all, key).name;

export const liveStatuses = (all: readonly Status[]): Status[] => all.filter((one) => !one.archived);

export const liveKeys = (all: readonly Status[]): string[] => liveStatuses(all).map((one) => one.key);

export const finished = (category: Category): boolean => category === "done" || category === "closed";

/** The task's own category where it has one, else that of the key among the seven. */
export const categoryOf = (task: { status: string; category?: Category }): Category => task.category ?? statusOf(SYSTEM, task.status).category;

/** What a new status of a key carries, for a task drawn before the server says. */
export const categorised = <T extends { status?: string }>(all: readonly Status[], change: T): T & { category?: Category } =>
  change.status === undefined ? change : { ...change, category: statusOf(all, change.status).category };
