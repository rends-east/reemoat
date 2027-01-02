import type pg from "pg";
import type { TeamMachineAccess, TeamMachineDependents } from "@reemoat/protocol";
import { usesMachine } from "./access.js";
import { announceAutopilot } from "./autopilots.js";
import { dropped } from "./drop.js";
import { enter, type Feed, type Unit } from "./feed.js";
import type { Tell } from "./members.js";
import { notFound, Refusal } from "./refusal.js";
import { guest } from "./sight.js";

const OPEN = "('queued', 'claimed', 'waiting_folder', 'running')";

export async function closeOff(unit: Unit, workspaceId: string, tell: Tell): Promise<void> {
  const open = await unit.db.query(
    `SELECT r.* FROM runs r JOIN agents a ON a.id = r.agent_id WHERE r.workspace_id = $1 AND r.status IN ${OPEN} AND NOT a.archived AND NOT ${usesMachine("a.owner_id", "r.machine_id", "r.workspace_id")} ORDER BY r.ord`,
    [workspaceId],
  );
  for (const run of open.rows) await dropped(unit, run, "machine_access_revoked", tell);
  const paused = await unit.db.query(
    "UPDATE autopilots SET status = 'paused', pause_reason = 'machine_access_revoked', revision = revision + 1 WHERE workspace_id = $1 AND status = 'active' AND agent_id IN " +
      `(SELECT a.id FROM agents a WHERE a.workspace_id = $1 AND NOT a.archived AND NOT ${usesMachine("a.owner_id", "a.machine_id", "a.workspace_id")}) RETURNING *`,
    [workspaceId],
  );
  for (const row of paused.rows) await announceAutopilot(unit, row);
}

export async function holdsRun(unit: Unit, runId: string, userId: string): Promise<boolean> {
  const found = await unit.db.query("SELECT 1 FROM runs r JOIN agents a ON a.id = r.agent_id JOIN machines h ON h.id = r.machine_id WHERE r.id = $1 AND (a.owner_id = $2 OR h.owner_id = $2)", [runId, userId]);
  return found.rowCount !== 0;
}

export interface AccessWanted {
  access: TeamMachineAccess;
  confirm: boolean;
  agents: string[];
}

export async function setMachineAccess(feed: Feed, workspaceId: string, userId: string, machineId: string, wanted: AccessWanted, tell: Tell): Promise<TeamMachineAccess> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    const held = await unit.db.query("SELECT 1 FROM machines WHERE id = $1 AND owner_id = $2 AND removed_at IS NULL", [machineId, userId]);
    if (guest(sight) || held.rowCount === 0) throw notFound();
    const people = wanted.access.mode === "people" ? [...new Set(wanted.access.userIds)].filter((one) => one !== userId) : [];
    const inside = await unit.db.query("SELECT user_id FROM members WHERE workspace_id = $1 AND user_id = ANY($2) AND role <> 'guest'", [workspaceId, people]);
    if (inside.rowCount !== people.length) throw new Refusal(400, "bad_people", "name members of this workspace who are not guests");
    const access: TeamMachineAccess = { mode: wanted.access.mode === "people" && people.length === 0 ? "private" : wanted.access.mode, userIds: people };
    const there = await unit.db.query(
      `SELECT a.id, a.name, a.owner_id, a.archived, a.builder, COALESCE(p.name, '') AS owner_name, ${usesMachine("a.owner_id", "a.machine_id", "a.workspace_id")} AS may_use ` +
        "FROM agents a LEFT JOIN people p ON p.id = a.owner_id WHERE a.workspace_id = $1 AND a.machine_id = $2 AND a.owner_id <> $3 ORDER BY lower(a.name), a.id",
      [workspaceId, machineId, userId],
    );
    const covers = (owner: string): boolean => access.mode === "everyone" || people.includes(owner);
    const cut = there.rows.filter((row) => !row.archived && !row.builder && row.may_use && !covers(row.owner_id));
    const named = new Set(wanted.agents);
    if (cut.length > 0 && !(wanted.confirm && named.size === cut.length && cut.every((row) => named.has(row.id)))) {
      const runs = await unit.db.query(`SELECT count(*)::int AS n FROM runs WHERE workspace_id = $1 AND machine_id = $2 AND agent_id = ANY($3) AND status IN ${OPEN}`, [workspaceId, machineId, cut.map((row) => row.id)]);
      const detail: TeamMachineDependents = { agents: cut.map((row) => ({ id: row.id, name: row.name, ownerName: row.owner_name })), runs: runs.rows[0].n };
      throw new Refusal(409, "machine_has_dependents", "closing this stops agents of others", detail);
    }
    if (access.mode === "private") await unit.db.query("DELETE FROM machine_shares WHERE workspace_id = $1 AND machine_id = $2", [workspaceId, machineId]);
    else {
      await unit.db.query(
        "INSERT INTO machine_shares (workspace_id, machine_id, mode, user_ids) VALUES ($1, $2, $3, $4) ON CONFLICT (workspace_id, machine_id) DO UPDATE SET mode = $3, user_ids = $4",
        [workspaceId, machineId, access.mode, people],
      );
    }
    await closeOff(unit, workspaceId, tell);
    await unit.emit(workspaceId, "machine.changed", { machineId }, { staff: true });
    unit.after(() => {
      for (const row of there.rows) if (!row.builder) tell.agentChanged?.(row.id);
    });
    return access;
  });
}

export async function asksModels(db: pg.Pool, workspaceId: string, machineId: string, userId: string, harness: string): Promise<void> {
  const found = await db.query(
    `SELECT 1 FROM machines m WHERE m.id = $1 AND m.removed_at IS NULL AND ${usesMachine("$2", "$1", "$3")} AND m.harnesses::jsonb @> $4::jsonb`,
    [machineId, userId, workspaceId, JSON.stringify([{ id: harness }])],
  );
  if (found.rowCount === 0) throw notFound();
}
