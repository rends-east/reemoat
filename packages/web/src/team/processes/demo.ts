import { TROUBLE } from "../demoTrouble";
import type { TeamProcess, TeamProcessPlan, TeamStep, TeamStepHandoff } from "@reemoat/protocol";
import { ApiError } from "../../http";
import { statusOf, type Status } from "../statuses";
import type { FeedEvent, Project, Run, Task } from "../types";
import type { ProcessApi } from "./api";
import { DEFAULT, defaultNext, draftOf, processFor, stepsInput, type Mapping, type StepInput } from "./model";

interface World {
  me: string;
  statuses(): readonly Status[];
  make(input: { name: string; category: Status["category"]; color: Status["color"] }): Promise<Status>;
  projects: Project[];
  tasks: Task[];
  runs: Run[];
  agentName(id: string): string;
  leader(squadId: string): string;
  publish(event: DistributiveOmit<FeedEvent, "seq">): void;
  changed(task: Task): void;
}

type DistributiveOmit<T, K extends string> = T extends unknown ? Omit<T, K> : never;

type Handed = Pick<Task, "agentId" | "personId" | "personIds" | "squadId">;

const step = (status: string, handler: TeamStep["handler"] = { type: "none" }, instructions = "", extra: Partial<TeamStep> = {}): TeamStep => ({ status, handler, instructions, problem: null, ...extra });

