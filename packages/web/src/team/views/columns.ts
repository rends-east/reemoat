/** The table's columns and the order of its rows; no React, so the checks can run it. */
import { propId, type PropField, type ViewDefinition, type ViewGroup, type ViewSection } from "@reemoat/protocol";
import type { Task } from "../types";

export const COLUMN_IDS = ["key", "title", "status", "priority", "assignee", "project", "labels", "stage", "dueOn", "updatedAt", "startOn", "subtasks", "createdAt", "creator"] as const;
export type ColumnId = (typeof COLUMN_IDS)[number];
const SHOWN_FIRST = 10;

export const COLUMN_NAME: Record<ColumnId, string> = {
  key: "Key", title: "Title", status: "Status", priority: "Priority", assignee: "Assignee", project: "Project", labels: "Labels", stage: "Stage",
  dueOn: "Due", updatedAt: "Updated", startOn: "Start", subtasks: "Subtasks", createdAt: "Created", creator: "Created by",
};

export const DEFAULT_WIDTH: Record<ColumnId, number> = {
  key: 90, title: 320, status: 130, priority: 110, assignee: 140, project: 140, labels: 180, stage: 80, dueOn: 90, updatedAt: 90, startOn: 90, subtasks: 90, createdAt: 90, creator: 130,
};

/** One of the task's own, or a property's. */
export type AnyColumn = ColumnId | PropField;
const PROP_WIDTH = 140;

export const widthFor = (id: AnyColumn): number => (DEFAULT_WIDTH as Readonly<Record<string, number>>)[id] ?? PROP_WIDTH;

const known = (id: string): id is AnyColumn => (COLUMN_IDS as readonly string[]).includes(id) || propId(id) !== null;

/** The definition's own, unknown ones left out; the title is always there. */
export function columnsOf(definition: ViewDefinition): { id: AnyColumn; width: number }[] {
  const chosen = definition.columns.flatMap((one) => (known(one.id) ? [{ id: one.id, width: one.width || widthFor(one.id) }] : []));
  const list: { id: AnyColumn; width: number }[] = chosen.length > 0 ? chosen : COLUMN_IDS.slice(0, SHOWN_FIRST).map((id) => ({ id, width: DEFAULT_WIDTH[id] }));
  return list.some((one) => one.id === "title") ? list : [{ id: "title", width: DEFAULT_WIDTH.title }, ...list];
}

export const resized = (definition: ViewDefinition, id: AnyColumn, width: number): ViewDefinition["columns"] =>
  columnsOf(definition).map((one) => (one.id === id ? { id, width: Math.round(width) } : one));

export function movedColumn(definition: ViewDefinition, id: AnyColumn, by: -1 | 1): ViewDefinition["columns"] {
  const list = columnsOf(definition);
  const at = list.findIndex((one) => one.id === id);
  const to = at + by;
  if (at < 0 || to < 0 || to >= list.length) return list;
  [list[at], list[to]] = [list[to]!, list[at]!];
  return list;
}

export type TableRow = { kind: "group"; key: string; count: number } | { kind: "task"; task: Task; depth: number; children: number; open: boolean };

/** Group heads and tasks in one list; with `subtasks`, a task stands under its parent where both are in the group. */
export function tableRows(groups: readonly ViewSection<Task>[], group: ViewGroup | PropField, subtasks: boolean, folded: ReadonlySet<string>): TableRow[] {
  const rows: TableRow[] = [];
  for (const section of groups) {
    if (group !== "none") rows.push({ kind: "group", key: section.key, count: section.tasks.length });
    if (!subtasks) {
      for (const task of section.tasks) rows.push({ kind: "task", task, depth: 0, children: 0, open: false });
      continue;
    }
    const here = new Set(section.tasks.map((task) => task.id));
    const under = new Map<string, Task[]>();
    const tops: Task[] = [];
    for (const task of section.tasks) {
      if (task.parentId === null || !here.has(task.parentId)) tops.push(task);
      else under.set(task.parentId, [...(under.get(task.parentId) ?? []), task]);
    }
    const walk = (task: Task, depth: number): void => {
      const children = under.get(task.id) ?? [];
      const open = !folded.has(task.id);
      rows.push({ kind: "task", task, depth, children: children.length, open });
      if (open) for (const child of children) walk(child, depth + 1);
    };
    for (const task of tops) walk(task, 0);
  }
  return rows;
}
