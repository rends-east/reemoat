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

/** At least `fit` days, the rest after the last one, so a short span still fills the width. */
export const filled = (span: Span, fit: number): Span => (fit > span.days ? { first: span.first, days: Math.min(LONGEST, fit) } : span);

/** "December 2026" for the first month shown and for each January, the others by name alone. */
export function monthWords(day: string, firstDay: string): string {
  const name = new Date(`${day}T12:00:00Z`).toLocaleDateString("en", { month: "long", timeZone: "UTC" });
  return day === firstDay || day.slice(5, 7) === "01" ? `${name} ${day.slice(0, 4)}` : name;
}
