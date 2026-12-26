import type { TeamProcess, TeamProcessPlan, TeamStepHandoff } from "@reemoat/protocol";
import { call } from "../api";
import type { Project } from "../types";
import type { Mapping, StepInput } from "./model";

export interface ProcessInput {
  name: string;
  description: string;
  steps: StepInput[];
}

export type ProcessChange = Partial<ProcessInput> & { statusMapping?: Mapping; baseRevision?: number };

export interface ProcessApi {
  list(w: string): Promise<TeamProcess[]>;
  create(w: string, input: ProcessInput): Promise<TeamProcess>;
  change(w: string, id: string, patch: ProcessChange): Promise<TeamProcess>;
  plan(w: string, id: string, patch: ProcessChange): Promise<TeamProcessPlan>;
  remove(w: string, id: string): Promise<void>;
  /** Writes one step on a copy of `id` made for that project, which moves to the copy. */
  copyFor(w: string, id: string, status: string, step: Omit<StepInput, "status" | "newStatus">, projectId: string): Promise<TeamProcess>;
  /** `id` may be `new`; nothing is written. */
  brief(w: string, id: string, input: { status: string; steps: StepInput[]; projectId?: string }): Promise<string>;
  planChoose(w: string, projectId: string, processId: string | null): Promise<TeamProcessPlan>;
  choose(w: string, projectId: string, processId: string | null, statusMapping?: Mapping): Promise<Omit<Project, "mine">>;
  handoff(w: string, taskId: string, wanted: { status?: string; projectId?: string }): Promise<TeamStepHandoff>;
}

const enc = encodeURIComponent;
const ws = (w: string): string => `/workspaces/${enc(w)}`;

export const realProcesses: ProcessApi = {
  list: async (w) => (await call<{ processes: TeamProcess[] }>("GET", `${ws(w)}/processes`)).processes,
  create: (w, input) => call("POST", `${ws(w)}/processes`, input),
  change: (w, id, patch) => call("PATCH", `${ws(w)}/processes/${enc(id)}`, patch),
  plan: async (w, id, patch) => (await call<{ plan: TeamProcessPlan }>("PATCH", `${ws(w)}/processes/${enc(id)}`, { ...patch, dryRun: true })).plan,
  remove: (w, id) => call("DELETE", `${ws(w)}/processes/${enc(id)}`),
  copyFor: (w, id, status, step, projectId) => call("PUT", `${ws(w)}/processes/${enc(id)}/steps/${enc(status)}`, { ...step, copyForProjectId: projectId }),
  brief: async (w, id, input) => (await call<{ brief: string }>("POST", `${ws(w)}/processes/${enc(id)}/brief`, input)).brief,
  planChoose: async (w, projectId, processId) => (await call<{ plan: TeamProcessPlan }>("PUT", `${ws(w)}/projects/${enc(projectId)}/process`, { processId, dryRun: true })).plan,
  choose: (w, projectId, processId, statusMapping) => call("PUT", `${ws(w)}/projects/${enc(projectId)}/process`, { processId, ...(statusMapping !== undefined && { statusMapping }) }),
  handoff: (w, taskId, wanted) => call("GET", `${ws(w)}/tasks/${enc(taskId)}/handoff?${new URLSearchParams(wanted as Record<string, string>).toString()}`),
};