export function demoProcesses(world: World): { all(): TeamProcess[]; api: ProcessApi; handOff(task: Task, status: string): Handed | null; allows(projectId: string | null, status: string): void } {
  const own: TeamProcess[] = [
    {
      id: "pr_app", name: "App releases", description: "Built by an agent, tried by a person, read by another agent.", isDefault: false, ownerId: world.me,
      steps: [
        step("backlog"),
        step("todo"),
        step("someday"),
        step("in_progress", { type: "agent", id: "g_builder" }, "Write the change and its checks. Leave the branch ready to try."),
        step("in_testing", { type: "member", id: world.me }, "Try it on a real phone.", { back: "in_progress" }),
        step("in_review", { type: "agent", id: "g_reviewer" }, "Read the change. Say what would break.", { next: "done", back: "in_progress", ...(TROUBLE && { problem: "not_open_to_all" as TeamStep["problem"] }) }),
        step("blocked"),
        step("done"),
        step("cancelled"),
      ],
      projectIds: [], revision: 1, may: { change: true },
    },
  ];
  const web = world.projects.find((one) => one.id === "p_web");
  if (web !== undefined) web.processId = "pr_app";
  let fallback: TeamStep[] = [];
  let fallbackRevision = 1;
  let serial = 0;

  const all = (): TeamProcess[] => {
    const taken = new Set(own.flatMap((one) => one.steps.map((each) => each.status)));
    const free = world.statuses().filter((one) => !one.archived && (["backlog", "todo", "in_progress", "in_review", "blocked", "done", "cancelled"].includes(one.key) || !taken.has(one.key)));
    const steps = free.map((one) => fallback.find((each) => each.status === one.key) ?? step(one.key));
    const rank = (key: string): number => ({ backlog: -2, todo: -1, blocked: 1, done: 2, cancelled: 3 })[key] ?? 0;
    const base: TeamProcess = { id: DEFAULT, name: "Default", description: "", isDefault: true, ownerId: null, steps: steps.sort((a, b) => rank(a.status) - rank(b.status)), projectIds: [], revision: fallbackRevision, may: { change: true } };
    return [base, ...own].map((one) => ({ ...one, projectIds: world.projects.filter((project) => (project.processId ?? DEFAULT) === one.id).map((project) => project.id) }));
  };
  const found = (id: string): TeamProcess => {
    const process = all().find((one) => one.id === id);
    if (process === undefined) throw new ApiError(404, "not_found", "No such process");
    return process;
  };

  const built = async (input: readonly StepInput[], write: boolean): Promise<TeamStep[]> => {
    const made = new Map<string, string>();
    for (const one of input) {
      if (one.newStatus !== undefined) made.set(one.newStatus.name, write ? (await world.make(one.newStatus)).key : one.newStatus.name);
    }
    const at = (key: string | undefined): string | undefined => (key === undefined ? undefined : (made.get(key) ?? key));
    const steps = input.map((one) => {
      const next = at(one.next);
      const back = at(one.back);
      return step(one.newStatus === undefined ? one.status! : made.get(one.newStatus.name)!, one.handler, one.instructions, {
        ...(next !== undefined && { next }), ...(back !== undefined && { back }), ...(one.byInstructions === true && { byInstructions: true }),
      });
    });
    for (const one of input) {
      if (one.handler.type === "none") continue;
      const status = one.newStatus ?? statusOf(world.statuses(), one.status!);
      if (status.parking === true || status.category === "done" || status.category === "closed") throw new ApiError(400, "invalid_process", `nobody is handed a task in ${one.status ?? one.newStatus!.name}`);
    }
    for (const key of ["todo", "done", "cancelled"]) if (!steps.some((one) => one.status === key)) steps.push(step(key));
    return steps;
  };
  const named = (name: string, but?: string): void => {
    if (all().some((one) => one.id !== but && one.name.toLowerCase() === name.toLowerCase())) throw new ApiError(409, "process_name_taken", "there is a process of that name");
  };

  const planFor = (projectIds: readonly string[], steps: readonly TeamStep[]): TeamProcessPlan => {
    const counts = new Map<string, number>();
    for (const task of world.tasks) if (task.projectId !== null && projectIds.includes(task.projectId)) counts.set(task.status, (counts.get(task.status) ?? 0) + 1);
    const keys = steps.map((one) => one.status);
    const entries = [...counts].map(([status, count]) => ({ status, count }));
    const required = entries
      .filter((one) => !keys.includes(one.status))
      .map((one) => ({ ...one, suggested: keys.find((key) => statusOf(world.statuses(), key).category === statusOf(world.statuses(), one.status).category) ?? "todo" }));
    const sum = (list: { count: number }[]): number => list.reduce((total, one) => total + one.count, 0);
    return { required, unchanged: entries.filter((one) => keys.includes(one.status)), total: sum(entries), affected: sum(required) };
  };
  const remap = (projectIds: readonly string[], plan: TeamProcessPlan, mapping: Mapping | undefined): void => {
    if (plan.required.some((one) => mapping?.[one.status] === undefined)) throw new ApiError(409, "mapping_required", "say where the tasks go", { plan });
    for (const task of world.tasks) {
      const to = mapping?.[task.status];
      if (to === undefined || task.projectId === null || !projectIds.includes(task.projectId)) continue;
      Object.assign(task, { status: to, category: statusOf(world.statuses(), to).category });
      world.changed(task);
    }
  };

  const judge = (projectId: string | null, status: string): { found: TeamStep; handed: Handed; handler: { type: "agent" | "squad" | "member"; id: string } } | null => {
    const project = world.projects.find((one) => one.id === projectId);
    if (project === undefined) return null;
    const entered = processFor(all(), world.projects, projectId)?.steps.find((one) => one.status === status);
    if (entered === undefined) return null;
    let { type, id } = entered.handler;
    if (type === "project_lead" && project.leadId !== null) [type, id] = [project.leadType === "agent" ? "agent" : "member", project.leadId];
    if (id === undefined || type === "none" || type === "project_lead") return null;
    const handed = type === "member" ? { agentId: null, personId: id, personIds: [id], squadId: null } : type === "agent" ? { agentId: id, personId: null, personIds: [], squadId: null } : { agentId: world.leader(id), personId: null, personIds: [], squadId: id };
    return { found: entered, handed, handler: { type, id } };
  };

  const brief = (status: string, steps: readonly TeamStep[]): string => {
    const name = (key: string): string => statusOf(world.statuses(), key).name;
    const here = steps.find((one) => one.status === status)!;
    const next = here.next ?? defaultNext(world.statuses(), steps.map((one) => one.status), status);
    return [
      "The statuses of this project:",
      ...steps.map((one) => `- ${name(one.status)} (${one.status})${one.status === status ? ", you are here" : ""}`),
      "",
      here.instructions,
      here.byInstructions ? "Then move the task as the instructions say." : next === null ? "" : `When you are done, move the task to ${next}.`,
      here.back === undefined ? "" : `If it is not good enough, move it to ${here.back}.`,
    ].join("\n").trim();
  };

  const project = (id: string): Project => {
    const held = world.projects.find((one) => one.id === id);
    if (held === undefined) throw new ApiError(404, "not_found", "No such project");
    return held;
  };
  const said = (id: string): void => world.publish({ kind: "process.changed", data: { id } });

  const api: ProcessApi = {
    list: async () => all(),
    create: async (_w, input) => {
      named(input.name);
      const made: TeamProcess = { id: `pr_${(serial += 1)}`, name: input.name, description: input.description, isDefault: false, ownerId: world.me, steps: await built(input.steps, true), projectIds: [], revision: 1, may: { change: true } };
      own.push(made);
      said(made.id);
      return made;
    },
    change: async (_w, id, patch) => {
      const before = found(id);
      if (patch.baseRevision !== undefined && patch.baseRevision !== before.revision) throw new ApiError(409, "revision_conflict", "changed since");
      if (patch.name !== undefined && id !== DEFAULT) named(patch.name, id);
      const steps = patch.steps === undefined ? before.steps : await built(patch.steps, true);
      const plan = planFor(before.projectIds, steps);
      remap(before.projectIds, plan, patch.statusMapping);
      if (id === DEFAULT) [fallback, fallbackRevision] = [steps, fallbackRevision + 1];
      else Object.assign(own.find((one) => one.id === id)!, { name: patch.name ?? before.name, description: patch.description ?? before.description, steps, revision: before.revision + 1 });
      said(id);
      return found(id);
    },
    plan: async (_w, id, patch) => {
      const before = found(id);
      return planFor(before.projectIds, patch.steps === undefined ? before.steps : await built(patch.steps, false));
    },
    remove: async (_w, id) => {
      if (id === DEFAULT) throw new ApiError(400, "process_is_default", "stays");
      const { projectIds } = found(id);
      if (projectIds.length > 0) throw new ApiError(409, "process_in_use", "in use", { count: projectIds.length });
      own.splice(own.findIndex((one) => one.id === id), 1);
      world.publish({ kind: "process.deleted", data: { id } });
    },
    copyFor: async (_w, id, status, input, projectId) => {
      const source = found(id);
      const held = project(projectId);
      if (!source.projectIds.includes(projectId)) throw new ApiError(409, "process_mismatch", "that project does not use this process");
      const before = source.steps.map((one) => ({ ...one }));
      const written = (await built(stepsInput(draftOf(before)).map((one) => (one.status === status ? { ...input, status } : one)), false)).filter((one) => before.some((each) => each.status === one.status));
      const taken = new Set(all().map((one) => one.name.toLowerCase()));
      let name = `${source.name} (${held.name})`.slice(0, 64);
      for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${`${source.name} (${held.name})`.slice(0, 64 - ` ${n}`.length)} ${n}`;
      const made: TeamProcess = { ...source, id: `pr_${(serial += 1)}`, name, isDefault: false, ownerId: world.me, steps: written, projectIds: [], revision: 1, may: { change: true } };
      own.push(made);
      held.processId = made.id;
      world.publish({ kind: "project.changed", data: { ...held } });
      said(made.id);
      said(id);
      return found(made.id);
    },
    brief: async (_w, _id, input) => {
      const steps = await built(input.steps, false);
      return brief(input.status, steps);
    },
    planChoose: async (_w, projectId, processId) => planFor([projectId], found(processId ?? DEFAULT).steps),
    choose: async (_w, projectId, processId, statusMapping) => {
      const held = project(projectId);
      const process = found(processId ?? DEFAULT);
      remap([projectId], planFor([projectId], process.steps), statusMapping);
      held.processId = process.isDefault ? null : process.id;
      world.publish({ kind: "project.changed", data: { ...held } });
      said(process.id);
      return { ...held };
    },
    handoff: async (_w, taskId, wanted): Promise<TeamStepHandoff> => {
      const task = world.tasks.find((one) => one.id === taskId)!;
      const projectId = wanted.projectId ?? task.projectId;
      const status = wanted.status ?? task.status;
      const judged = judge(projectId, status);
      if (judged === null) return { handoff: false };
      const process = processFor(all(), world.projects, projectId)!;
      const previous = task.squadId != null ? { type: "squad" as const, id: task.squadId } : task.agentId !== null ? { type: "agent" as const, id: task.agentId } : task.personId !== null ? { type: "member" as const, id: task.personId } : { type: "none" as const };
      const previousRuns = world.runs
        .filter((one) => one.taskId === task.id && one.agentId === task.agentId && ["queued", "claimed", "waiting_folder", "running"].includes(one.status))
        .map((one) => ({ id: one.id, agentId: one.agentId, status: one.status, startedAt: one.startedAt }));
      return { handoff: true, processName: process.name, from: task.status, to: status, handler: judged.handler, previous, previousRuns, brief: brief(status, process.steps) };
    },
  };

  return {
    all,
    api,
    handOff: (task, status) => judge(task.projectId, status)?.handed ?? null,
    allows: (projectId, status) => {
      const process = processFor(all(), world.projects, projectId);
      if (projectId === null || process === undefined || process.isDefault || process.steps.some((one) => one.status === status)) return;
      throw new ApiError(400, "status_not_in_process", "the process has no such status", { processName: process.name, allowed: process.steps.map((one) => one.status) });
    },
  };
}
