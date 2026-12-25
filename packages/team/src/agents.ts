import type pg from "pg";
import type { TeamAgentMode, TeamHarness } from "@reemoat/protocol";
import { actorSight, type Actor } from "./actor.js";
import { transaction } from "./db.js";
import { enter, type Feed } from "./feed.js";
import { newId, notFound, Refusal } from "./refusal.js";
import { guest, need, requireSight, taskCondition } from "./sight.js";

export interface Agent {
  id: string;
  name: string;
  machineId: string;
  harness: string;
  cwd: string;
  mode: TeamAgentMode;
  instructions: string;
  online: boolean;
  busy: boolean;
  archived: boolean;
  maxRuns: number;
}

export interface NewAgent {
  name: string;
  machineId: string;
  harness: string;
  cwd: string;
  mode: TeamAgentMode;
  instructions: string;
}

type Online = (machineId: string) => boolean;

const SELECT =
  "SELECT a.id, a.name, a.machine_id, a.harness, a.cwd, a.mode, a.instructions, a.archived, a.max_runs, " +
  "EXISTS (SELECT 1 FROM runs r WHERE r.agent_id = a.id AND r.status IN ('claimed', 'running')) AS busy FROM agents a WHERE a.workspace_id = $1";

const agentOf = (row: pg.QueryResultRow, online: Online): Agent => ({
  id: row.id,
  name: row.name,
  machineId: row.machine_id,
  harness: row.harness,
  cwd: row.cwd,
  mode: row.mode,
  instructions: row.instructions,
  online: online(row.machine_id),
  busy: row.busy,
  archived: row.archived,
  maxRuns: row.max_runs,
});

/** Only the machine's owner may put an agent on it. */
async function requireMachine(db: pg.PoolClient, machineId: string, userId: string): Promise<void> {
  const machine = (await db.query("SELECT owner_id FROM machines WHERE id = $1 AND removed_at IS NULL", [machineId])).rows[0];
  if (machine === undefined) throw new Refusal(404, "machine_not_found", "no such machine has connected here");
  if (machine.owner_id !== userId) throw new Refusal(403, "machine_not_yours", "only the machine's owner may place an agent on it");
}

export async function createAgent(feed: Feed, workspaceId: string, userId: string, wanted: NewAgent, online: Online): Promise<Agent> {
  return feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner", "admin", "member");
    await requireMachine(unit.db, wanted.machineId, userId);
    const id = newId("g");
    await unit.db.query(
      "INSERT INTO agents (id, workspace_id, name, machine_id, harness, cwd, mode, instructions, created_by, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
      [id, workspaceId, wanted.name, wanted.machineId, wanted.harness, wanted.cwd, wanted.mode, wanted.instructions, userId, Date.now()],
    );
    const agent: Agent = { id, ...wanted, online: online(wanted.machineId), busy: false, archived: false, maxRuns: 6 };
    await unit.emit(workspaceId, "agent.created", agent);
    return agent;
  });
}

/** Brought back onto a machine of the caller's, who is its owner from then on. */
export async function restoreAgent(feed: Feed, workspaceId: string, userId: string, agentId: string, machineId: string | null, online: Online): Promise<Agent> {
  return feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner", "admin");
    const held = (await unit.db.query("SELECT machine_id, archived FROM agents WHERE id = $1 AND workspace_id = $2", [agentId, workspaceId])).rows[0];
    if (held === undefined) throw notFound();
    if (!held.archived) throw new Refusal(409, "not_archived", "that agent is not archived");
    const onto = machineId ?? (held.machine_id as string);
    await requireMachine(unit.db, onto, userId);
    await unit.db.query("UPDATE agents SET archived = false, machine_id = $2, created_by = $3 WHERE id = $1", [agentId, onto, userId]);
    const agent = agentOf((await unit.db.query(`${SELECT} AND a.id = $2`, [workspaceId, agentId])).rows[0], online);
    await unit.emit(workspaceId, "agent.created", agent);
    return agent;
  });
}

/** How many of an agent's runs may be at work at once. */
export async function changeAgent(feed: Feed, workspaceId: string, userId: string, agentId: string, maxRuns: () => number, online: Online, notify: (machineId: string) => void): Promise<Agent> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    const held = (await unit.db.query("SELECT a.machine_id, h.owner_id FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1 AND a.workspace_id = $2", [agentId, workspaceId])).rows[0];
    if (held === undefined || guest(sight)) throw notFound();
    if (held.owner_id !== userId) need(sight, "owner", "admin");
    await unit.db.query("UPDATE agents SET max_runs = $2 WHERE id = $1", [agentId, maxRuns()]);
    const agent = agentOf((await unit.db.query(`${SELECT} AND a.id = $2`, [workspaceId, agentId])).rows[0], online);
    await unit.emit(workspaceId, "agent.created", agent);
    unit.after(() => notify(held.machine_id));
    return agent;
  });
}

/** A guest is told the names of the agents met in their tasks, and nothing else of them. */
export async function listAgents(pool: pg.Pool, workspaceId: string, actor: Actor, archived: boolean, online: Online): Promise<(Agent | { id: string; name: string })[]> {
  return transaction(
    pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      if (guest(sight)) {
        const params: unknown[] = [workspaceId];
        const seen = taskCondition(sight, params, "t.project_id");
        const { rows } = await db.query(
          `SELECT a.id, a.name FROM agents a WHERE a.workspace_id = $1 AND EXISTS (SELECT 1 FROM tasks t WHERE t.workspace_id = $1 AND ${seen} ` +
            "AND (t.agent_id = a.id OR EXISTS (SELECT 1 FROM runs r WHERE r.task_id = t.id AND r.agent_id = a.id))) ORDER BY a.created_at, a.id",
          params,
        );
        return rows as { id: string; name: string }[];
      }
      const { rows } = await db.query(`${SELECT} ${archived ? "" : "AND NOT a.archived"} ORDER BY a.created_at, a.id`, [workspaceId]);
      return rows.map((row) => agentOf(row, online));
    },
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
  );
}

export interface Machine {
  id: string;
  name: string;
  online: boolean;
  harnesses: TeamHarness[];
  mine: boolean;
}

export async function listMachines(pool: pg.Pool, workspaceId: string, userId: string, online: Online): Promise<Machine[]> {
  return transaction(pool, async (db) => {
    if (guest(await requireSight(db, workspaceId, userId))) return [];
    const { rows } = await db.query(
      "SELECT id, name, owner_id, harnesses FROM machines WHERE removed_at IS NULL AND (owner_id = $2 OR id IN (SELECT machine_id FROM agents WHERE workspace_id = $1 AND NOT archived)) ORDER BY name, id",
      [workspaceId, userId],
    );
    return rows.map((row) => ({ id: row.id, name: row.name, online: online(row.id), harnesses: row.harnesses, mine: row.owner_id === userId }));
  });
}

/** The owner's new name for it, which the machine itself says again when it next links. */
export async function renameMachine(pool: pg.Pool, machineId: string, userId: string, name: string, online: Online): Promise<Machine> {
  const { rows } = await pool.query("UPDATE machines SET name = $3 WHERE id = $1 AND owner_id = $2 AND removed_at IS NULL RETURNING id, name, harnesses", [machineId, userId, name]);
  const row = rows[0];
  if (row === undefined) throw notFound();
  return { id: row.id, name: row.name, online: online(row.id), harnesses: row.harnesses, mine: true };
}
