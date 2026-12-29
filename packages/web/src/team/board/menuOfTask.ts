/** What the menu of a task, or of several chosen, says and does; no React, so the checks can run it. */
import { ArrowDown, ArrowUpRight, ArrowDownToLine, ArrowUp, ArrowUpDown, ArrowUpToLine, CalendarClock, CalendarDays, CircleDot, ExternalLink, FolderKanban, Flag, Hash, Link2, Tag, Trash2, UserRound } from "lucide-react";
import { createElement, type ReactNode } from "react";
import { ProjectIcon } from "../projects/ProjectIcon";
import type { MenuItem } from "../../ui/kit/menuModel";
import { dayText } from "../../ui/kit/days";
import { mayStart } from "../agents/model";
import type { Squad } from "../squads/types";
import { squadValue } from "../squads/words";
import type { Agent, Label, LabelColor, Member, Priority, Project, Task } from "../types";

export type Way = "up" | "down" | "top" | "bottom";
export type DayKey = "startOn" | "dueOn";

export const PERSON = "person:";

/** The value a picker holds for whoever a task is given to; `Assign.tsx`'s `assigneeOf` says the same. */
export const assigneeValue = (task: Pick<Task, "squadId" | "personId" | "agentId">): string =>
  task.squadId != null ? squadValue(task.squadId) : task.personId !== null ? `${PERSON}${task.personId}` : (task.agentId ?? "");

export interface MenuLists {
  statuses: readonly { key: string; name: string }[];
  priorities: readonly { key: Priority; name: string }[];
  agents: readonly Agent[];
  members: readonly Member[];
  squads: readonly Squad[];
  projects: readonly Project[];
  labels: readonly Label[];
}

/** What is drawn: the page lends its own marks, a check lends none. */
export interface MenuMarks {
  status(key: string): ReactNode;
  priority(priority: Priority): ReactNode;
  agent(agent: Agent): ReactNode;
  person(name: string): ReactNode;
  squad(): ReactNode;
  label(color: LabelColor): ReactNode;
  /** `clearable`: some of the tasks have a day though they do not share one. */
  calendar(value: string | null, onPick: (day: string | null) => void, clearable: boolean): ReactNode;
}

export interface MenuActs {
  open(): void;
  openNew(): void;
  status(status: string): void;
  priority(priority: Priority): void;
  assign(value: string): void;
  project(id: string | null): void;
  labels(add: string[], remove: string[]): void;
  day(key: DayKey, day: string | null): void;
  step(way: Way): void;
  copyLink(): void;
  copyKey(): void;
  remove(): void;
}

export interface MenuIn {
  tasks: readonly Task[];
  /** Nothing is offered to change for a reader. */
  write: boolean;
  remove: boolean;
  /** Where the task stands in a column the board orders; null where the order is not the board's own. */
  order: { at: number; of: number } | null;
  today: string;
  lists: MenuLists;
  marks: MenuMarks;
  acts: MenuActs;
}

/** The one value all of them hold, or null where they differ. */
function shared<T>(tasks: readonly Task[], read: (task: Task) => T): T | null {
  const first = tasks[0];
  if (first === undefined) return null;
  const value = read(first);
  return tasks.every((task) => read(task) === value) ? value : null;
}

const person = (member: Member): string => member.name || member.email || "Somebody";

export function taskMenu({ tasks, write, remove, order, today, lists, marks, acts }: MenuIn): MenuItem[] {
  const many = tasks.length > 1;
  const items: MenuItem[] = [];
  if (many) items.push({ kind: "heading", label: `${tasks.length} tasks` });
  else {
    items.push({ kind: "act", label: "Open", icon: ArrowUpRight, onPick: acts.open });
    items.push({ kind: "act", label: "Open in a new tab", icon: ExternalLink, onPick: acts.openNew });
  }
  if (write) {
    items.push({ kind: "line" });
    items.push(statusSub(tasks, lists, marks, acts));
    items.push(prioritySub(tasks, lists, marks, acts));
    items.push(assigneeSub(tasks, lists, marks, acts));
    items.push(projectSub(tasks, lists, acts));
    items.push(labelsSub(tasks, lists, marks, acts));
    items.push(daySub("startOn", tasks, today, marks, acts), daySub("dueOn", tasks, today, marks, acts));
    if (order !== null && !many) {
      items.push({ kind: "line" });
      items.push({
        kind: "sub",
        label: "Move",
        icon: ArrowUpDown,
        items: (
          [
            ["up", "Up", ArrowUp, order.at === 0],
            ["down", "Down", ArrowDown, order.at >= order.of - 1],
            ["top", "To the top", ArrowUpToLine, order.at === 0],
            ["bottom", "To the bottom", ArrowDownToLine, order.at >= order.of - 1],
          ] as const
        ).map(([way, label, icon, disabled]): MenuItem => ({ kind: "act", label, icon, disabled, onPick: () => acts.step(way) })),
      });
    }
  }
  if (!many) {
    items.push({ kind: "line" });
    items.push({ kind: "act", label: "Copy link", icon: Link2, onPick: acts.copyLink });
    items.push({ kind: "act", label: "Copy key", icon: Hash, onPick: acts.copyKey });
  }
  if (remove) {
    items.push({ kind: "line" });
    items.push({ kind: "act", label: many ? `Delete ${tasks.length} tasks…` : "Delete task…", icon: Trash2, danger: true, onPick: acts.remove });
  }
  return items;
}

