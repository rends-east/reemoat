import type pg from "pg";
import { admits } from "./access.js";
import type { Feed } from "./feed.js";
import { notFound, Refusal } from "./refusal.js";
import { need } from "./sight.js";
import { own, read } from "./asmember.js";

/** The agents a person keeps at hand. */

const AGENTS_MAX = 5;

async function agentsOf(db: pg.PoolClient, workspaceId: string, userId: string): Promise<string[]> {
  const { rows } = await db.query(
    "SELECT p.agent_id, a.access_mode, a.access_targets, h.owner_id FROM pinned_agents p JOIN agents a ON a.id = p.agent_id JOIN machines h ON h.id = a.machine_id " +
      "WHERE p.workspace_id = $1 AND p.user_id = $2 AND NOT a.archived ORDER BY p.at, p.agent_id",
    [workspaceId, userId],
  );
  // One whose access went keeps its place and is not shown.
  return rows.filter((row) => admits({ ownerId: row.owner_id, mode: row.access_mode, targets: row.access_targets }, userId)).map((row) => row.agent_id as string);
}

export const pinnedAgents = (pool: pg.Pool, workspaceId: string, userId: string): Promise<{ agentIds: string[] }> =>
  read(pool, workspaceId, userId, async (db, sight) => {
    need(sight, "owner", "admin", "member");
    return { agentIds: await agentsOf(db, workspaceId, userId) };
  });

export async function pinAgent(feed: Feed, workspaceId: string, userId: string, agentId: string, pinned: boolean): Promise<{ agentIds: string[] }> {
  return own(feed, workspaceId, userId, async (unit, sight) => {
    need(sight, "owner", "admin", "member");
    if (pinned) {
      const agent = (await unit.db.query("SELECT a.access_mode, a.access_targets, h.owner_id FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1 AND a.workspace_id = $2 AND NOT a.builder", [agentId, workspaceId])).rows[0];
      if (agent === undefined || !admits({ ownerId: agent.owner_id, mode: agent.access_mode, targets: agent.access_targets }, userId)) throw notFound();
      const { rows } = await unit.db.query("SELECT agent_id FROM pinned_agents WHERE workspace_id = $1 AND user_id = $2", [workspaceId, userId]);
      if (!rows.some((row) => row.agent_id === agentId)) {
        if (rows.length >= AGENTS_MAX) throw new Refusal(400, "too_many_pins", `at most ${AGENTS_MAX} agents are pinned`);
        await unit.db.query("INSERT INTO pinned_agents (workspace_id, user_id, agent_id, at) VALUES ($1, $2, $3, $4)", [workspaceId, userId, agentId, Date.now()]);
      }
    } else await unit.db.query("DELETE FROM pinned_agents WHERE workspace_id = $1 AND user_id = $2 AND agent_id = $3", [workspaceId, userId, agentId]);
    return { agentIds: await agentsOf(unit.db, workspaceId, userId) };
  });
}
