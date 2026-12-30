/** Words and rules of processes. No React, so the checks can run it. */
import type { TeamHandlerType, TeamProcess, TeamStep } from "@reemoat/protocol";
import { ApiError, errorText } from "../../http";
import { finished, liveStatuses, statusOf, type Category, type Status, type StatusIcon } from "../statuses";
import type { LabelColor, Run } from "../types";

export const DEFAULT = "default";
const FIRST = ["backlog", "todo"];
const LAST = ["blocked", "done", "cancelled"];
/** Every process has these, so they are not removed. */
const KEPT = ["todo", "done", "cancelled"];

export type Mapping = Record<string, string>;

export interface NewStatus {
  name: string;
  category: Category;
  color: LabelColor;
  icon?: StatusIcon | null;
  description?: string;
  parking?: boolean;
}

export interface StepInput {
  status?: string;
  newStatus?: NewStatus;
  handler: { type: TeamHandlerType; id?: string };
  instructions: string;
  next?: string;
  back?: string;
  byInstructions?: boolean;
}

/** A step being edited. A status still to be made has no key, and is pointed at by its name. */
export interface DraftStep {
  status: string;
  newStatus: NewStatus | null;
  handler: { type: TeamHandlerType; id?: string };
  instructions: string;
  next: string;
  back: string;
  byInstructions: boolean;
}

export const refOf = (step: Pick<DraftStep, "status" | "newStatus">): string => step.newStatus?.name ?? step.status;

export const blankStep = (status: string, newStatus: NewStatus | null = null): DraftStep => ({
  status, newStatus, handler: { type: "none" }, instructions: "", next: "", back: "", byInstructions: false,
});

export const draftOf = (steps: readonly TeamStep[]): DraftStep[] =>
  steps.map((one) => ({
    status: one.status, newStatus: null, handler: one.handler, instructions: one.instructions,
    next: one.next ?? "", back: one.back ?? "", byInstructions: one.byInstructions === true,
  }));

export const startingSteps = (): DraftStep[] => ["todo", "in_progress", "in_review", "done", "cancelled"].map((key) => blankStep(key));

const rank = (ref: string): number => (FIRST.includes(ref) ? FIRST.indexOf(ref) - FIRST.length : LAST.indexOf(ref) + 1);
export const fixedPlace = (step: DraftStep): boolean => step.newStatus === null && rank(step.status) !== 0;
export const removable = (step: DraftStep): boolean => step.newStatus !== null || !KEPT.includes(step.status);

/** The server's order: `backlog` and `todo` first, `blocked`, `done` and `cancelled` last, the rest as given. */
export const ordered = (steps: readonly DraftStep[]): DraftStep[] => [...steps].sort((a, b) => rank(refOf(a)) - rank(refOf(b)));

export const addStep = (steps: readonly DraftStep[], step: DraftStep): DraftStep[] => ordered([...steps, step]);

/** Pointers to the one that goes are dropped with it. */
export function removeStep(steps: readonly DraftStep[], ref: string): DraftStep[] {
  return steps.filter((one) => refOf(one) !== ref).map((one) => ({ ...one, next: one.next === ref ? "" : one.next, back: one.back === ref ? "" : one.back }));
}

/** To the place of the step now at `to`; a fixed one neither moves nor is passed. */
export function moveStep(steps: readonly DraftStep[], from: number, to: number): DraftStep[] {
  const moved = steps[from];
  const there = steps[to];
  if (moved === undefined || there === undefined || from === to || fixedPlace(moved) || fixedPlace(there)) return [...steps];
  const out = steps.filter((_one, at) => at !== from);
  out.splice(to, 0, moved);
  return out;
}

export const statusOfStep = (all: readonly Status[], step: Pick<DraftStep, "status" | "newStatus">): Status =>
  step.newStatus === null ? statusOf(all, step.status) : { key: step.newStatus.name, description: "", parking: false, archived: false, ...step.newStatus };

export const handled = (status: Pick<Status, "category" | "parking">): boolean => !finished(status.category) && !status.parking;

export function stepsInput(steps: readonly DraftStep[]): StepInput[] {
  return steps.map((one) => {
    const named = one.handler.type !== "none";
    return {
      ...(one.newStatus === null ? { status: one.status } : { newStatus: one.newStatus }),
      handler: one.handler,
      instructions: named ? one.instructions : "",
      ...(!one.byInstructions && one.next !== "" && { next: one.next }),
      ...(!one.byInstructions && one.back !== "" && { back: one.back }),
      ...(one.byInstructions && (one.handler.type === "agent" || one.handler.type === "squad") && { byInstructions: true }),
    };
  });
}

