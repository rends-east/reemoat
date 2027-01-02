import { Button, Dialog, DialogFoot, DialogHead } from "@reemoat/ui";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "../../ui/Toast";
import type { TaskPatch } from "../api";
import { useStartAsk, type Make } from "../comments/StartAsk";
import { useApp } from "../context";
import { taskKey } from "../parts";
import { mayStop } from "../roles";
import { statusName } from "../statuses";
import type { TeamStore } from "../store";
import { isActive, type Run, type Task } from "../types";
import { changedFields, columnOrder, neighbours, siblingOrder, undoStep, type Change, type Field } from "./undo";

export interface Held {
  before: Task[];
  tasks: readonly Task[];
}

export const hold = (store: TeamStore, ids: readonly string[]): Held => {
  const tasks = store.get().tasks;
  return { before: tasks.filter((task) => ids.includes(task.id)), tasks };
};

const started = (before: Task, after: Task): Run | null => (after.run !== null && isActive(after.run) && after.run.id !== before.run?.id ? after.run : null);

const FIELD: Partial<Record<Field, string>> = { priority: "Priority", assignee: "Assignee", labelIds: "Labels", startOn: "Dates", dueOn: "Dates", parentId: "Parent", stage: "Stage", projectId: "Project" };

function several(store: TeamStore, changed: readonly Change[]): string {
  const state = store.get();
  const fields = new Set(changed.flatMap((one) => one.fields).filter((field) => field !== "place" && field !== "subPlace"));
  const tasks = `${changed.length} tasks`;
  if (fields.size === 0) return `${tasks} moved`;
  const [status] = new Set(changed.map((one) => one.after.status));
  if (fields.has("status") && status !== undefined && changed.every((one) => one.after.status === status)) return `${tasks} are now ${statusName(state.statuses, status)}`;
  const said = new Set([...fields].map((field) => (field === "status" ? "Status" : (FIELD[field] ?? state.properties.find((one) => `prop:${one.id}` === field)?.name ?? "A property"))));
  const [only] = said;
  return said.size === 1 && only !== undefined ? `${only} of ${tasks} changed` : `${tasks} changed`;
}

function words(store: TeamStore, changed: readonly Change[]): string {
  const [first] = changed;
  if (changed.length > 1 || first === undefined) return several(store, changed);
  const state = store.get();
  const key = taskKey(first.after);
  const named = new Set<Field>(first.fields.filter((field) => field !== "place" && field !== "subPlace"));
  if (named.has("status")) return `${key} is now ${statusName(state.statuses, first.after.status)}`;
  if (named.size === 0) return `${key} moved`;
  const [only] = named;
  if (named.size === 2 && named.has("startOn") && named.has("dueOn")) return `Dates of ${key} changed`;
  if (named.size > 1 || only === undefined) return `${key} changed`;
  if (only === "projectId") {
    const name = (id: string | null): string | undefined => state.projects.find((one) => one.id === id)?.name;
    return first.after.projectId === null ? `Removed from ${name(first.before.projectId) ?? "its project"}` : `Moved to ${name(first.after.projectId) ?? "another project"}`;
  }
  if (only === "priority") return `Priority of ${key} changed`;
  if (only === "assignee") return `Assignee of ${key} changed`;
  if (only === "labelIds") return `Labels of ${key} changed`;
  if (only === "startOn" || only === "dueOn") return `Dates of ${key} changed`;
  if (only === "parentId") return `Parent of ${key} changed`;
  if (only === "stage") return `Stage of ${key} changed`;
  return `${state.properties.find((one) => `prop:${one.id}` === only)?.name ?? "A property"} of ${key} changed`;
}

export function offer(store: TeamStore, held: Held, own?: { words?: string; tail?: string; started?: number }): boolean {
  const now = new Map(store.get().tasks.map((task) => [task.id, task]));
  const changed: Change[] = [];
  const runs: string[] = [];
  for (const before of held.before) {
    const after = now.get(before.id);
    if (after === undefined) continue;
    const run = started(before, after);
    if (run !== null) runs.push(run.id);
    const fields = changedFields(before, after);
    if (fields.length > 0) changed.push({ before, after, fields });
  }
  if (runs.length > 0) {
    toast("ok", "Started", { label: "Stop", onPress: () => runs.forEach((id) => void store.cancelRun(id)) }, "undo");
    return true;
  }
  if (changed.length === 0 || (own?.started ?? 0) > 0) return false;
  toast("ok", own?.words ?? `${words(store, changed)}${own?.tail ?? ""}`, { label: "Undo", onPress: () => void undo(store, changed, held.tasks) }, "undo");
  return true;
}

