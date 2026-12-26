import type pg from "pg";
import type { Unit } from "./feed.js";

/**
 * What an agent is given is used only once the owner of its machine has accepted its current content.
 * Here: whether something of an agent's waits, and the one inbox row that says so.
 */

export type LinkState = "pending" | "changed" | "active" | "disabled";

export function linkState(row: pg.QueryResultRow, ownerId: string): LinkState {
  if (!row.enabled) return "disabled";
  if (row.accepted === null || row.accepted_by !== ownerId) return "pending";
  return row.accepted === row.content ? "active" : "changed";
}

const WAITS =
  "SELECT 1 FROM agent_skills l JOIN skills s ON s.id = l.skill_id WHERE l.agent_id = $1 AND l.enabled AND (l.accepted IS DISTINCT FROM s.content OR l.accepted_by IS DISTINCT FROM $2) LIMIT 1";

async function hint(unit: Unit, workspaceId: string, agentId: string, users: string[]): Promise<void> {
  if (users.length > 0) await unit.emitTo(workspaceId, "inbox.changed", { taskId: null, agentId }, users, {});
}

/** Brings the agent's row in its owner's inbox to what is so now; `turned` where a link has just begun to wait. */
export async function settleApprovals(unit: Unit, workspaceId: string, agentId: string, by: { type: "person" | "agent"; id: string }, turned: boolean): Promise<void> {
  const agent = (await unit.db.query("SELECT a.name, a.archived, h.owner_id FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1", [agentId])).rows[0];
  if (agent === undefined) return;
  const waits = !agent.archived && (await unit.db.query(WAITS, [agentId, agent.owner_id])).rowCount !== 0;
  const owner = (await unit.db.query("SELECT 1 FROM members WHERE workspace_id = $1 AND user_id = $2 AND role <> 'guest'", [workspaceId, agent.owner_id])).rowCount !== 0;
  const keep = waits && owner ? agent.owner_id : "";
  await unit.db.query("DELETE FROM notices WHERE task_id = $1 AND user_id <> $2", [agentId, keep]);
  const gone = await unit.db.query("DELETE FROM inbox WHERE task_id = $1 AND user_id <> $2 RETURNING user_id", [agentId, keep]);
  await hint(unit, workspaceId, agentId, gone.rows.map((row) => row.user_id as string));
  if (keep === "" || !turned) return;
  const now = Date.now();
  await unit.db.query(
    "INSERT INTO inbox AS i (workspace_id, task_id, agent_id, user_id, sort_at) VALUES ($1, $2, $2, $3, $4) " +
      "ON CONFLICT (task_id, user_id) DO UPDATE SET unread = true, archived_at = NULL, sort_at = $4, snoozed_until = NULL",
    [workspaceId, agentId, keep, now],
  );
  await unit.db.query("DELETE FROM notices WHERE task_id = $1 AND user_id = $2", [agentId, keep]);
  await unit.db.query(
    "INSERT INTO notices (workspace_id, task_id, agent_id, user_id, kind, level, actor_type, actor_id, at, details) VALUES ($1, $2, $2, $3, 'agent_approval', 'action_required', $4, $5, $6, $7)",
    [workspaceId, agentId, keep, by.type, by.id, now, JSON.stringify({ title: agent.name })],
  );
  await hint(unit, workspaceId, agentId, [keep]);
}

/** A changed owner has accepted nothing, even one who had before. */
export async function dropAcceptances(unit: Unit, agentIds: string[]): Promise<void> {
  await unit.db.query("UPDATE agent_skills SET accepted = NULL, accepted_by = NULL WHERE agent_id = ANY($1)", [agentIds]);
}