/** The projects whose own process a project that has none may take a copy of. */
export function copySources<P extends { id: string; processId?: string | null }>(processes: readonly TeamProcess[], projects: readonly P[], projectId: string): { project: P; process: TeamProcess }[] {
  if (processFor(processes, projects, projectId)?.id !== DEFAULT) return [];
  return projects.flatMap((project) => {
    const process = processFor(processes, projects, project.id);
    return project.id !== projectId && process !== undefined && process.id !== DEFAULT && process.may.change ? [{ project, process }] : [];
  });
}

/** A step written back as it stands, which is how the server is asked for a copy. */
export function unchangedStep(process: TeamProcess): { status: string; step: Omit<StepInput, "status" | "newStatus"> } {
  const { status, newStatus: _newStatus, ...step } = stepsInput(draftOf(process.steps.filter((one) => one.status === "cancelled")))[0]!;
  return { status: status!, step };
}

/** Where a task goes on from a step when nothing says: the following status that is not closed, but `blocked`. */
export function defaultNext(all: readonly Status[], keys: readonly string[], status: string): string | null {
  const at = keys.indexOf(status);
  return at < 0 ? null : (keys.slice(at + 1).find((key) => key !== "blocked" && statusOf(all, key).category !== "closed") ?? null);
}

export const processOf = (processes: readonly TeamProcess[] | null, processId: string | null | undefined): TeamProcess | undefined =>
  processes?.find((one) => one.id === (processId ?? DEFAULT)) ?? processes?.find((one) => one.id === DEFAULT);

type Projects = readonly { id: string; processId?: string | null }[];

export const processFor = (processes: readonly TeamProcess[] | null, projects: Projects, projectId: string | null | undefined): TeamProcess | undefined =>
  processOf(processes, projects.find((one) => one.id === projectId)?.processId);

/** Whether moves in this project hand work on: only there may a run no longer move a task that left its step. */
export function passesOn(processes: readonly TeamProcess[] | null, projects: Projects, projectId: string | null | undefined): boolean {
  if (projectId == null) return false;
  const process = processFor(processes, projects, projectId);
  return process !== undefined && (process.id !== DEFAULT || process.steps.some((step) => step.handler.type !== "none"));
}

/** What a task there may be moved to, in the process's order; every live status until the processes are read. */
export function allowedStatuses(all: readonly Status[], processes: readonly TeamProcess[] | null, projects: Projects, projectId: string | null | undefined): Status[] {
  const process = processFor(processes, projects, projectId);
  const live = liveStatuses(all);
  if (process === undefined) return live;
  return process.steps.flatMap((step) => live.filter((one) => one.key === step.status));
}

/** What every one of those projects' tasks may be moved to. */
export function allowedForAll(all: readonly Status[], processes: readonly TeamProcess[] | null, projects: Projects, projectIds: readonly (string | null)[]): Status[] {
  const lists = [...new Set(projectIds)].map((id) => allowedStatuses(all, processes, projects, id));
  return (lists[0] ?? liveStatuses(all)).filter((one) => lists.every((list) => list.some((other) => other.key === one.key)));
}

export interface Who {
  agent(id: string): string;
  squad(id: string): string;
  member(id: string): string;
}

export function handlerWords(handler: { type: TeamHandlerType; id?: string }, who: Who): string {
  const id = handler.id;
  switch (handler.type) {
    case "none": return "Nobody";
    case "project_lead": return "The project's lead";
    case "agent": return id === undefined ? "An agent" : who.agent(id);
    case "squad": return id === undefined ? "A squad" : `The squad ${who.squad(id)}`;
    case "member": return id === undefined ? "A member" : who.member(id);
  }
}

export const PROBLEM_WORDS = {
  handler_gone: "Who it hands to has left or was archived, so the task stays with whoever had it. Choose somebody else.",
  author_cannot_start: "Whoever wrote this step may no longer start that agent, so nobody is assigned. Save the step again.",
  not_open_to_all: "Only some members can start its agent",
} as const;

export const problemWords = (problem: keyof typeof PROBLEM_WORDS, agent: string | null): string => (problem === "not_open_to_all" && agent !== null ? `Only some members can start ${agent}` : PROBLEM_WORDS[problem]);

export const SKIPPED_WORDS: Record<string, string> = {
  agent_archived: "the step's agent is archived",
  machine_removed: "the machine of the step's agent was removed",
  member_gone: "the step's member has left",
  squad_archived: "the step's squad is archived",
  author_cannot_start: "whoever wrote the step may no longer start that agent",
  mover_cannot_start: "whoever moved the task may not start the step’s agent",
  project_access_blocked: "who it hands to does not see this project",
};

