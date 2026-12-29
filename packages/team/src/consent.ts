import type pg from "pg";
import type { Actor } from "./actor.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { notFound, Refusal } from "./refusal.js";
import { guest, need, type Sight } from "./sight.js";

/**
 * What an agent is given, a skill or a tool server, is used only once the owner of its machine has accepted its current
 * content. The one rule for both: who gives, what accepts, what waits and the one inbox row that says so.
 */

export type LinkState = "pending" | "changed" | "active" | "disabled";

export type Given = "skill" | "server";

const TABLES: Record<Given, { links: string; things: string; key: string }> = {
  skill: { links: "agent_skills", things: "skills", key: "skill_id" },
  server: { links: "agent_servers", things: "servers", key: "server_id" },
};

export function linkState(row: pg.QueryResultRow, ownerId: string): LinkState {
  if (!row.enabled) return "disabled";
  if (row.accepted === null || row.accepted_by !== ownerId) return "pending";
  return row.accepted === row.content ? "active" : "changed";
}

const WAITS = `${Object.values(TABLES)
  .map((t) => `SELECT 1 FROM ${t.links} l JOIN ${t.things} s ON s.id = l.${t.key} WHERE l.agent_id = $1 AND l.enabled AND (l.accepted IS DISTINCT FROM s.content OR l.accepted_by IS DISTINCT FROM $2)`)
  .join(" UNION ALL ")} LIMIT 1`;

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
  // The agent's row in an inbox may also hold an app's request, which is not this rule's to take.
  await unit.db.query("DELETE FROM notices WHERE task_id = $1 AND kind = 'agent_approval' AND user_id <> $2", [agentId, keep]);
  const gone = await unit.db.query(
    "DELETE FROM inbox i WHERE i.task_id = $1 AND i.user_id <> $2 AND NOT EXISTS (SELECT 1 FROM notices n WHERE n.task_id = i.task_id AND n.user_id = i.user_id) RETURNING user_id",
    [agentId, keep],
  );
  await hint(unit, workspaceId, agentId, gone.rows.map((row) => row.user_id as string));
  if (keep === "" || !turned) return;
  const now = Date.now();
  await unit.db.query(
    "INSERT INTO inbox AS i (workspace_id, task_id, agent_id, user_id, sort_at) VALUES ($1, $2, $2, $3, $4) " +
      "ON CONFLICT (task_id, user_id) DO UPDATE SET unread = true, archived_at = NULL, sort_at = $4, snoozed_until = NULL",
    [workspaceId, agentId, keep, now],
  );
  await unit.db.query("DELETE FROM notices WHERE task_id = $1 AND user_id = $2 AND kind = 'agent_approval'", [agentId, keep]);
  await unit.db.query(
    "INSERT INTO notices (workspace_id, task_id, agent_id, user_id, kind, level, actor_type, actor_id, at, details) VALUES ($1, $2, $2, $3, 'agent_approval', 'action_required', $4, $5, $6, $7)",
    [workspaceId, agentId, keep, by.type, by.id, now, JSON.stringify({ title: agent.name })],
  );
  await hint(unit, workspaceId, agentId, [keep]);
}

/** A changed owner has accepted nothing, even one who had before; nor do the earlier one's values go to the new one's machine. */
export async function dropAcceptances(unit: Unit, agentIds: string[]): Promise<void> {
  await unit.db.query("DELETE FROM app_account_agents WHERE agent_id = ANY($1)", [agentIds]);
  for (const t of Object.values(TABLES)) await unit.db.query(`UPDATE ${t.links} SET accepted = NULL, accepted_by = NULL WHERE agent_id = ANY($1)`, [agentIds]);
  await unit.db.query("UPDATE servers SET env = NULL, env_keys = '{}', headers = NULL, header_keys = '{}', content = content + 1 WHERE agent_id = ANY($1) AND (env IS NOT NULL OR headers IS NOT NULL)", [agentIds]);
}

export async function agentRow(db: pg.PoolClient, sight: Sight, agentId: string): Promise<{ ownerId: string }> {
  if (guest(sight)) throw new Refusal(403, "forbidden", "your role does not allow this");
  const row = (await db.query("SELECT h.owner_id FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1 AND a.workspace_id = $2 AND NOT a.builder", [agentId, sight.workspaceId])).rows[0];
  if (row === undefined) throw notFound();
  return { ownerId: row.owner_id };
}

