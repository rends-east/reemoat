import { closed } from "../ties";
import type { Task } from "../types";
import { every, type TieRow } from "./tie";

const found = (rows: readonly TieRow[], id: string): TieRow | undefined => {
  for (const row of rows) {
    const held = row.task.id === id ? row : found(row.kids, id);
    if (held !== undefined) return held;
  }
  return undefined;
};

export const goingAlong = (rows: readonly TieRow[], id: string): Task[] => every(found(rows, id)?.kids ?? []).filter((task) => !closed(task));

export const familyTitle = (kids: number): string => `This task has ${kids === 1 ? "a subtask" : `${kids} subtasks`}`;
export const familyAsk = (key: string, kids: number): string => `Move ${key} together with ${kids === 1 ? "it" : "them"}?`;
export const allWords = (kids: number): string => (kids === 1 ? "Move both" : `Move all ${kids + 1}`);
export const onlyWords = (key: string): string => `Move only ${key}`;
export const startsWords = (count: number, name: string | undefined): string | null => (count === 0 ? null : count === 1 ? `Starts ${name ?? "1 agent"}` : `Starts ${count} agents`);

export function staged(columns: ReadonlyMap<string, Task[]>, task: Task, from: string, to: string, index: number): Map<string, Task[]> {
  const next = new Map(columns);
  next.set(from, (columns.get(from) ?? []).filter((one) => one.id !== task.id));
  const there = (columns.get(to) ?? []).filter((one) => one.id !== task.id);
  there.splice(Math.max(0, Math.min(index, there.length)), 0, task);
  next.set(to, there);
  return next;
}
