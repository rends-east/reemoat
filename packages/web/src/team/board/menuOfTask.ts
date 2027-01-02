import { Bin } from "@reemoat/ui";
import { peopleOf } from "@reemoat/protocol";
import { ArrowDown, ArrowUpRight, ArrowDownToLine, ArrowUp, ArrowUpDown, ArrowUpToLine, CalendarDays, CircleDot, Clock, ExternalLink, FolderKanban, Flag, Hash, Link2, ListPlus, ListTree, Mail, MailOpen, Pencil, Pin, PinOff, Tag, Type, UserRound } from "lucide-react";
import { createElement, type ReactNode } from "react";
import { ProjectIcon } from "../projects/ProjectIcon";
import type { MenuItem } from "../../ui/kit/menuModel";
import { spanWords, type Span, type SpanSide } from "../../ui/kit/days";
import { mayStart } from "../agents/model";
import type { Squad } from "../squads/types";
import { squadValue } from "../squads/words";
import type { Agent, Label, LabelColor, Member, Priority, Project, Task } from "../types";

export type Way = "up" | "down" | "top" | "bottom";
export interface DatesShown extends Span {
  side: SpanSide;
  mixed: Partial<Record<SpanSide, boolean>>;
  onPick: (side: SpanSide, day: string | null) => void;
}

export const PERSON = "person:";

export const assigneeValue = (task: Pick<Task, "squadId" | "personId" | "agentId">): string => {
  if (task.squadId != null) return squadValue(task.squadId);
  const [one] = peopleOf(task);
  return one === undefined ? (task.agentId ?? "") : `${PERSON}${one}`;
};

export interface MenuLists {
  statuses: readonly { key: string; name: string }[];
  priorities: readonly { key: Priority; name: string }[];
  agents: readonly Agent[];
  members: readonly Member[];
  squads: readonly Squad[];
  projects: readonly Project[];
  labels: readonly Label[];
}

export interface MenuMarks {
  status(key: string): ReactNode;
  priority(priority: Priority): ReactNode;
  agent(agent: Agent): ReactNode;
  person(name: string): ReactNode;
  squad(): ReactNode;
  label(color: LabelColor): ReactNode;
  dates(shown: DatesShown): ReactNode;
}

export interface MenuActs {
  open(): void;
  openNew(): void;
  status(status: string): void;
  priority(priority: Priority): void;
  assign(value: string): void;
  project(id: string | null): void;
  labels(add: string[], remove: string[]): void;
  date(side: SpanSide, day: string | null): void;
  step(way: Way): void;
  copyLink(): void;
  copyKey(): void;
  remove(): void;
  copyTitled?(): void;
  rename?(): void;
  subtask?(): void;
  link?(kind: Link): void;
  unparent?(): void;
}

export type Link = "parent" | "subtask" | "waits" | "blocks" | "duplicate";

export function relationsSub(parent: { id: string | null; key: string | null }, acts: { link(kind: Link): void; unparent(): void }): MenuItem {
  const link = (label: string, kind: Link): MenuItem => ({ kind: "act", label, onPick: () => acts.link(kind) });
  return {
    kind: "sub",
    label: "Relations",
    icon: ListTree,
    items: [
      link(parent.id === null ? "Set the parent…" : "Change the parent…", "parent"),
      ...(parent.id === null ? [] : [{ kind: "act", label: parent.key === null ? "Remove from the parent" : `Remove from ${parent.key}`, onPick: acts.unparent } satisfies MenuItem]),
      link("Add a subtask…", "subtask"),
      link("Waits for…", "waits"),
      link("Blocks…", "blocks"),
      link("Duplicate of…", "duplicate"),
    ],
  };
}

export interface MenuIn {
  tasks: readonly Task[];
  write: boolean;
  remove: boolean;
  order: { at: number; of: number } | null;
  today: string;
  lists: MenuLists;
  marks: MenuMarks;
  acts: MenuActs;
  pin?: { on: boolean; toggle(): void } | undefined;
  inbox?: { unread: boolean; toggleRead(): void; choices: readonly { label: string; value: string; pick(): void }[]; ownTime(): void } | undefined;
  parentKey?: string | null | undefined;
}

function shared<T>(tasks: readonly Task[], read: (task: Task) => T): T | null {
  const first = tasks[0];
  if (first === undefined) return null;
  const value = read(first);
  return tasks.every((task) => read(task) === value) ? value : null;
}

const person = (member: Member): string => member.name || member.email || "Somebody";

