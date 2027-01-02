import { ApiError } from "../http";
import type { Found, TeamClient, WrittenTask } from "./api";
import { demoLabels } from "./demoData";
import { reordered, closed, positionFor, sortedLabels } from "./ties";
import { statusOf, type Status } from "./statuses";
import type { Label, Task, TaskStatus } from "./types";

type BoardCalls = Pick<TeamClient, "moveTask" | "reorderSubtask" | "deleteTask" | "labels" | "createLabel" | "patchLabel" | "deleteLabel" | "labelTasks" | "search">;

interface World {
  tasks: Task[];
  find(taskId: string): Task;
  touch(task: Task): WrittenTask;
  changed(task: Task): void;
  statuses(): readonly Status[];
  living(values: Task["properties"]): Task["properties"];
  publish(event: { kind: "task.deleted" | "label.deleted"; data: { id: string } } | { kind: "label.created" | "label.changed"; data: Label }): void;
}

export function demoBoard({ tasks, find, touch, changed, publish, statuses, living }: World): {
  calls: BoardCalls;
  shown(task: Task): Task;
  all(): Task[];
  settle(taskId: string): void;
  top(status: TaskStatus): number;
} {
  const labels: Label[] = demoLabels();
  let serial = 0;
  const indexed = (): ((task: Task) => Task) => {
    const byId = new Map(tasks.map((one) => [one.id, one]));
    const kids = new Map<string | null, Task[]>();
    for (const one of tasks) {
      const held = kids.get(one.parentId);
      if (held === undefined) kids.set(one.parentId, [one]);
      else held.push(one);
    }
    const done = (one: Task | undefined): boolean => one === undefined || closed({ status: one.status, category: statusOf(statuses(), one.status).category });
    return (task) => {
      const children = kids.get(task.id) ?? [];
      const waiting =
        task.blockedBy.some((id) => !done(byId.get(id))) ||
        (task.stage !== null && (kids.get(task.parentId) ?? []).some((one) => one.stage !== null && one.stage < task.stage! && !done(one)));
      return { ...task, properties: living(task.properties), category: statusOf(statuses(), task.status).category, waiting, children: { total: children.length, closed: children.filter(done).length } };
    };
  };
  const shown = (task: Task): Task => indexed()(task);
  const said = new Map<string, string>();
  const derived = (task: Task): string => JSON.stringify([task.waiting, task.children]);
  for (const task of tasks.map(indexed())) said.set(task.id, derived(task));
  const settle = (written: string): void => {
    for (const task of tasks.map(indexed())) {
      const now = derived(task);
      if (said.get(task.id) !== now && task.id !== written) changed(task);
      said.set(task.id, now);
    }
  };
  const top = (status: TaskStatus): number => Math.min(0, ...tasks.filter((one) => one.status === status).map((one) => one.position)) - 1;
  const label = (id: string): Label => {
    const found = labels.find((one) => one.id === id);
    if (found === undefined) throw new ApiError(404, "not_found", "No such label");
    return found;
  };
  const free = (name: string, but?: string): void => {
    if (labels.some((one) => one.id !== but && one.name.toLowerCase() === name.toLowerCase())) throw new ApiError(409, "label_exists", "There is a label of that name.");
  };

  return {
    shown,
    all: () => tasks.map(indexed()),
    settle,
    top,
    calls: {
      moveTask: async (_w, taskId, move) => {
        const task = find(taskId);
        const status = move.status ?? task.status;
        const column = tasks.filter((one) => one.status === status);
        const known = (id: string | null): boolean => id === null || column.some((one) => one.id === id);
        if (!known(move.above) || !known(move.below)) throw new ApiError(409, "order_changed", "the column is not in the order it was read in");
        task.position = positionFor(column, taskId, move.above, move.below);
        task.status = status;
        return touch(task);
      },
      reorderSubtask: async (_w, taskId, move) => {
        const task = find(taskId);
        const siblings = tasks.filter((one) => one.parentId === task.parentId);
        const stage = move.stage === undefined ? task.stage : move.stage;
        const known = (id: string | null): boolean => id === null || siblings.some((one) => one.id === id && one.id !== taskId && one.stage === stage);
        if (task.parentId === null || !known(move.above) || !known(move.below)) throw new ApiError(409, "order_changed", "the order changed meanwhile");
        const ids = reordered(siblings, taskId, move.above, move.below);
        task.stage = stage;
        for (const one of siblings) one.subPosition = ids.indexOf(one.id) + 1;
        for (const one of siblings) if (one.id !== taskId) touch(one);
        return touch(task);
      },
      deleteTask: async (_w, taskId) => {
        tasks.splice(tasks.indexOf(find(taskId)), 1);
        for (const task of tasks) {
          if (task.parentId === taskId) Object.assign(task, { parentId: null, stage: null });
          task.blockedBy = task.blockedBy.filter((one) => one !== taskId);
          if (task.duplicateOf === taskId) task.duplicateOf = null;
        }
        publish({ kind: "task.deleted", data: { id: taskId } });
        settle(taskId);
      },
      labels: async () => sortedLabels(labels),
      createLabel: async (_w, name, color) => {
        free(name);
        const made = { id: `l_new${(serial += 1)}`, name, color };
        labels.push(made);
        publish({ kind: "label.created", data: made });
        return made;
      },
      patchLabel: async (_w, id, patch) => {
        if (patch.name !== undefined) free(patch.name, id);
        const found = Object.assign(label(id), patch);
        publish({ kind: "label.changed", data: { ...found } });
        return { ...found };
      },
      labelTasks: async (_w, id) => (label(id), tasks.filter((task) => task.labelIds.includes(id)).length),
      deleteLabel: async (_w, id) => {
        labels.splice(labels.indexOf(label(id)), 1);
        for (const task of tasks) task.labelIds = task.labelIds.filter((one) => one !== id);
        publish({ kind: "label.deleted", data: { id } });
      },
      search: async (_w, { q }) => {
        const needle = q.toLowerCase();
        return {
          more: false,
          tasks: tasks.flatMap((task): Found[] => {
            if (task.title.toLowerCase().includes(needle) || task.key.toLowerCase() === needle) return [{ task: shown(task), where: "title", excerpt: null }];
            const at = task.description.toLowerCase().indexOf(needle);
            return at < 0 ? [] : [{ task: shown(task), where: "description", excerpt: task.description.slice(Math.max(0, at - 80), at + 120) }];
          }),
        };
      },
    },
  };
}
