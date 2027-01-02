import { ApiError, errorText } from "../http";
import { categoryOf, finished, type Category } from "./statuses";
import type { Label, Task, TaskStatus } from "./types";
import { zoneOf, dayClockWords } from "./prefs.js";

export const closed = (task: { status: string; category?: Category }): boolean => finished(categoryOf(task));

const BARE = {
  priority: "none", personId: null, personIds: [], parentId: null, stage: null, hiddenBlockers: 0, waiting: false, startOn: null, dueOn: null, position: 0, duplicateOf: null,
} as const;

export const filledTask = <T extends Partial<Task> & { id: string }>(task: T): T & Task =>
  ({ ...BARE, blockedBy: [], labelIds: [], children: { total: 0, closed: 0 }, ...task }) as unknown as T & Task;

export const REFUSALS: Record<string, string> = {
  duplicate_target_is_duplicate: "That task is itself a duplicate. Choose the task it is a duplicate of.",
  task_has_duplicates: "Other tasks are duplicates of this one, so it cannot be marked as a duplicate itself.",
  active_duplicate: "There is an open task of this name.",
  run_not_queued: "That run is no longer waiting, so it was not handed over.",
  task_cycle: "That would make tasks wait on or contain themselves.",
  target_already_pending: "That agent already has a run waiting here.",
  run_not_finished: "That run has not finished, so its log stays.",
  already_answered: "That question was already answered.",
  already_closed: "The agent has closed that question.",
  too_many_reactions: "This already has 20 kinds of reaction.",
  invocation_not_allowed: "You may not start that agent.",
  task_closed: "The task is closed, so its status was not changed.",
  comment_first: "Write the result in a comment first, then move it to review.",
  agent_runtime_required: "That agent’s machine was removed. Move the agent to another first.",
  wakeup_agent_not_invocable: "You may not start that agent on this task.",
  run_stop_forbidden: "That run is not yours to stop.",
  key_workspace: "This API key is held to another workspace.",
  delivery_body_not_kept: "Its content was not kept, so it cannot be sent again.",
};

export const refusedWords = (cause: unknown): string => (ApiError.isApiError(cause) ? REFUSALS[cause.code] : undefined) ?? errorText(cause);

export function marking<T extends { duplicateOf?: string; status?: TaskStatus }>(change: T, closes = change.status === "cancelled"): T & { duplicateOf?: string | null; status?: TaskStatus } {
  if (change.duplicateOf !== undefined) return { ...change, status: "cancelled" };
  return change.status !== undefined && !closes ? { ...change, duplicateOf: null } : change;
}

export function duplicateWords(who: string, data: unknown, name: (id: string) => string): string {
  const { from, to } = (data ?? {}) as { from?: unknown; to?: unknown };
  if (typeof to === "string") return `${who} marked it as a duplicate of ${name(to)}`;
  if (typeof from === "string") return `${who} removed the mark of a duplicate of ${name(from)}`;
  return `${who} changed the duplicate mark`;
}

export const byPosition = (a: Task, b: Task): number => a.position - b.position || (a.id < b.id ? -1 : 1);

export function placeAt(column: readonly Task[], id: string, index: number): { above: string | null; below: string | null } {
  const others = column.filter((one) => one.id !== id);
  const at = Math.max(0, Math.min(index, others.length));
  return { above: others[at - 1]?.id ?? null, below: others[at]?.id ?? null };
}

export function positionFor(column: readonly Task[], id: string, above: string | null, below: string | null): number {
  const find = (one: string | null): number | null => column.find((task) => task.id === one && task.id !== id)?.position ?? null;
  const upper = find(above);
  const lower = find(below);
  if (upper !== null && lower !== null) return (upper + lower) / 2;
  if (upper !== null) return upper + 1;
  if (lower !== null) return lower - 1;
  const own = column.filter((task) => task.id !== id).map((task) => task.position);
  return own.length === 0 ? 0 : Math.min(...own) - 1;
}

export const bySubOrder = (a: Task, b: Task): number => (a.subPosition ?? a.number) - (b.subPosition ?? b.number) || a.number - b.number;

export function reordered(children: readonly Task[], id: string, above: string | null, below: string | null): string[] {
  const ids = [...children].sort(bySubOrder).map((one) => one.id).filter((one) => one !== id);
  const at = above !== null ? ids.indexOf(above) + 1 : below !== null ? ids.indexOf(below) : ids.length;
  ids.splice(at, 0, id);
  return ids;
}

export interface SubPlace {
  above: string | null;
  below: string | null;
  stage: number | null;
}

