import type pg from "pg";
import { boardOf, type Process, type Step } from "./boards.js";
import { mayStart } from "./dispatch.js";
import { leadOf } from "./handoff.js";
import { guest, sightOf, type Sight } from "./sight.js";
import { catalogue, isFinal, type Status } from "./statuses.js";

/** What a run is told of its task's process: the map of it, and what its own part is. */

export interface Scene {
  workspaceId: string;
  projectId: string | null;
  key: string;
  process: Process;
  status: string;
  /** The status the run was queued for, where a change of it takes the run's say away. */
  step: string | null;
  as: "assignee" | "called" | "member" | "other";
  /** Whose eyes names are left out by. */
  viewer: Sight | null;
  /** The agent the instructions go to; null where they go to whoever reads a preview. */
  agentId: string | null;
  /** Statuses not made yet, of an unsaved process. */
  extra?: Status[];
}

export const CLOSED = "This task is closed. Answer what you were asked; do not reopen it unless a person asks you to.";

/** The step after it, `blocked` and closed ones passed over. */
function nextOf(steps: Step[], index: number, statuses: Map<string, Status>): string | null {
  const step = steps[index] as Step;
  if (step.next !== null) return step.next;
  return steps.slice(index + 1).find((one) => one.status !== "blocked" && statuses.get(one.status)?.category !== "closed")?.status ?? null;
}

async function handlerName(db: pg.PoolClient, scene: Scene, handler: Step["handler"]): Promise<string | null> {
  const unseen = scene.viewer === null || guest(scene.viewer);
  if (handler.type === "none") return null;
  let { type, id } = handler as { type: string; id?: string };
  if (type === "project_lead") {
    const lead = scene.projectId === null ? null : await leadOf(db, scene.projectId);
    if (lead === null) return "the project's lead";
    [type, id] = [lead.type === "agent" ? "agent" : "member", lead.id];
  }
  const table = type === "agent" ? "agents" : type === "squad" ? "squads" : "people";
  const name = unseen ? "" : ((await db.query(`SELECT name FROM ${table} WHERE id = $1`, [id])).rows[0]?.name ?? "");
  const what = type === "member" ? "a person" : type === "squad" ? "a squad" : "an agent";
  return name === "" ? what : `${String(name).replace(/[\r\n]+/g, " ")} (${what})`;
}

/** Instructions reach only an agent their writer may start. */
async function told(db: pg.PoolClient, scene: Scene, step: Step): Promise<string> {
  if (step.instructions === "" || scene.agentId === null) return step.instructions;
  if (step.setBy === null || "reason" in (await mayStart(db, scene.workspaceId, scene.agentId, step.setBy, null, false))) return "";
  return step.instructions;
}

async function part(db: pg.PoolClient, scene: Scene, statuses: Map<string, Status>): Promise<string[]> {
  const { steps } = scene.process;
  const index = steps.findIndex((one) => one.status === scene.status);
  const step = steps[index];
  if (isFinal(statuses.get(scene.status)?.category ?? "")) return [CLOSED];
  if (scene.step !== null && scene.step !== scene.status) return [`The task has moved on since you were started (it was in ${scene.step}): do not change its status.`];
  if (scene.as === "member") return ["The leader keeps the task's status."];
  if (scene.as === "other") return ["The task is assigned to somebody else: do not change its status."];
  if (scene.as === "called") return ["You were called by a mention: leave the task's status as it is unless you are asked to change it."];
  if (step !== undefined && step.handler.type !== "none") {
    const instructions = await told(db, scene, step);
    const lines = instructions === "" ? [] : [`What this step asks of you:\n${instructions}`];
    const next = nextOf(steps, index, statuses);
    if (step.byInstructions) lines.push("When your part is done, first write the result on the task with team_comment (what was done, what was checked, what is left; no story of the work), then move the task with team_task_update to the status those instructions say.");
    else if (next !== null) {
      const back = step.back === null ? "" : `, or to ${step.back} if the work is not good enough`;
      lines.push(`When your part is done, first write the result on the task with team_comment (what was done, what was checked, what is left; no story of the work), then move the task to ${next} with team_task_update${back}.`);
    }
    return lines;
  }
  const onward = steps.slice(index + 1).find((one) => one.handler.type !== "none")?.status ?? (index < 0 ? null : nextOf(steps, index, statuses));
  return onward === null ? [] : [`Carry the task on when your work is ready for that: first write the result on the task with team_comment (what was done, what was checked, what is left; no story of the work), then move it to ${onward} with team_task_update.`];
}

export async function stepBlock(db: pg.PoolClient, scene: Scene): Promise<string> {
  const statuses = new Map([...(await catalogue(db, scene.workspaceId)), ...(scene.extra ?? [])].map((one) => [one.key, one]));
  const map: string[] = [];
  for (const [index, step] of scene.process.steps.entries()) {
    const who = await handlerName(db, scene, step.handler);
    const next = nextOf(scene.process.steps, index, statuses);
    const notes = [who === null ? "" : `handled by ${who}`, next === null || step.byInstructions ? "" : `next: ${next}`, step.back === null ? "" : `back: ${step.back}`];
    const said = notes.filter((one) => one !== "").join("; ");
    const here = step.status === scene.status ? " <- you are here" : "";
    const status = statuses.get(step.status);
    const meant = [...(status?.description ?? "").replace(/\s+/g, " ").trim()].slice(0, 200).join("");
    map.push(`- ${step.status}: ${status?.name ?? step.status}${said === "" ? "" : ` (${said})`}${meant === "" ? "" : ` — ${meant}`}${here}`);
  }
  return [`The process of ${scene.key}, by status key:`, ...map, ...(await part(db, scene, statuses))].join("\n");
}

/** The block of a claimed task run; null where no process speaks to it. */
export async function runBlock(db: pg.PoolClient, row: pg.QueryResultRow): Promise<string | null> {
  const process = await boardOf(db, row.workspace_id, row.project_id);
  if (process === null) return null;
  const task = (await db.query("SELECT t.status, t.agent_id, w.prefix FROM tasks t JOIN workspaces w ON w.id = t.workspace_id WHERE t.id = $1", [row.task_id])).rows[0];
  const assignee = task.agent_id === row.agent_id;
  const as = row.squad_role === "member" ? "member" : assignee ? "assignee" : row.squad_role === "leader" ? "other" : "called";
  return stepBlock(db, {
    workspaceId: row.workspace_id,
    projectId: row.project_id,
    key: `${task.prefix}-${row.number}`,
    process,
    status: task.status,
    step: row.squad_role === "leader" ? null : row.step,
    as,
    viewer: await sightOf(db, row.workspace_id, row.owner_id),
    agentId: row.agent_id,
  });
}
