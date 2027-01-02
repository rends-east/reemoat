import { peopleOf, propId, type PropField, type ViewGroup } from "@reemoat/protocol";
import { useEffect, useState, startTransition, type ReactNode } from "react";
import type { TaskPatch } from "../api";
import { AgentAvatar, PersonAvatar, StatusMark } from "../parts";
import { ProjectIcon } from "../projects/ProjectIcon";
import { statusName } from "../statuses";
import { OptionDot } from "../properties/marks";
import { propertyOf } from "../properties/model";
import type { PropertyValues, Task, TaskStatus } from "../types";
import { nameOf, type Looks } from "./context";

export function groupName(group: ViewGroup | PropField, key: string, looks: Looks, parent?: (id: string) => string | undefined): string {
  if (group === "status") return statusName(looks.statuses, key);
  const own = propertyOf(looks.properties, group);
  if (own !== undefined) return own.options.find((one) => one.id === key)?.name ?? "No value";
  if (group === "project") return key === "none" ? "No project" : (looks.projects.get(key)?.name ?? "Unknown project");
  if (group === "parent") return key === "none" ? "No parent task" : (parent?.(key) ?? "A task you cannot see");
  if (group === "assignee") return key === "none" ? "Unassigned" : (looks.agents.get(key)?.name ?? nameOf(looks.members.get(key)));
  return "All tasks";
}

export function GroupMark({ group, id, looks }: { group: ViewGroup | PropField; id: string; looks: Looks }): ReactNode {
  if (group === "status") return <StatusMark status={id as TaskStatus} />;
  const option = propertyOf(looks.properties, group)?.options.find((one) => one.id === id);
  if (option !== undefined) return <OptionDot color={option.color} />;
  if (group === "project") {
    const project = looks.projects.get(id);
    return project === undefined ? null : <ProjectIcon project={project} />;
  }
  if (group !== "assignee" || id === "none") return null;
  const agent = looks.agents.get(id);
  return agent !== undefined ? <AgentAvatar agent={agent} size={18} /> : <PersonAvatar name={nameOf(looks.members.get(id))} size={18} />;
}

export function groupPatch(group: ViewGroup | PropField, key: string, looks: Looks, held?: { task: Task; from: string }): TaskPatch {
  const id = key === "none" ? null : key;
  if (group === "status") return { status: key as TaskStatus };
  if (group === "project") return { projectId: id };
  if (group === "parent") return { parentId: id };
  const own = propId(group);
  if (own !== null) return { properties: { [own]: id } };
  if (group !== "assignee") return {};
  const people = held === undefined ? [] : peopleOf(held.task);
  if (held !== undefined && people.includes(held.from)) {
    if (id === null) return { personIds: people.filter((one) => one !== held.from) };
    if (looks.agents.has(id)) return { agentId: id };
    return { personIds: people.includes(id) ? people.filter((one) => one !== held.from) : people.map((one) => (one === held.from ? id : one)) };
  }
  if (id === null) return { agentId: null, personId: null };
  return looks.agents.has(id) ? { agentId: id } : { personId: id };
}

export function newIn(group: ViewGroup | PropField, key: string, looks: Looks, preset: { projectId?: string }): { projectId?: string; status?: TaskStatus; agentId?: string; properties?: PropertyValues } {
  const own = propId(group);
  if (own !== null) return key === "none" ? preset : { ...preset, properties: { [own]: key } };
  if (group === "status") return { ...preset, status: key as TaskStatus };
  if (group === "project") return key === "none" ? {} : { projectId: key };
  return group === "assignee" && looks.agents.has(key) ? { ...preset, agentId: key } : preset;
}

export function useSettled(): boolean {
  const [settled, setSettled] = useState(false);
  useEffect(() => startTransition(() => setSettled(true)), []);
  return settled;
}
export const FIRST_DRAW = 15;
