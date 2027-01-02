import { peopleOf, propId, type PropField } from "@reemoat/protocol";
import { PRIORITY_NAME, taskKey } from "../parts";
import { propertyOf, valueWords } from "../properties/model";
import { statusName } from "../statuses";
import { labelsOf } from "../ties";
import type { Task } from "../types";
import type { AnyColumn, ColumnId } from "./columns";
import { nameOf, type Looks } from "./context";

const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10);

export function cellWords(id: AnyColumn, task: Task, looks: Looks, today: string): string {
  const own = propId(id);
  if (own !== null) {
    const property = propertyOf(looks.properties, id);
    const value = task.properties?.[own];
    if (property === undefined || value === undefined) return "";
    return property.type === "date" || property.type === "link" || property.type === "number" ? String(value) : valueWords(property, value, looks.memberList, today);
  }
  switch (id as Exclude<ColumnId, PropField>) {
    case "key": return taskKey(task);
    case "title": return task.title;
    case "status": return statusName(looks.statuses, task.status);
    case "priority": return PRIORITY_NAME[task.priority];
    case "assignee": {
      if (task.squadId != null) return looks.squads.get(task.squadId)?.name ?? "";
      if (task.agentId !== null) return looks.agents.get(task.agentId)?.name ?? "";
      return peopleOf(task).map((one) => nameOf(looks.members.get(one))).join(", ");
    }
    case "project": return looks.projects.get(task.projectId ?? "")?.name ?? "";
    case "labels": return labelsOf(task, looks.labels).map((label) => label.name).join(", ");
    case "stage": return task.stage === null ? "" : String(task.stage);
    case "subtasks": return task.children.total === 0 ? "" : `${task.children.closed}/${task.children.total}`;
    case "startOn": return task.startOn ?? "";
    case "dueOn": return task.dueOn ?? "";
    case "createdAt": return dayOf(task.createdAt);
    case "updatedAt": return dayOf(task.updatedAt);
    case "creator": return looks.agents.get(task.createdBy)?.name ?? nameOf(looks.members.get(task.createdBy));
  }
}

const quoted = (value: string): string => {
  const safe = /^[=+\-@\t\r]/.test(value) && !/^-?\d+(\.\d+)?$/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

export const csv = (rows: readonly (readonly string[])[]): string => rows.map((row) => row.map(quoted).join(",")).join("\r\n") + "\r\n";

export function found(task: Task, query: string): boolean {
  const words = query.trim().toLowerCase();
  return words === "" || task.title.toLowerCase().includes(words) || taskKey(task).toLowerCase().includes(words) || String(task.number) === words.replace(/^#/, "");
}