export function assigneeSub(tasks: readonly Task[], lists: MenuLists, marks: MenuMarks, acts: MenuActs): Extract<MenuItem, { kind: "sub" }> {
  const now = shared(tasks, assigneeValue);
  const pick = (value: string, label: string, mark: ReactNode | undefined, barred: boolean, hint?: string): MenuItem =>
    barred
      ? { kind: "act", label, ...(mark === undefined ? {} : { mark }), ...(hint === undefined ? {} : { hint }), disabled: true, onPick: () => {} }
      : { kind: "pick", label, ...(mark === undefined ? {} : { mark }), checked: now === value, onPick: () => acts.assign(value) };
  const agents = lists.agents.filter((one) => one.archived !== true);
  const squads = lists.squads.map((squad): MenuItem => {
    const leader = lists.agents.find((one) => one.id === squad.leaderId);
    return pick(squadValue(squad.id), squad.name, marks.squad(), leader === undefined || leader.archived === true || !mayStart(leader), "You may not start its leader");
  });
  const group = (label: string, rows: MenuItem[]): MenuItem[] => (rows.length === 0 ? [] : [{ kind: "heading", label }, ...rows]);
  const names = new Map<string, string>([
    ...agents.map((one): [string, string] => [one.id, one.name]),
    ...lists.members.map((one): [string, string] => [`${PERSON}${one.userId}`, person(one)]),
    ...lists.squads.map((one): [string, string] => [squadValue(one.id), one.name]),
  ]);
  return {
    kind: "sub",
    label: "Assignee",
    icon: UserRound,
    search: true,
    ...(now === null ? {} : { value: now === "" ? "Unassigned" : (names.get(now) ?? "") }),
    items: [
      pick("", "Unassigned", undefined, false),
      ...group("Squads", squads),
      ...group("Agents", agents.map((one) => pick(one.id, one.name, marks.agent(one), !mayStart(one), "You may not start it"))),
      ...group("People", lists.members.map((one) => pick(`${PERSON}${one.userId}`, person(one), marks.person(person(one)), false))),
    ],
  };
}

export function labelsSub(tasks: readonly Task[], lists: MenuLists, marks: MenuMarks, acts: MenuActs): Extract<MenuItem, { kind: "sub" }> {
  const on = (id: string): boolean => tasks.every((task) => task.labelIds.includes(id));
  const named = lists.labels.filter((one) => tasks.some((task) => task.labelIds.includes(one.id))).map((one) => one.name);
  return {
    kind: "sub",
    label: "Labels",
    icon: Tag,
    search: true,
    ...(named.length === 0 ? {} : { value: named.join(", ") }),
    items: lists.labels.map((one): MenuItem => ({ kind: "pick", label: one.name, mark: marks.label(one.color), checked: on(one.id), mixed: !on(one.id) && tasks.some((task) => task.labelIds.includes(one.id)), keep: true, onPick: () => (on(one.id) ? acts.labels([], [one.id]) : acts.labels([one.id], [])) })),
  };
}

export function statusSub(tasks: readonly Task[], lists: MenuLists, marks: MenuMarks, acts: MenuActs): Extract<MenuItem, { kind: "sub" }> {
  const status = shared(tasks, (task) => task.status);
  return {
    kind: "sub",
    label: "Status",
    icon: CircleDot,
    ...(status === null ? {} : { value: lists.statuses.find((one) => one.key === status)?.name ?? status }),
    items: lists.statuses.map((one) => ({ kind: "pick" as const, label: one.name, mark: marks.status(one.key), checked: one.key === status, onPick: () => acts.status(one.key) })),
  };
}

export function prioritySub(tasks: readonly Task[], lists: MenuLists, marks: MenuMarks, acts: MenuActs): Extract<MenuItem, { kind: "sub" }> {
  const priority = shared(tasks, (task) => task.priority);
  return {
    kind: "sub",
    label: "Priority",
    icon: Flag,
    ...(priority === null ? {} : { value: lists.priorities.find((one) => one.key === priority)?.name ?? priority }),
    items: lists.priorities.map((one) => ({ kind: "pick" as const, label: one.name, mark: marks.priority(one.key), checked: one.key === priority, onPick: () => acts.priority(one.key) })),
  };
}

export function projectSub(tasks: readonly Task[], lists: MenuLists, acts: MenuActs): Extract<MenuItem, { kind: "sub" }> {
  const project = shared(tasks, (task) => task.projectId ?? "");
  return {
    kind: "sub",
    label: "Project",
    icon: FolderKanban,
    search: true,
    ...(project === null ? {} : { value: lists.projects.find((one) => one.id === project)?.name ?? "No project" }),
    items: [
      { kind: "pick", label: "No project", checked: project === "", onPick: () => acts.project(null) },
      ...lists.projects.filter((one) => one.archived !== true).map((one): MenuItem => ({ kind: "pick", label: one.name, mark: createElement(ProjectIcon, { project: one }), checked: one.id === project, onPick: () => acts.project(one.id) })),
    ],
  };
}

export function daySub(key: DayKey, tasks: readonly Task[], today: string, marks: MenuMarks, acts: MenuActs): Extract<MenuItem, { kind: "sub" }> {
  const day = shared(tasks, (task) => task[key] ?? "");
  const label = key === "startOn" ? "Start" : "Due";
  return {
    kind: "sub",
    label,
    icon: key === "startOn" ? CalendarDays : CalendarClock,
    ...(day === null || day === "" ? {} : { value: dayText(day, today) }),
    items: [{ kind: "custom", pad: true, label: `${label} date`, render: (close) => marks.calendar(day === null || day === "" ? null : day, (next) => (acts.day(key, next), close()), day === null && tasks.some((task) => task[key] != null)) }],
  };
}
