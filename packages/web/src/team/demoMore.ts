import { ApiError } from "../http";
import type { ActivityEntry, NewTaskInput, TeamClient } from "./api";
import { HISTORY } from "./demoData";
import { isActive, type Agent, type Project, type Run, type RunEvent, type Task } from "./types";

type Calls = Pick<TeamClient, "quickTask" | "reassignRun" | "clearLog" | "followProject" | "projectActivity">;

interface World {
  me: string;
  agents: Agent[];
  tasks: Task[];
  runs: Run[];
  events: Map<string, RunEvent[]>;
  projects: Project[];
  find(taskId: string): Task;
  queue(task: Task, agentId: string): void;
  touch(task: Task): void;
  runChanged(run: Run): void;
  createTask(input: NewTaskInput): Promise<Task>;
  filed(task: Task, agentId: string): void;
}

const PAGE = 6;

export function demoMore({ me, agents, tasks, runs, events, projects, find, queue, touch, runChanged, createTask, filed }: World): Calls {
  const run = (id: string): Run => {
    const found = runs.find((one) => one.id === id);
    if (found === undefined) throw new ApiError(404, "not_found", "No such run");
    return found;
  };
  return {
    quickTask: async (_w, input) => {
      window.setTimeout(() => {
        void createTask({ title: input.text.split("\n")[0]!.slice(0, 80), description: input.text, allowDuplicate: true, ...(input.projectId !== undefined && { projectId: input.projectId }) }).then((task) =>
          filed(task, input.agentId),
        );
      }, 1500);
    },
    reassignRun: async (_w, runId, agentId) => {
      const old = run(runId);
      if (old.status !== "queued") throw new ApiError(409, "run_not_queued", "that run is no longer waiting");
      if (runs.some((one) => one.taskId === old.taskId && one.agentId === agentId && one.status === "queued")) throw new ApiError(409, "target_already_pending", "that agent already has a run waiting here");
      const task = find(old.taskId);
      queue(task, agentId);
      const made = runs[runs.length - 1]!;
      const name = agents.find((one) => one.id === agentId)?.name ?? "another agent";
      Object.assign(old, { status: "cancelled", finishedAt: Date.now(), movedTo: made.id, error: { code: "reassigned", message: `handed to ${name}` } });
      if (task.agentId === old.agentId) task.agentId = agentId;
      runChanged(old);
      touch(task);
      return { ...made };
    },
    clearLog: async (_w, runId) => {
      const found = run(runId);
      if (isActive(found)) throw new ApiError(409, "run_not_finished", "this run has not finished");
      events.set(runId, []);
      Object.assign(found, { lastEvent: 0, logCleared: { at: Date.now(), by: me } });
      runChanged(found);
      return { ...found };
    },
    followProject: async (_w, projectId, following) => {
      const project = projects.find((one) => one.id === projectId);
      if (project !== undefined) project.following = following;
    },
    projectActivity: async (_w, projectId, cursor) => {
      const all: ActivityEntry[] = tasks
        .filter((task) => task.projectId === projectId)
        .flatMap((task) => {
          const known = HISTORY.filter((one) => one.taskId === task.id);
          const made = known.some((one) => one.kind === "created") ? [] : [{ id: `h_${task.id}`, at: task.createdAt, kind: "created", actor: { type: "person", id: me }, data: {} }];
          return [...known, ...made].map((one) => ({ id: one.id, at: one.at, kind: one.kind, actor: one.actor, data: one.data, taskId: task.id, key: task.key, title: task.title }));
        })
        .sort((a, b) => b.at - a.at);
      const from = Number(cursor ?? 0);
      return { entries: all.slice(from, from + PAGE), next: all.length > from + PAGE ? String(from + PAGE) : null };
    },
  };
}
