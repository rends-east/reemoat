import type { ViewDefinition, ViewSection } from "@reemoat/protocol";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { placeAt } from "../ties";
import { propertyOf } from "../properties/model";
import type { Task, TaskStatus, TeamProperty } from "../types";
import { useLooks } from "./context";
import { groupPatch } from "./groups";
import { brothers, columnIndex, type TieRow } from "../board/tie";
import type { Changes } from "../board/changes";

const SORT_WORDS: Record<string, string> = { status: "status", priority: "priority", startOn: "start date", dueOn: "due date", createdAt: "creation", updatedAt: "last update", title: "title" };

export const isManual = (definition: ViewDefinition): boolean => definition.group === "status" && definition.sort.key === "manual" && definition.sort.dir === "asc";
export const sortedBy = (definition: ViewDefinition, properties: readonly TeamProperty[] = []): string => propertyOf(properties, definition.sort.key)?.name ?? SORT_WORDS[definition.sort.key] ?? "last update";

export function useMove(groups: ViewSection<Task>[], definition: ViewDefinition, changes: Changes): (id: string, key: string, index: number | null, from?: string) => void {
  const { store } = useApp();
  const looks = useLooks();
  return (id, key, index, from) => {
    const task = store.get().tasks.find((one) => one.id === id);
    if (task === undefined) return;
    const column = groups.find((one) => one.key === key)?.tasks ?? [];
    const same = definition.group === "assignee" && from !== undefined ? from === key : column.some((one) => one.id === id);
    const manual = isManual(definition);
    const refused = (): void => void toast("error", `These are ordered by ${sortedBy(definition, looks.properties)}. Choose manual order to arrange them.`);
    if (definition.group !== "status") {
      if (same) return refused();
      return changes.change(task, groupPatch(definition.group, key, looks));
    }
    if (!manual) {
      if (same) return refused();
      index = null;
    }
    const others = column.filter((one) => one.id !== id);
    const at = index ?? 0;
    if (same && column.findIndex((one) => one.id === id) === Math.min(at, others.length)) return;
    const status = key as TaskStatus;
    const make = (start: boolean): void => void changes.store.moveTask(id, { ...placeAt(column, id, at), ...(!same && { status }), ...(!start && { start }) });
    changes.change(task, same ? {} : { status }, make);
  };
}

export function useTieDrop(own: (key: string) => readonly Task[], rows: (key: string) => readonly TieRow[], move: (id: string, key: string, index: number | null, from?: string) => void, manual: boolean, changes: Changes) {
  return (id: string, to: string, index: number, from: string, among: boolean): void => {
    if (among && to === from) {
      const all = brothers(rows(to), id);
      if (all === null || index < 0 || all.findIndex((one) => one.id === id) === index) return;
      const others = all.filter((one) => one.id !== id);
      const [above, below, own] = [others[index - 1], others[index], all.find((one) => one.id === id)!.stage];
      const stage = above?.stage === own || below?.stage === own ? own : ((above ?? below)?.stage ?? null);
      void changes.store.reorderSubtask(id, { above: above?.stage === stage ? above.id : null, below: below?.stage === stage ? below.id : null, stage });
      return;
    }
    if (to === from && manual && rows(to).findIndex((row) => row.task.id === id) === index) return;
    move(id, to, columnIndex(own(to), rows(to), id, index), from);
  };
}
