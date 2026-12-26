/** Where a task's bar stands among the days; no React, so the checks can run it. */
import { addDays } from "@reemoat/protocol";
import type { Task } from "../types";

export const DAY_WIDTH = 22;
const MARGIN = 3;
/** Further apart than this, the ends are cut off. */
const LONGEST = 1100;

export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export interface Span {
  first: string;
  days: number;
}

export function split(tasks: readonly Task[]): { dated: Task[]; undated: Task[] } {
  const dated: Task[] = [];
  const undated: Task[] = [];
  for (const task of tasks) (task.startOn === null && task.dueOn === null ? undated : dated).push(task);
  return { dated, undated };
}

/** A bar runs from the start to the due day; with one of them it is a single day, and the wrong way round is turned. */
export function barOf(task: Pick<Task, "startOn" | "dueOn">): { from: string; to: string } {
  const a = (task.startOn ?? task.dueOn)!;
  const b = (task.dueOn ?? task.startOn)!;
  return a <= b ? { from: a, to: b } : { from: b, to: a };
}

export function spanOf(dated: readonly Task[], today: string): Span {
  let low = today;
  let high = today;
  for (const task of dated) {
    const { from, to } = barOf(task);
    if (from < low) low = from;
    if (to > high) high = to;
  }
  const first = addDays(daysBetween(low, today) > LONGEST / 2 ? addDays(today, -LONGEST / 2) : low, -MARGIN);
  return { first, days: Math.min(LONGEST, daysBetween(first, high) + 1 + MARGIN) };
}
