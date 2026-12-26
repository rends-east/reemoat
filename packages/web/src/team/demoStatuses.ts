import { ApiError } from "../http";
import type { TeamClient } from "./api";
import { CATEGORIES, isSystem, SYSTEM, type Status } from "./statuses";
import type { Task } from "./types";

type StatusCalls = Pick<TeamClient, "statuses" | "createStatus" | "patchStatus" | "deleteStatus">;

const OWN: readonly Status[] = [
  { key: "someday", name: "Someday", description: "Ideas nobody is working towards yet.", category: "unstarted", color: "purple", parking: true, archived: false },
  { key: "in_testing", name: "In testing", description: "Built, and being tried on real devices.", category: "started", color: "teal", parking: false, archived: false },
];

export function demoStatuses(tasks: Task[], changed: () => void): { list(): Status[]; calls: StatusCalls } {
  // Kept in column order: by category, the built-in ones of one first.
  const all: Status[] = CATEGORIES.flatMap((category) => [...SYSTEM, ...OWN].filter((one) => one.category === category).map((one) => ({ ...one })));
  let serial = 0;
  const own = (key: string): Status => {
    if (isSystem(key)) throw new ApiError(403, "forbidden", "the built-in statuses are not changed");
    const found = all.find((one) => one.key === key);
    if (found === undefined) throw new ApiError(404, "not_found", "No such status");
    return found;
  };
  const free = (name: string, but?: string): void => {
    if (all.some((one) => !one.archived && one.key !== but && one.name.toLowerCase() === name.toLowerCase())) throw new ApiError(409, "status_taken", "there is a status of that name");
  };
  /** Puts it at `index` among the live ones of its category. */
  const place = (status: Status, index: number): void => {
    const at = all.indexOf(status);
    if (at >= 0) all.splice(at, 1);
    const same = all.filter((one) => !one.archived && one.category === status.category);
    const before = same[index];
    const after = [...all].reverse().find((one) => CATEGORIES.indexOf(one.category) <= CATEGORIES.indexOf(status.category));
    all.splice(before !== undefined ? all.indexOf(before) : after === undefined ? 0 : all.indexOf(after) + 1, 0, status);
  };
  return {
    list: () => all,
    calls: {
      statuses: async () => all.map((one) => ({ ...one })),
      createStatus: async (_w, input) => {
        free(input.name);
        const made: Status = {
          key: `own_${(serial += 1)}`, name: input.name, description: input.description ?? "", category: input.category,
          color: input.color ?? "gray", parking: input.parking === true, archived: false,
        };
        place(made, all.length);
        changed();
        return { ...made };
      },
      patchStatus: async (_w, key, patch) => {
        const found = own(key);
        if (found.archived) throw new ApiError(409, "status_archived", "that status is archived");
        if (patch.name !== undefined) free(patch.name, key);
        const { position, ...fields } = patch;
        Object.assign(found, fields);
        if (position !== undefined) place(found, position);
        changed();
        return { ...found };
      },
      deleteStatus: async (_w, key) => {
        const found = own(key);
        if (found.archived) return;
        const count = tasks.filter((task) => task.status === key).length;
        if (count > 0) throw new ApiError(409, "status_in_use", "tasks are in that status", { count });
        found.archived = true;
        changed();
      },
    },
  };
}
