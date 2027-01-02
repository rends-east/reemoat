import { bySubOrder } from "../ties";
import type { Task } from "../types";

export interface TieRow {
  task: Task;
  step: 0 | 1 | 2;
  kids: TieRow[];
  from: Task | null;
}

export function tied(column: readonly Task[], parents: ReadonlyMap<string, Task> | null): TieRow[] {
  if (parents === null) return column.map((task) => ({ task, step: 0, kids: [], from: null }));
  const here = new Set(column.map((task) => task.id));
  const under = new Map<string, Task[]>();
  for (const task of column) {
    if (task.parentId === null || !here.has(task.parentId)) continue;
    const held = under.get(task.parentId);
    if (held === undefined) under.set(task.parentId, [task]);
    else held.push(task);
  }
  const done = new Set<string>();
  const kidsOf = (task: Task): Task[] => (under.get(task.id) ?? []).filter((one) => !done.has(one.id)).sort((a, b) => (a.stage ?? Infinity) - (b.stage ?? Infinity) || bySubOrder(a, b));
  const deep = (task: Task): TieRow[] =>
    kidsOf(task).flatMap((one) => {
      done.add(one.id);
      return [{ task: one, step: 2, kids: [], from: null } satisfies TieRow, ...deep(one)];
    });
  const row = (task: Task, step: 0 | 1, from: Task | null): TieRow => {
    done.add(task.id);
    return { task, step, from, kids: step === 0 ? kidsOf(task).map((one) => row(one, 1, null)) : deep(task) };
  };
  const roots = column.filter((task) => task.parentId === null || !here.has(task.parentId)).map((task) => row(task, 0, task.parentId === null ? null : (parents.get(task.parentId) ?? null)));
  for (const task of column) if (!done.has(task.id)) roots.push(row(task, 0, null));
  return roots;
}

export const every = (rows: readonly TieRow[]): Task[] => rows.flatMap((row) => [row.task, ...every(row.kids)]);

export const seen = (rows: readonly TieRow[], folded: ReadonlySet<string>): Task[] => rows.flatMap((row) => [row.task, ...(folded.has(row.task.id) ? [] : seen(row.kids, folded))]);

export function paged(rows: readonly TieRow[], limit: number): TieRow[] {
  const drawn: TieRow[] = [];
  let held = 0;
  for (const row of rows) {
    if (held >= limit) break;
    drawn.push(row);
    held += every([row]).length;
  }
  return drawn;
}

export function brothers(rows: readonly TieRow[], id: string): Task[] | null {
  const all = every(rows);
  const task = all.find((one) => one.id === id);
  if (task === undefined || rows.some((row) => row.task.id === id)) return null;
  return all.filter((one) => one.parentId === task.parentId);
}

export const holder = (rows: readonly TieRow[], id: string): number => rows.findIndex((row) => every([row]).some((task) => task.id === id));

export function columnIndex(column: readonly Task[], rows: readonly TieRow[], id: string, index: number): number {
  const others = column.filter((task) => task.id !== id).map((task) => task.id);
  const tops = rows.map((row) => row.task.id).filter((one) => one !== id);
  const before = tops[index];
  if (before !== undefined) return others.indexOf(before);
  const last = tops.at(-1);
  return last === undefined ? 0 : others.indexOf(last) + 1;
}