export const skippedWords = (reason: unknown): string => SKIPPED_WORDS[String(reason)] ?? String(reason).replaceAll("_", " ");

export const movedOnWords = (status: string): string => `The task has left ${status}, the step this run was started for, so this run can no longer change its status.`;

const REFUSALS: Record<string, string> = {
  handoff_not_allowed: "A step hands to somebody you may not start. Choose somebody you may start, or ask an owner or an admin to save it.",
  status_create_forbidden: "Only an owner or an admin adds a status.",
  process_name_taken: "There is already a process of that name.",
  too_many_processes: "A workspace holds at most 100 processes. Delete one first.",
  process_is_default: "The default process stays and is not copied or deleted.",
  process_mismatch: "That project no longer uses this process.",
  revision_conflict: "Somebody else saved this process after you opened it. Nothing was saved.",
  mapping_required: "Say where the tasks in the statuses that go are moved.",
  status_not_in_process: "The process of this task's project has no such status.",
  step_moved: "The task has moved on since this run was started, so the run may not change its status.",
  invocation_not_allowed: "That step hands to an agent you may not start, so the task was not changed.",
  project_access_blocked: "That step hands to somebody who does not see this project, so the task was not changed.",
  machine_outdated: "The agent's machine needs a newer version for this process.",
  too_many_statuses: "A workspace holds at most 40 statuses of its own. Archive one first.",
  status_taken: "There is already a status of that name.",
};

/** Null where the code is not one of these; `name` turns a status key into its name. */
export function processRefusal(cause: unknown, name: (key: string) => string = (key) => key): string | null {
  if (!ApiError.isApiError(cause)) return null;
  const detail = (cause.detail ?? {}) as { count?: unknown; processName?: unknown; allowed?: unknown };
  if (cause.code === "process_in_use") {
    const count = typeof detail.count === "number" ? detail.count : 0;
    return `${count === 1 ? "1 project uses" : `${count} projects use`} this process. Give ${count === 1 ? "it" : "them"} another one first.`;
  }
  if (cause.code === "status_not_in_process" && typeof detail.processName === "string" && Array.isArray(detail.allowed)) {
    return `The process ${detail.processName} has no such status. It has ${detail.allowed.map((key) => name(String(key))).join(", ")}.`;
  }
  if (cause.code === "invalid_process") return `${cause.message.charAt(0).toUpperCase()}${cause.message.slice(1).replace(/\b[a-z0-9]+_[a-z0-9_]+\b/g, (key) => name(key))}.`;
  return REFUSALS[cause.code] ?? null;
}

export const refusalText = (cause: unknown, name?: (key: string) => string): string => processRefusal(cause, name) ?? errorText(cause);

export type StepState = "none" | "held" | "skipped" | "waiting" | "queued" | "running" | "ended" | "failed" | "cancelled";

/** From the task and its newest run of the step it is in. */
export function stepState(
  step: Pick<TeamStep, "handler"> | undefined,
  task: { status: string; waiting?: boolean; agentId: string | null; personId?: string | null },
  runs: readonly Pick<Run, "status" | "step" | "queuedAt">[],
  skipped: boolean,
): StepState {
  if (step === undefined || step.handler.type === "none") return "none";
  const run = runs.filter((one) => one.step === task.status).sort((a, b) => b.queuedAt - a.queuedAt)[0];
  if (skipped) return "skipped";
  if (run === undefined) return task.waiting === true && task.agentId !== null ? "waiting" : "held";
  if (run.status === "queued") return "queued";
  if (run.status === "claimed" || run.status === "waiting_folder" || run.status === "running") return "running";
  return run.status === "succeeded" ? "ended" : run.status;
}

export const STATE_WORDS: Record<Exclude<StepState, "none">, string> = {
  held: "No run. It stays here until somebody moves it.",
  skipped: "The handoff was skipped.",
  waiting: "Waits for other tasks before it starts.",
  queued: "The run is queued.",
  running: "A run is working on it.",
  ended: "The run finished and the task is still here. Nothing happens by itself.",
  failed: "The run failed. The task stays here.",
  cancelled: "The run was stopped. The task stays here.",
};

/** Whether the newest word of the history about that step says it was skipped. */
export function skippedReason(entries: readonly { type: string; kind?: string; data?: unknown; at?: number }[], status: string): string | null {
  const said = entries.filter((one) => one.kind === "step_skipped" || one.kind === "step_handoff" || one.kind === "status").at(-1);
  const data = (said?.data ?? {}) as { status?: unknown; reason?: unknown };
  return said?.kind === "step_skipped" && data.status === status ? String(data.reason) : null;
}
