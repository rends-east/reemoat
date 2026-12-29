import { ApiError } from "../http";
import type { BatchInput, BatchResult, TaskPatch, TeamClient } from "./api";
import { finished, statusOf, type Status } from "./statuses";
import type { Agent, Task } from "./types";

interface World {
  tasks: Task[];
  agents: Agent[];
  patch(taskId: string, patch: TaskPatch): Promise<Task>;
  remove(taskId: string): Promise<void>;
  statuses(): readonly Status[];
  leader?(squadId: string): string | undefined;
  read?(values: Task["properties"], wanted: Record<string, unknown>): Promise<NonNullable<Task["properties"]>>;
}

/** Many at once, task by task; one refusal is made up so that a skipped task can be looked at. */
export function demoBatch({ tasks, agents, patch, remove, statuses, leader, read }: World): Pick<TeamClient, "batchTasks" | "batchDelete"> {
  const one = async (id: string, input: BatchInput): Promise<{ result: BatchResult; started: boolean }> => {
    const task = tasks.find((other) => other.id === id);
    const skipped = (reason: string): { result: BatchResult; started: boolean } => ({ result: { id, result: "skipped", reason }, started: false });
    if (task === undefined) return skipped("not_found");
    const { change, addLabelIds = [], removeLabelIds = [] } = input;
    if (change.agentId === "g_scout" && (change.projectId ?? task.projectId) === "p_cp") return skipped("agent_cannot_see_project");
    const labelIds = [...new Set([...task.labelIds, ...addLabelIds])].filter((label) => !removeLabelIds.includes(label));
    const { properties, ...plain } = change;
    const differs =
      Object.entries(properties ?? {}).some(([property, value]) => (task.properties?.[property] ?? null) !== value) ||
      Object.entries(plain).some(([key, value]) => task[key as keyof Task] !== value) ||
      labelIds.length !== task.labelIds.length || labelIds.some((label) => !task.labelIds.includes(label));
    if (!differs) return { result: { id, result: "same" }, started: false };
    const status = statusOf(statuses(), change.status ?? task.status);
    const idle = status.parking || finished(status.category);
    const runner = change.squadId != null ? leader?.(change.squadId) : change.agentId;
    const started = !idle && input.start !== false && runner != null && (runner !== task.agentId || (change.squadId != null && change.squadId !== task.squadId)) && agents.some((agent) => agent.id === runner);
    if (input.dryRun !== true) await patch(id, { ...change, labelIds, ...(input.start === false && { start: false }) });
    return { result: { id, result: "changed" }, started };
  };
  return {
    batchTasks: async (_w, input) => {
      if (input.ids.length > 500) throw new ApiError(400, "bad_request", "ids must be a list of 1 to 500 tasks");
      // What is wrong for all alike refuses the whole.
      if (input.change.properties !== undefined) await read?.({}, input.change.properties);
      const results: BatchResult[] = [];
      let started = 0;
      // Backwards, since each one moved goes on top.
      for (const id of [...input.ids].reverse()) {
        const done = await one(id, input);
        results.unshift(done.result);
        if (done.started) started += 1;
      }
      return { results, started };
    },
    batchDelete: async (_w, ids, dryRun) => {
      const deleted = ids.filter((id) => tasks.some((task) => task.id === id));
      if (!dryRun) for (const id of deleted) await remove(id);
      return { deleted };
    },
  };
}
