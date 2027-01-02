import { addDays } from "@reemoat/protocol";
import type { Task } from "../types";

export const DAY_WIDTH = 44;
const MARGIN = 3;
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

export const filled = (span: Span, fit: number): Span => (fit > span.days ? { first: span.first, days: Math.min(LONGEST, fit) } : span);

export function monthWords(day: string, firstDay: string): string {
  const name = new Date(`${day}T12:00:00Z`).toLocaleDateString("en", { month: "long", timeZone: "UTC" });
  return day === firstDay || day.slice(5, 7) === "01" ? `${name} ${day.slice(0, 4)}` : name;
}

export const restDay = (day: string): boolean => new Date(`${day}T12:00:00Z`).getUTCDay() % 6 === 0;

export function openingDay(today: string): string {
  const since = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(today, -since - (since < 2 ? 7 : 0));
}

export const reaching = (span: Span, day: string): Span => (day < span.first ? { first: day, days: Math.min(LONGEST, span.days + daysBetween(day, span.first)) } : span);
