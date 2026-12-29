import type pg from "pg";
import type { TeamHandlerType } from "@reemoat/protocol";
import { Refusal } from "./refusal.js";
import { liveStatuses, ownStatuses, type Status } from "./statuses.js";

/** A workspace's processes as they are stored, and which of them a task's board follows. */

export const DEFAULT = "default";

export interface Step {
  status: string;
  handler: { type: TeamHandlerType; id?: string };
  instructions: string;
  next: string | null;
  back: string | null;
  byInstructions: boolean;
  /** Who last wrote what a run is told and whom it goes to. */
  setBy: string | null;
  /** The default holds the status though a copy of it does too. */
  kept?: boolean;
}

export interface Process {
  id: string;
  name: string;
  description: string;
  ownerId: string | null;
  revision: number;
  steps: Step[];
}

export const emptyStep = (status: string): Step => ({ status, handler: { type: "none" }, instructions: "", next: null, back: null, byInstructions: false, setBy: null });

const FIRST = ["backlog", "todo"];
const LAST = ["blocked", "done", "cancelled"];

/** `backlog` and `todo` first, `blocked`, `done` and `cancelled` last, the rest as given. */
export function ordered(steps: Step[]): Step[] {
  const rank = (step: Step): number => (FIRST.includes(step.status) ? FIRST.indexOf(step.status) - FIRST.length : LAST.indexOf(step.status) + 1);
  return [...steps].sort((a, b) => rank(a) - rank(b));
}

/** The workspace's own: the seven, and every live status of its own that no named process has. */
function defaultOf(stored: Process | undefined, named: Process[], live: Status[]): Process {
  const taken = new Set(named.flatMap((one) => one.steps.map((step) => step.status)));
  const system = new Set([...FIRST, "in_progress", "in_review", ...LAST]);
  const keeps = new Set((stored?.steps ?? []).filter((step) => step.kept === true).map((step) => step.status));
  const mine = new Set(live.map((one) => one.key).filter((key) => system.has(key) || keeps.has(key) || !taken.has(key)));
  const kept = (stored?.steps ?? []).filter((step) => mine.has(step.status));
  const held = new Set(kept.map((step) => step.status));
  const added = [...mine].filter((key) => !held.has(key)).map(emptyStep);
  const at = (key: string | null): string | null => (key !== null && mine.has(key) ? key : null);
  return {
    id: DEFAULT,
    name: "Default",
    description: stored?.description ?? "",
    ownerId: null,
    revision: stored?.revision ?? 1,
    steps: ordered([...kept, ...added]).map((step) => ({ ...step, next: at(step.next), back: at(step.back) })),
  };
}

/** The default first, then the named ones in the order they were made. */
export async function allProcesses(db: pg.PoolClient, workspaceId: string): Promise<Process[]> {
  const { rows } = await db.query('SELECT id, name, description, owner_id AS "ownerId", revision, steps FROM processes WHERE workspace_id = $1 ORDER BY ord', [workspaceId]);
  const named = (rows as Process[]).filter((one) => one.id !== DEFAULT);
  const stored = (rows as Process[]).find((one) => one.id === DEFAULT);
  return [defaultOf(stored, named, await liveStatuses(db, workspaceId)), ...named];
}

/** The project's own process, else the default. */
export async function processOf(db: pg.PoolClient, workspaceId: string, projectId: string | null): Promise<Process> {
  const all = await allProcesses(db, workspaceId);
  const own = projectId === null ? null : (await db.query("SELECT process_id FROM projects WHERE id = $1", [projectId])).rows[0]?.process_id;
  return all.find((one) => one.id === own) ?? (all[0] as Process);
}

export const handsOn = (process: Process): boolean => process.steps.some((step) => step.handler.type !== "none");

/** The process that speaks to a run of a task there, if one does: a project's own, or a default that hands on. */
export async function boardOf(db: pg.PoolClient, workspaceId: string, projectId: string | null): Promise<Process | null> {
  if (projectId === null) return null;
  const process = await processOf(db, workspaceId, projectId);
  return process.id !== DEFAULT || handsOn(process) ? process : null;
}

export async function requireInProcess(db: pg.PoolClient, workspaceId: string, projectId: string | null, status: string): Promise<void> {
  const process = await processOf(db, workspaceId, projectId);
  if (process.steps.some((step) => step.status === status)) return;
  const detail = { processName: process.name, allowed: process.steps.map((step) => step.status) };
  throw new Refusal(400, "status_not_in_process", `the process ${process.name} has no such status`, detail);
}

/** Whether the board of a task holds a status an older machine does not know. */
export async function boardHasOwn(db: pg.PoolClient, workspaceId: string, projectId: string | null, status: string): Promise<boolean> {
  const own = new Set((await ownStatuses(db, workspaceId)).map((one) => one.key));
  if (own.size === 0) return false;
  return own.has(status) || (await processOf(db, workspaceId, projectId)).steps.some((step) => own.has(step.status));
}
