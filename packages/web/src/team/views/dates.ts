import { addDays } from "@reemoat/protocol";
import type { Task } from "../types";

export const DAY_WIDTH = 44;

export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export interface Span {
  first: string;
  days: number;
}

export const byCreation = <T extends Pick<Task, "createdAt" | "number">>(tasks: readonly T[]): T[] => [...tasks].sort((a, b) => a.createdAt - b.createdAt || a.number - b.number);

export function stripOf(task: Pick<Task, "startOn" | "dueOn">, born: string): { from: string; to: string } | null {
  if (task.startOn === null && task.dueOn === null) return null;
  if (task.startOn === null) return { from: born < task.dueOn! ? born : task.dueOn!, to: task.dueOn! };
  return barOf(task);
}

export function barOf(task: Pick<Task, "startOn" | "dueOn">): { from: string; to: string } {
  const a = (task.startOn ?? task.dueOn)!;
  const b = (task.dueOn ?? task.startOn)!;
  return a <= b ? { from: a, to: b } : { from: b, to: a };
}

export function monthWords(day: string, firstDay: string): string {
  const name = new Date(`${day}T12:00:00Z`).toLocaleDateString("en", { month: "long", timeZone: "UTC" });
  return day === firstDay || day.slice(5, 7) === "01" ? `${name} ${day.slice(0, 4)}` : name;
}

export const restDay = (day: string): boolean => new Date(`${day}T12:00:00Z`).getUTCDay() % 6 === 0;

export function openingDay(today: string): string {
  const since = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(today, -since - (since < 2 ? 7 : 0));
}