export interface Managed {
  unit: Unit;
  sight: Sight;
  ownerId: string;
  /** The caller owns the agent's machine, so what they give is accepted. */
  owner: boolean;
}

/** A write by one who manages the agent: its machine's owner, or the workspace's owner or an admin. */
export function manage<T>(feed: Feed, workspaceId: string, actor: Actor, agentId: string, work: (held: Managed) => Promise<T>): Promise<T> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, actor.userId);
    const { ownerId } = await agentRow(unit.db, sight, agentId);
    const owner = ownerId === actor.userId;
    if (!owner) need(sight, "owner", "admin");
    return work({ unit, sight, ownerId, owner });
  });
}

/** After a change of an agent's links by a person. */
export async function linksChanged(held: Managed, actor: Actor, agentId: string, turned: boolean): Promise<void> {
  const workspaceId = held.sight.workspaceId;
  await settleApprovals(held.unit, workspaceId, agentId, { type: "person", id: actor.userId }, turned);
  await held.unit.emit(workspaceId, "extensions.changed", { agentId }, { staff: true });
}

export async function addLink(held: Managed, kind: Given, agentId: string, thingId: string, content: number): Promise<void> {
  const t = TABLES[kind];
  await held.unit.db.query(`INSERT INTO ${t.links} (workspace_id, agent_id, ${t.key}, accepted, accepted_by) VALUES ($1, $2, $3, $4, $5)`, [
    held.sight.workspaceId,
    agentId,
    thingId,
    held.owner ? content : null,
    held.owner ? held.ownerId : null,
  ]);
}

export async function accept(held: Managed, kind: Given, agentId: string, thingId: string, content: number, current: number): Promise<void> {
  const t = TABLES[kind];
  if (!held.owner) throw new Refusal(403, "forbidden", "only the owner of the agent's machine accepts what it is given");
  if (current !== content) throw new Refusal(409, "revision_conflict", "it has changed since it was read", { expected: content, current });
  await held.unit.db.query(`UPDATE ${t.links} SET accepted = $3, accepted_by = $4 WHERE agent_id = $1 AND ${t.key} = $2`, [agentId, thingId, content, held.ownerId]);
}

/**
 * A person's own edit is their consent for the agents on their machines that had accepted what they edited. Where
 * somebody else had changed it since, an edit of one part shows them nothing of the rest, so `whole` says all was sent.
 */
export async function acceptByEdit(unit: Unit, kind: Given, thingId: string, userId: string, before: number, after: number, whole = false): Promise<void> {
  const t = TABLES[kind];
  await unit.db.query(
    `UPDATE ${t.links} l SET accepted = $3, accepted_by = $2 FROM agents a JOIN machines h ON h.id = a.machine_id ` +
      `WHERE l.${t.key} = $1 AND a.id = l.agent_id AND h.owner_id = $2 AND ($5::boolean OR (l.accepted = $4 AND l.accepted_by = $2))`,
    [thingId, userId, after, before, whole],
  );
}

/** Those agents' rows in an inbox, and their links, after a change of what they are given. */
export async function touched(unit: Unit, workspaceId: string, kind: Given, thingId: string, by: { type: "person" | "agent"; id: string }, turned: boolean): Promise<void> {
  const t = TABLES[kind];
  const { rows } = await unit.db.query(`SELECT l.agent_id, l.enabled, l.accepted, s.content FROM ${t.links} l JOIN ${t.things} s ON s.id = l.${t.key} WHERE l.${t.key} = $1`, [thingId]);
  for (const link of rows) {
    await settleApprovals(unit, workspaceId, link.agent_id, by, turned && link.enabled && link.accepted !== link.content);
    await unit.emit(workspaceId, "extensions.changed", { agentId: link.agent_id }, { staff: true });
  }
}

/** Takes a thing's links, then what `gone` removes, and settles who was waiting on it. */
export async function unlinkAll(unit: Unit, workspaceId: string, kind: Given, thingId: string, by: { type: "person" | "agent"; id: string }, gone: () => Promise<unknown>): Promise<void> {
  const t = TABLES[kind];
  const { rows } = await unit.db.query(`DELETE FROM ${t.links} WHERE ${t.key} = $1 RETURNING agent_id`, [thingId]);
  await gone();
  for (const link of rows) {
    await settleApprovals(unit, workspaceId, link.agent_id, by, false);
    await unit.emit(workspaceId, "extensions.changed", { agentId: link.agent_id }, { staff: true });
  }
}
