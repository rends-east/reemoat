import type pg from "pg";
import { processOf, type Step } from "./boards.js";
import { mayStart } from "./dispatch.js";
import { guest, seesProject, sightOf } from "./sight.js";
import { liveSquad } from "./squads.js";

/** Who a step's handler stands for, and what entering the step does to a task. */

export interface Lead {
  type: string;
  id: string;
}

export interface Target {
  type: "agent" | "squad" | "member";
  id: string;
  /** The agent to be started: the agent, or the squad's leader. */
  agentId: string | null;
}

export async function agentGone(db: pg.PoolClient, workspaceId: string, agentId: string): Promise<string | null> {
  const row = (await db.query("SELECT a.archived, h.removed_at FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1 AND a.workspace_id = $2 AND NOT a.builder", [agentId, workspaceId])).rows[0];
  if (row === undefined || row.archived) return "agent_archived";
  return row.removed_at === null ? null : "machine_removed";
}

/** Null for a handler that names nobody; `gone` for one who can take no work. */
export async function targetOf(db: pg.PoolClient, workspaceId: string, handler: Step["handler"], lead: Lead | null): Promise<Target | { gone: string } | null> {
  let type = handler.type;
  let id = handler.id ?? "";
  if (type === "project_lead") {
    if (lead === null) return null;
    type = lead.type === "agent" ? "agent" : "member";
    id = lead.id;
  }
  if (type === "none") return null;
  if (type === "member") {
    const person = await sightOf(db, workspaceId, id);
    return person === null || guest(person) ? { gone: "member_gone" } : { type, id, agentId: null };
  }
  let agentId = id;
  if (type === "squad") {
    const squad = await liveSquad(db, workspaceId, id);
    if (squad === undefined) return { gone: "squad_archived" };
    agentId = squad.leader_id;
  }
  const gone = await agentGone(db, workspaceId, agentId);
  return gone === null ? { type: type as "agent" | "squad", id, agentId } : { gone };
}

export interface Handoff extends Target {
  squadId: string | null;
  personId: string | null;
  setBy: string | null;
  step: Step;
}

/** `skipped` is why the step assigns nobody; `agent` is one it would have started, and why it was not. */
export type Judged = Handoff | { skipped: string; agent?: { id: string; reason: string } } | null;

export const leadOf = async (db: pg.PoolClient, projectId: string): Promise<Lead | null> => {
  const row = (await db.query("SELECT lead_type, lead_id FROM projects WHERE id = $1", [projectId])).rows[0];
  return row === undefined || row.lead_type === null ? null : { type: row.lead_type, id: row.lead_id };
};

/** What entering `status` in that project does; a step `mover` may not carry out is skipped, never refused. */
export async function judge(db: pg.PoolClient, workspaceId: string, projectId: string | null, status: string, mover: string): Promise<Judged> {
  if (projectId === null) return null;
  const step = (await processOf(db, workspaceId, projectId)).steps.find((one) => one.status === status);
  if (step === undefined || step.handler.type === "none") return null;
  const to = await targetOf(db, workspaceId, step.handler, await leadOf(db, projectId));
  if (to === null) return null;
  if ("gone" in to) return { skipped: to.gone };
  const handoff = { ...to, squadId: to.type === "squad" ? to.id : null, personId: to.type === "member" ? to.id : null, setBy: step.setBy, step };
  if (to.agentId === null) {
    const person = await sightOf(db, workspaceId, to.id);
    const access = (await db.query("SELECT id, access FROM projects WHERE id = $1", [projectId])).rows[0];
    if (person === null || !seesProject(person, access)) return { skipped: "project_access_blocked" };
    return handoff;
  }
  if (step.setBy === null || "reason" in (await mayStart(db, workspaceId, to.agentId, step.setBy, null, false))) return { skipped: "author_cannot_start" };
  const may = await mayStart(db, workspaceId, to.agentId, mover, projectId);
  if ("reason" in may) {
    return { skipped: may.reason === "project_access_blocked" ? may.reason : "mover_cannot_start", agent: { id: to.agentId, reason: may.reason } };
  }
  return handoff;
}
