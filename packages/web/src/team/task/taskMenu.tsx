/** The menu of one task, for the page's "…", a subtask's "…" and its right click, so the three cannot differ. */
import { CalendarClock, ChevronsUpDown, Clock, Hourglass, Link2, ListTree, Pencil, Pin, PinOff, RotateCcw, Search, Trash2, Unlink } from "lucide-react";
import type { MenuItem } from "../../ui/kit/menuModel";
import { dayText, nextWeek, addDays } from "../../ui/kit/days";
import { assigneeSub, prioritySub, statusSub, type MenuActs, type MenuLists, type MenuMarks } from "../board/menuOfTask";
import { SLEEP_NAME, sleepUntil, sleepWords, type Sleep } from "../inbox";
import type { Priority, Task } from "../types";

/** A relation that is chosen in a search of its own. */
export type Link = "parent" | "subtask" | "waits" | "blocks" | "duplicate";

export interface TaskActs {
  status(status: string): void;
  priority(priority: Priority): void;
  assign(value: string): void;
  due(day: string | null): void;
  copyLink(): void;
  unparent(): void;
  remove(): void;
}

export interface PageActs extends TaskActs {
  link(kind: Link): void;
  find(): void;
  pin(): void;
  snooze(choice: Sleep): void;
  collapse(): void;
}

export interface RowActs extends TaskActs {
  stage(stage: number | null): void;
  rename(): void;
}

interface Shared {
  task: Task;
  /** Nothing is offered to change for a reader. */
  write: boolean;
  remove: boolean;
  today: string;
  lists: MenuLists;
  marks: MenuMarks;
}

export interface PageMenu extends Shared {
  where: "page";
  parentKey: string | null;
  pinned: boolean;
  /** What the threads' line would do; null where there are none. */
  threads: "collapse" | "expand" | null;
  again: (() => void) | null;
  now: number;
  acts: PageActs;
}

export interface RowMenu extends Shared {
  where: "row";
  stages: readonly (number | null)[];
  acts: RowActs;
}

export function dueSub(task: Pick<Task, "dueOn">, today: string, due: (day: string | null) => void): MenuItem {
  const quick = [["Today", today], ["Tomorrow", addDays(today, 1)], ["Next week", nextWeek(today)]] as const;
  return {
    kind: "sub",
    label: "Due date",
    icon: CalendarClock,
    ...(task.dueOn === null ? {} : { value: dayText(task.dueOn, today) }),
    items: [
      ...quick.map(([label, day]): MenuItem => ({ kind: "pick", label, checked: task.dueOn === day, onPick: () => due(day) })),
      ...(task.dueOn === null ? [] : [{ kind: "line" }, { kind: "act", label: "Clear", onPick: () => due(null) }] satisfies MenuItem[]),
    ],
  };
}

function fields({ task, lists, marks, today, acts }: Shared & { acts: TaskActs }): MenuItem[] {
  const shared: MenuActs = { status: acts.status, priority: acts.priority, assign: acts.assign } as MenuActs;
  return [statusSub([task], lists, marks, shared), prioritySub([task], lists, marks, shared), assigneeSub([task], lists, marks, shared), dueSub(task, today, acts.due)];
}

const LINE: MenuItem = { kind: "line" };

export function taskItems(input: PageMenu | RowMenu): MenuItem[] {
  const { task, write, remove, where } = input;
  const items: MenuItem[] = write ? fields(input) : [];
  const copy: MenuItem = { kind: "act", label: "Copy link", icon: Link2, onPick: input.acts.copyLink };
  if (where === "row") {
    const { acts, stages } = input;
    if (write) {
      items.push({
        kind: "sub",
        label: "Stage",
        icon: Hourglass,
        ...(task.stage === null ? {} : { value: `Stage ${task.stage}` }),
        items: stages.map((stage): MenuItem => ({ kind: "pick", label: stage === null ? "No stage" : `Stage ${stage}`, checked: task.stage === stage, onPick: () => acts.stage(stage) })),
      });
      items.push(LINE, { kind: "act", label: "Rename…", icon: Pencil, onPick: acts.rename });
    }
    items.push(copy);
    if (write) items.push({ kind: "act", label: "Remove from this task", icon: Unlink, onPick: acts.unparent });
    if (remove) items.push({ kind: "act", label: "Delete…", icon: Trash2, danger: true, onPick: acts.remove });
    return items;
  }
  const { acts, parentKey, pinned, threads, again, now } = input;
  if (write) {
    const link = (label: string, kind: Link): MenuItem => ({ kind: "act", label, onPick: () => acts.link(kind) });
    items.push({
      kind: "sub",
      label: "Relations",
      icon: ListTree,
      items: [
        link(task.parentId === null ? "Set the parent…" : "Change the parent…", "parent"),
        ...(task.parentId === null ? [] : [{ kind: "act", label: parentKey === null ? "Remove from the parent" : `Remove from ${parentKey}`, onPick: acts.unparent } satisfies MenuItem]),
        link("Add a subtask…", "subtask"),
        link("Waits for…", "waits"),
        link("Blocks…", "blocks"),
        link("Duplicate of…", "duplicate"),
      ],
    });
  }
  items.push(LINE, copy);
  items.push({ kind: "act", label: "Find in this task", icon: Search, onPick: acts.find });
  items.push({ kind: "act", label: pinned ? "Unpin" : "Pin to the side panel", icon: pinned ? PinOff : Pin, onPick: acts.pin });
  items.push({
    kind: "sub",
    label: "Snooze",
    icon: Clock,
    items: (Object.keys(SLEEP_NAME) as Sleep[]).map((one): MenuItem => ({ kind: "act", label: SLEEP_NAME[one], value: sleepWords(sleepUntil(one, now), now), onPick: () => acts.snooze(one) })),
  });
  if (threads !== null) items.push({ kind: "act", label: threads === "collapse" ? "Collapse threads" : "Expand threads", icon: ChevronsUpDown, onPick: acts.collapse });
  if (again !== null) items.push({ kind: "act", label: "Run this step again", icon: RotateCcw, onPick: again });
  if (remove) items.push(LINE, { kind: "act", label: "Delete task…", icon: Trash2, danger: true, onPick: acts.remove });
  return items;
}