export function taskMenu({ tasks, write, remove, order, today, lists, marks, acts, pin, inbox, parentKey }: MenuIn): MenuItem[] {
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
    items.push(datesSub(tasks, today, marks, acts));
    const [one] = tasks;
    if (!many && one !== undefined && acts.link !== undefined && acts.unparent !== undefined) items.push(relationsSub({ id: one.parentId, key: parentKey ?? null }, { link: acts.link, unparent: acts.unparent }));
  }
  const kept: MenuItem[] = [];
  if (!many) {
    if (write && acts.rename !== undefined) kept.push({ kind: "act", label: "Rename…", icon: Pencil, onPick: acts.rename });
    if (write && acts.subtask !== undefined) kept.push({ kind: "act", label: "Create subtask", icon: ListPlus, onPick: acts.subtask });
    if (write && order !== null) {
      kept.push({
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
    if (pin !== undefined) kept.push({ kind: "act", label: pin.on ? "Unpin" : "Pin", icon: pin.on ? PinOff : Pin, onPick: pin.toggle });
    const held = inbox;
    if (held !== undefined) {
      kept.push({
        kind: "sub",
        label: "Snooze",
        icon: Clock,
        items: [
          ...held.choices.map((one): MenuItem => ({ kind: "act", label: one.label, value: one.value, onPick: one.pick })),
          { kind: "line" },
          { kind: "act", label: "Pick a time…", onPick: held.ownTime },
        ],
      });
      kept.push({ kind: "act", label: held.unread ? "Mark as read" : "Mark as unread", icon: held.unread ? MailOpen : Mail, onPick: held.toggleRead });
    }
  }
  if (kept.length > 0) items.push({ kind: "line" }, ...kept);
  if (!many) {
    items.push({ kind: "line" });
    items.push({ kind: "act", label: "Copy link", icon: Link2, onPick: acts.copyLink });
    if (acts.copyTitled !== undefined) items.push({ kind: "act", label: "Copy link with title", icon: Type, onPick: acts.copyTitled });
    items.push({ kind: "act", label: "Copy key", icon: Hash, onPick: acts.copyKey });
  }
  if (remove) {
    items.push({ kind: "line" });
    items.push({ kind: "act", label: many ? `Delete ${tasks.length} tasks…` : "Delete task…", icon: Bin, danger: true, onPick: acts.remove });
  }
  return items;
}

export const titledLink = (title: string, url: string): string => `[${title.replace(/[\\[\]]/g, "\\$&")}](${url})`;

export function assigneeSub(tasks: readonly Task[], lists: MenuLists, marks: MenuMarks, acts: Pick<MenuActs, "assign">): Extract<MenuItem, { kind: "sub" }> {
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
  const named = now === null ? null : now === "" ? "Unassigned" : (names.get(now) ?? "");
  return {
    kind: "sub",
    label: "Assignee",
    icon: UserRound,
    search: true,
    ...(named === null ? {} : { value: named }),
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

export function statusSub(tasks: readonly Task[], lists: MenuLists, marks: MenuMarks, acts: Pick<MenuActs, "status">): Extract<MenuItem, { kind: "sub" }> {
  const status = shared(tasks, (task) => task.status);
  return {
    kind: "sub",
    label: "Status",
    icon: CircleDot,
    ...(status === null ? {} : { value: lists.statuses.find((one) => one.key === status)?.name ?? status }),
    items: lists.statuses.map((one) => ({ kind: "pick" as const, label: one.name, mark: marks.status(one.key), checked: one.key === status, keep: "one" as const, onPick: () => acts.status(one.key) })),
  };
}

export function prioritySub(tasks: readonly Task[], lists: MenuLists, marks: MenuMarks, acts: Pick<MenuActs, "priority">): Extract<MenuItem, { kind: "sub" }> {
  const priority = shared(tasks, (task) => task.priority);
  return {
    kind: "sub",
    label: "Priority",
    icon: Flag,
    ...(priority === null ? {} : { value: lists.priorities.find((one) => one.key === priority)?.name ?? priority }),
    items: lists.priorities.map((one) => ({ kind: "pick" as const, label: one.name, mark: marks.priority(one.key), checked: one.key === priority, keep: "one" as const, onPick: () => acts.priority(one.key) })),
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
      { kind: "pick", label: "No project", checked: project === "", keep: "one", onPick: () => acts.project(null) },
      ...lists.projects.filter((one) => one.archived !== true).map((one): MenuItem => ({ kind: "pick", label: one.name, mark: createElement(ProjectIcon, { project: one }), checked: one.id === project, keep: "one", onPick: () => acts.project(one.id) })),
    ],
  };
}

export function datesSub(tasks: readonly Task[], today: string, marks: MenuMarks, acts: Pick<MenuActs, "date">, side: SpanSide = "start"): Extract<MenuItem, { kind: "sub" }> {
  const start = shared(tasks, (task) => task.startOn ?? "") || null;
  const due = shared(tasks, (task) => task.dueOn ?? "") || null;
  const mixed = { start: start === null && tasks.some((task) => task.startOn !== null), due: due === null && tasks.some((task) => task.dueOn !== null) };
  const words = spanWords({ start, due }, today);
  return {
    kind: "sub",
    label: "Dates",
    icon: CalendarDays,
    words: ["start", "due"],
    ...(words === "" ? {} : { value: words }),
    items: [{ kind: "custom", pad: true, label: "Dates", render: () => marks.dates({ start, due, side, mixed, onPick: acts.date }) }],
  };
}

export function closing(items: readonly MenuItem[]): MenuItem[] {
  return items.map((item): MenuItem => {
    if (item.kind === "sub") return { ...item, items: closing(item.items) };
    if (item.kind === "custom") return { ...item, render: (close) => item.render(close, close) };
    if (item.kind === "pick") return item.keep === "one" ? { ...item, keep: false } : item;
    if (item.kind !== "act" || item.keep !== "one") return item;
    const { keep: _stays, ...act } = item;
    return act;
  });
}