export function placedAt(children: readonly Task[], next: readonly string[], id: string): SubPlace {
  const captions = next.filter((one) => one.startsWith("stage:"));
  const rows = [...next];
  const at = rows.indexOf(id);
  if (captions.length > 0 && at < rows.indexOf(captions[0]!)) {
    rows.splice(at, 1);
    rows.splice(rows.indexOf(captions[0]!) + 1, 0, id);
  }
  const here = rows.indexOf(id);
  const caption = rows.slice(0, here).reverse().find((one) => one.startsWith("stage:"));
  const beside = (one: string | undefined): string | null => (one === undefined || one.startsWith("stage:") ? null : one);
  const own = children.find((one) => one.id === id)?.stage ?? null;
  const stage = caption === undefined ? own : caption === "stage:none" ? null : Number(caption.slice("stage:".length));
  return { above: beside(rows[here - 1]), below: beside(rows[here + 1]), stage };
}

export function stages(children: readonly Task[]): { stage: number | null; tasks: Task[] }[] {
  const found = new Map<number | null, Task[]>();
  for (const task of [...children].sort(bySubOrder)) found.set(task.stage, [...(found.get(task.stage) ?? []), task]);
  return [...found.entries()].sort(([a], [b]) => (a ?? Infinity) - (b ?? Infinity)).map(([stage, tasks]) => ({ stage, tasks }));
}

export function under(tasks: readonly Task[], id: string): Set<string> {
  const found = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const task of tasks) {
      if (task.parentId !== null && found.has(task.parentId) && !found.has(task.id)) {
        found.add(task.id);
        grew = true;
      }
    }
  }
  return found;
}

export function circles(tasks: readonly Task[], id: string): boolean {
  const held = new Map(tasks.map((one) => [one.id, one]));
  const self = held.get(id);
  if (self === undefined) return false;
  const above = new Set<string>();
  for (let up = self.parentId; up !== null && !above.has(up); up = held.get(up)?.parentId ?? null) above.add(up);
  if (above.has(id)) return true;
  const below = under(tasks, id);
  if (self.blockedBy.some((one) => above.has(one) || below.has(one))) return true;
  if (tasks.some((one) => one.blockedBy.some((other) => (below.has(one.id) && above.has(other)) || (above.has(one.id) && below.has(other))))) return true;
  const siblings = new Map<string, Task[]>();
  for (const one of tasks) if (one.parentId !== null && one.stage !== null) siblings.set(one.parentId, [...(siblings.get(one.parentId) ?? []), one]);
  const next = (one: Task): string[] => [...one.blockedBy, ...(one.parentId === null || one.stage === null ? [] : (siblings.get(one.parentId) ?? []).filter((other) => other.stage! < one.stage!).map((other) => other.id))];
  const seen = new Set<string>();
  for (const queue = next(self); queue.length > 0; ) {
    const at = queue.pop()!;
    if (at === id) return true;
    if (seen.has(at)) continue;
    seen.add(at);
    const one = held.get(at);
    if (one !== undefined) queue.push(...next(one));
  }
  return false;
}

export function mayWait(tasks: readonly Task[], waiter: string, blocker: string): boolean {
  if (waiter === blocker) return false;
  return !circles(tasks.map((one) => (one.id === waiter ? { ...one, blockedBy: [...one.blockedBy, blocker] } : one)), waiter);
}

export const stageWaits = (tasks: readonly Task[], task: Task): Task[] =>
  task.parentId === null || task.stage === null ? [] : tasks.filter((one) => one.parentId === task.parentId && one.stage !== null && one.stage < task.stage!).sort((a, b) => a.stage! - b.stage! || a.number - b.number);

export const blocking = (tasks: readonly Task[], id: string): Task[] => tasks.filter((one) => one.blockedBy.includes(id));

export const hiddenWords = (hidden: number, shown: number): string => `${shown > 0 ? "and " : ""}${hidden} more you cannot see`;

export function localDay(at: number): string {
  const zone = zoneOf();
  if (zone !== undefined) return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  const date = new Date(at);
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export const overdue = (task: Pick<Task, "dueOn" | "status" | "category">, now: number): boolean => task.dueOn !== null && !closed(task) && task.dueOn < localDay(now);

export function dayWords(day: string): string {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, date)).toLocaleDateString("en", { month: "short", day: "numeric", timeZone: "UTC" });
}

export const labelsOf = (task: Pick<Task, "labelIds">, labels: readonly Label[]): Label[] => labels.filter((one) => task.labelIds.includes(one.id));

export const sortedLabels = (labels: readonly Label[]): Label[] => [...labels].sort((a, b) => a.name.localeCompare(b.name));

export function marked(text: string, query: string): { text: string; hit: boolean }[] {
  const phrase = query.trim();
  const needles = [phrase, ...phrase.split(/\s+/)].filter((one) => one !== "").sort((a, b) => b.length - a.length);
  if (needles.length === 0) return [{ text, hit: false }];
  const pattern = new RegExp(`(${needles.map((one) => one.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "giu");
  return text.split(pattern).map((part, index) => ({ text: part, hit: index % 2 === 1 })).filter((one) => one.text !== "");
}

export const stampWords = (ms: number): string => dayClockWords(ms);
