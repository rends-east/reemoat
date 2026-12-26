/** What a group of a view is called, marked with, and what putting a task into it writes. */
import type { ViewGroup } from "@reemoat/protocol";
import { useEffect, useState, startTransition, type ReactNode } from "react";
import type { TaskPatch } from "../api";
import { AgentAvatar, PersonAvatar, StatusMark } from "../parts";
import { statusName } from "../statuses";
import type { TaskStatus } from "../types";
import { nameOf, type Looks } from "./context";

export function groupName(group: ViewGroup, key: string, looks: Looks, parent?: (id: string) => string | undefined): string {
  if (group === "status") return statusName(looks.statuses, key);
  if (group === "project") return key === "none" ? "No project" : (looks.projects.get(key)?.name ?? "Unknown project");
  if (group === "parent") return key === "none" ? "No parent task" : (parent?.(key) ?? "A task you cannot see");
  if (group === "assignee") return key === "none" ? "Unassigned" : (looks.agents.get(key)?.name ?? nameOf(looks.members.get(key)));
  return "All tasks";
}

export function GroupMark({ group, id, looks }: { group: ViewGroup; id: string; looks: Looks }): ReactNode {
  if (group === "status") return <StatusMark status={id as TaskStatus} />;
  if (group !== "assignee" || id === "none") return null;
  const agent = looks.agents.get(id);
  return agent !== undefined ? <AgentAvatar agent={agent} size={18} /> : <PersonAvatar name={nameOf(looks.members.get(id))} size={18} />;
}

export function groupPatch(group: ViewGroup, key: string, looks: Looks): TaskPatch {
  const id = key === "none" ? null : key;
  if (group === "status") return { status: key as TaskStatus };
  if (group === "project") return { projectId: id };
  if (group === "parent") return { parentId: id };
  if (group !== "assignee") return {};
  if (id === null) return { agentId: null, personId: null };
  return looks.agents.has(id) ? { agentId: id } : { personId: id };
}

/** False for the first draw of a layout, which shows the head of each list only; the rest follows without blocking. */
export function useSettled(): boolean {
  const [settled, setSettled] = useState(false);
  useEffect(() => startTransition(() => setSettled(true)), []);
  return settled;
}
export const FIRST_DRAW = 15;
