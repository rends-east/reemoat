import type { TaskMove, TaskPatch } from "../api";
import { bySubOrder } from "../ties";
import type { PropertyValue, Task } from "../types";

export type Field = "status" | "priority" | "assignee" | "projectId" | "labelIds" | "startOn" | "dueOn" | "parentId" | "stage" | "place" | "subPlace" | `prop:${string}`;

const PLAIN = ["status", "priority", "projectId", "startOn", "dueOn", "parentId", "stage"] as const;

const who = (task: Task): string => `${task.squadId ?? ""}|${task.personId ?? ""}|${task.squadId == null ? (task.agentId ?? "") : ""}`;

export function assigneeBack(task: Task): { squadId: string } | { agentId: string | null; personId: string | null } {
  return task.squadId != null ? { squadId: task.squadId } : { agentId: task.agentId, personId: task.personId };
}

function read(task: Task, field: Field): unknown {
  if (field === "assignee") return who(task);
  if (field === "labelIds") return [...task.labelIds].sort().join();
  if (field === "place") return task.position;
  if (field === "subPlace") return task.subPosition ?? null;
  if (field.startsWith("prop:")) return task.properties?.[field.slice(5)] ?? null;
  return task[field as (typeof PLAIN)[number]] ?? null;
}

export function changedFields(before: Task, after: Task): Field[] {
  const props = new Set([...Object.keys(before.properties ?? {}), ...Object.keys(after.properties ?? {})]);
  const all: Field[] = [...PLAIN, "assignee", "labelIds", ...[...props].map((id): Field => `prop:${id}`)];
  const found = all.filter((field) => read(before, field) !== read(after, field));
  if (before.status === after.status && before.position !== after.position) found.push("place");
  if (before.parentId === after.parentId && before.parentId !== null && (before.subPosition ?? null) !== (after.subPosition ?? null)) found.push("subPlace");
  return found;
}

export interface Change {
  before: Task;
  after: Task;
  fields: Field[];
}

export interface Step {
  id: string;
  fields: Field[];
  lost: boolean;
  move?: Omit<TaskMove, "above" | "below">;
  patch?: TaskPatch;
}

const labelsBack = (change: Change, now: Task): { ids: string[]; whole: boolean } => {
  const { before, after } = change;
  const added = after.labelIds.filter((id) => !before.labelIds.includes(id));
  const removed = before.labelIds.filter((id) => !after.labelIds.includes(id));
  const drop = added.filter((id) => now.labelIds.includes(id));
  const back = removed.filter((id) => !now.labelIds.includes(id));
  return { ids: [...now.labelIds.filter((id) => !drop.includes(id)), ...back], whole: drop.length === added.length && back.length === removed.length };
};

export function undoStep(change: Change, now: Task | undefined): Step {
  const { before, after, fields } = change;
  if (now === undefined) return { id: before.id, fields: [], lost: true };
  const labels = fields.includes("labelIds") ? labelsBack(change, now) : null;
  const mine = fields.filter((field) => {
    if (field === "labelIds") return labels !== null && labels.ids.join() !== now.labelIds.join();
    if (field === "place") return now.status === after.status && now.position === after.position;
    return read(now, field) === read(after, field);
  });
  const lost = mine.length < fields.length || (labels !== null && !labels.whole);
  const step: Step = { id: before.id, fields: mine, lost };
  const patch: TaskPatch = {};
  const properties: Record<string, PropertyValue | null> = {};
  for (const field of mine) {
    if (field === "priority") patch.priority = before.priority;
    else if (field === "projectId") patch.projectId = before.projectId;
    else if (field === "startOn") patch.startOn = before.startOn;
    else if (field === "dueOn") patch.dueOn = before.dueOn;
    else if (field === "parentId") patch.parentId = before.parentId;
    else if (field === "stage") patch.stage = before.stage;
    else if (field === "labelIds") patch.labelIds = labels!.ids;
    else if (field.startsWith("prop:")) properties[field.slice(5)] = before.properties?.[field.slice(5)] ?? null;
  }
  if (Object.keys(properties).length > 0) patch.properties = properties;
  if (mine.includes("status") || mine.includes("place")) {
    step.move = { ...(mine.includes("status") && { status: before.status, ...assigneeBack(mine.includes("assignee") ? before : now) }), ...(!mine.includes("status") && mine.includes("assignee") && assigneeBack(before)), start: false };
  } else if (mine.includes("assignee")) Object.assign(patch, assigneeBack(before));
  if (Object.keys(patch).length > 0) step.patch = { ...patch, start: false };
  return step;
}

export function neighbours(order: readonly string[], now: readonly string[], id: string): { above: string | null; below: string | null } {
  const rest = now.filter((one) => one !== id);
  const above = order.slice(0, Math.max(0, order.indexOf(id))).reverse().find((one) => rest.includes(one)) ?? null;
  const below = rest[above === null ? 0 : rest.indexOf(above) + 1] ?? null;
  return { above, below };
}

export function columnOrder(tasks: readonly Task[], status: string): string[] {
  return tasks.filter((one) => one.status === status).sort((a, b) => a.position - b.position).map((one) => one.id);
}

export function siblingOrder(tasks: readonly Task[], parentId: string): string[] {
  return tasks.filter((one) => one.parentId === parentId).sort(bySubOrder).map((one) => one.id);
}