export async function undo(store: TeamStore, changed: readonly Change[], was: readonly Task[]): Promise<void> {
  let missed = 0;
  for (const change of changed) {
    const id = change.before.id;
    const step = undoStep(change, store.get().tasks.find((task) => task.id === id));
    if (step.move !== undefined) {
      const status = step.move.status ?? change.before.status;
      await store.moveTask(id, { ...step.move, ...neighbours(columnOrder(was, change.before.status), columnOrder(store.get().tasks, status), id) });
    }
    if (step.patch !== undefined) await store.patchTask(id, step.patch, true);
    const parent = change.before.parentId;
    if (step.fields.includes("subPlace") && parent !== null) await store.reorderSubtask(id, { ...neighbours(siblingOrder(was, parent), siblingOrder(store.get().tasks, parent), id), stage: change.before.stage });
    const after = store.get().tasks.find((task) => task.id === id);
    const left = after === undefined ? [] : changedFields(change.before, after).filter((field) => field !== "place" && field !== "subPlace" && step.fields.includes(field));
    if (step.lost || left.length > 0) missed += 1;
  }
  if (missed === 0) return toast("ok", "Undone", undefined, "undo", 2000);
  toast("error", `Could not undo ${missed} of ${changed.length} ${changed.length === 1 ? "task" : "tasks"}: changed since, or refused.`, undefined, "undo");
}

function recording(store: TeamStore, done: (id: string) => void): TeamStore {
  const own = Object.create(store) as TeamStore;
  const pressed = async <T,>(id: string, patch: Partial<TaskPatch>, write: () => Promise<T>): Promise<T> => {
    const held = hold(store, [id]);
    const answer = await write();
    if (renames(patch)) done(id);
    offer(store, held);
    return answer;
  };
  own.patchTask = (id, patch) => pressed(id, patch, () => store.patchTask(id, patch, true));
  own.moveTask = (id, move) => pressed(id, move, () => store.moveTask(id, move));
  own.reorderSubtask = (id, move) => pressed(id, {}, () => store.reorderSubtask(id, move));
  return own;
}

interface Stop {
  runs: Run[];
  name: string;
  go: (stop: boolean) => void;
}

export interface Changes {
  store: TeamStore;
  change: (task: Task, patch: TaskPatch, make?: Make) => void;
  asked: (tasks: readonly Task[], patch: Partial<TaskPatch>, go: (stop: () => void) => void) => void;
  node: ReactNode;
}

const renames = (patch: Partial<TaskPatch>): boolean => patch.agentId !== undefined || patch.squadId !== undefined || patch.personId !== undefined;

export function useChanges(): Changes {
  const { store } = useApp();
  const [stopping, setStopping] = useState<Stop | null>(null);
  const after = useRef(new Map<string, () => void>());
  const recorded = useMemo(
    () =>
      recording(store, (id) => {
        const stop = after.current.get(id);
        after.current.delete(id);
        stop?.();
      }),
    [store],
  );
  const starts = useStartAsk(recorded);

  const asked: Changes["asked"] = (tasks, patch, go) => {
    const held = store.get();
    const live = !renames(patch)
      ? []
      : tasks.flatMap((task) => {
          const run = task.run;
          if (run === null || !isActive(run) || (patch.agentId !== undefined && patch.agentId === run.agentId) || (patch.squadId !== undefined && patch.squadId === task.squadId)) return [];
          const may = mayStop(held.workspace?.role, held.me?.id, run, held.agents.find((one) => one.id === run.agentId));
          return may ? [{ task, run }] : [];
        });
    if (live.length === 0) return go(() => {});
    setStopping({
      runs: live.map((one) => one.run),
      name: held.agents.find((one) => one.id === live[0]!.run.agentId)?.name ?? "the agent",
      go: (stop) => {
        setStopping(null);
        go(() => {
          if (stop) for (const one of live) void store.cancelRun(one.run.id);
        });
      },
    });
  };

  const change: Changes["change"] = (task, patch, make) => {
    asked([task], patch, (stop) => {
      after.current.set(task.id, stop);
      starts.change(task, patch, make);
    });
  };

  const node = (
    <>
      {starts.dialog}
      {stopping !== null && (
        <Dialog title={stopping.runs.length === 1 ? `Stop ${stopping.name}’s run?` : `Stop ${stopping.runs.length} runs?`} width="sm" onClose={() => setStopping(null)}>
          <DialogHead />
          <DialogFoot>
            <Button kind="choice" size="md" autoFocus onClick={() => stopping.go(true)}>Stop it</Button>
            <Button kind="secondary" solid filled wide onClick={() => stopping.go(false)}>Let it finish</Button>
          </DialogFoot>
        </Dialog>
      )}
    </>
  );
  return { store: recorded, change, asked, node };
}
