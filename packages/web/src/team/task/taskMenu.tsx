import { Bin } from "@reemoat/ui";
import { ChevronsUpDown, Clock, Hourglass, Link2, ListTree, Pencil, Pin, PinOff, RotateCcw, Search, Unlink } from "lucide-react";
import type { MenuItem } from "../../ui/kit/menuModel";
import type { SpanSide } from "../../ui/kit/days";
import { assigneeSub, datesSub, PERSON, prioritySub, statusSub, type MenuLists, type MenuMarks } from "../board/menuOfTask";
import type { Priority, Task } from "../types";

export type Link = "parent" | "subtask" | "waits" | "blocks" | "duplicate";

export interface TaskActs {
  status(status: string): void;
  priority(priority: Priority): void;
  assign(value: string): void;
  date(side: SpanSide, day: string | null): void;
  copyLink(): void;
  unparent(): void;
  remove(): void;
}

export interface PageActs extends TaskActs {
  link(kind: Link): void;
  find(): void;
  pin(): void;
  snooze(): void;
  collapse(): void;
}

export interface RowActs extends TaskActs {
  stage(stage: number | null): void;
  rename(): void;
}

interface Shared {
  task: Task;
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
  threads: "collapse" | "expand" | null;
  again: (() => void) | null;
  acts: PageActs;
}

export interface RowMenu extends Shared {
  where: "row";
  stages: readonly (number | null)[];
  acts: RowActs;
}

function fields({ task, lists, marks, today, acts }: Shared & { acts: TaskActs }): MenuItem[] {
  const shared = { status: acts.status, priority: acts.priority, assign: acts.assign, person: (id: string) => acts.assign(`${PERSON}${id}`) };
  return [statusSub([task], lists, marks, shared), prioritySub([task], lists, marks, shared), assigneeSub([task], lists, marks, shared), datesSub([task], today, marks, acts)];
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
        items: stages.map((stage): MenuItem => ({ kind: "pick", label: stage === null ? "No stage" : `Stage ${stage}`, checked: task.stage === stage, keep: "one", onPick: () => acts.stage(stage) })),
      });
      items.push(LINE, { kind: "act", label: "Rename…", icon: Pencil, onPick: acts.rename });
    }
    items.push(copy);
    if (write) items.push({ kind: "act", label: "Remove from this task", icon: Unlink, onPick: acts.unparent });
    if (remove) items.push({ kind: "act", label: "Delete…", icon: Bin, danger: true, onPick: acts.remove });
    return items;
  }
  const { acts, parentKey, pinned, threads, again } = input;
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
  items.push({ kind: "act", label: "Snooze", icon: Clock, onPick: acts.snooze });
  if (threads !== null) items.push({ kind: "act", label: threads === "collapse" ? "Collapse threads" : "Expand threads", icon: ChevronsUpDown, onPick: acts.collapse });
  if (again !== null) items.push({ kind: "act", label: "Run this step again", icon: RotateCcw, onPick: again });
  if (remove) items.push(LINE, { kind: "act", label: "Delete task…", icon: Bin, danger: true, onPick: acts.remove });
  return items;
}
