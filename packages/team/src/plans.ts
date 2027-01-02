import type { TeamPlan } from "@reemoat/protocol";
import type pg from "pg";
import { transaction } from "./db.js";
import { lockWorkspaces, type Feed } from "./feed.js";
import { cleanJson, Refusal } from "./refusal.js";
import { guest, requireSight } from "./sight.js";

const AHEAD_MS = 5 * 60_000;

export type Plan = TeamPlan & { machineId: string };

export async function toldPlans(feed: Feed, machineId: string, snapshots: TeamPlan[]): Promise<void> {
  if (snapshots.length === 0) return;
  await feed.write(async (unit) => {
    const here = await unit.db.query("SELECT DISTINCT workspace_id FROM agents WHERE machine_id = $1 AND NOT archived AND NOT builder", [machineId]);
    const owned = await unit.db.query("SELECT m.workspace_id, h.owner_id FROM members m JOIN machines h ON h.owner_id = m.user_id WHERE h.id = $1 AND m.role <> 'guest'", [machineId]);
    const shared = new Set(here.rows.map((row) => row.workspace_id as string));
    const alone = owned.rows.filter((row) => !shared.has(row.workspace_id));
    await lockWorkspaces(unit.db, [...shared, ...alone.map((row) => row.workspace_id as string)]);
    let written = 0;
    for (const one of snapshots) {
      const held = cleanJson(one) as TeamPlan;
      if (held.observedAt > unit.now() + AHEAD_MS) held.observedAt = unit.now();
      const done = await unit.db.query(
        "INSERT INTO machine_plans (machine_id, harness, observed_at, snapshot) VALUES ($1, $2, $3, $4) " +
          "ON CONFLICT (machine_id, harness) DO UPDATE SET observed_at = $3, snapshot = $4 WHERE machine_plans.observed_at <= $3",
        [machineId, held.harness, held.observedAt, JSON.stringify(held)],
      );
      written += done.rowCount ?? 0;
    }
    if (written === 0) return;
    for (const workspaceId of shared) await unit.emit(workspaceId, "plan.changed", { machineId }, { staff: true });
    for (const row of alone) await unit.emitTo(row.workspace_id, "plan.changed", { machineId }, [row.owner_id], {});
  });
}

export async function listPlans(pool: pg.Pool, workspaceId: string, userId: string): Promise<Plan[]> {
  return transaction(pool, async (db) => {
    if (guest(await requireSight(db, workspaceId, userId))) throw new Refusal(403, "forbidden", "your role does not allow this");
    const { rows } = await db.query(
      "SELECT p.machine_id, p.snapshot FROM machine_plans p JOIN machines m ON m.id = p.machine_id " +
        "WHERE m.removed_at IS NULL AND (m.owner_id = $2 OR (m.id IN (SELECT machine_id FROM agents WHERE workspace_id = $1 AND owner_id = m.owner_id AND NOT archived AND NOT builder) " +
        "AND NOT EXISTS (SELECT 1 FROM machine_shares s WHERE s.workspace_id = $1 AND s.machine_id = m.id AND (s.mode = 'everyone' OR $2 = ANY(s.user_ids))))) ORDER BY m.name, m.id, p.harness",
      [workspaceId, userId],
    );
    return rows.map((row) => ({ machineId: row.machine_id as string, ...(row.snapshot as TeamPlan) }));
  });
}

export async function limitResets(db: pg.PoolClient, machineId: string, harness: string, now: number): Promise<number | null> {
  const found = (await db.query("SELECT snapshot FROM machine_plans WHERE machine_id = $1 AND harness = $2", [machineId, harness])).rows[0];
  const windows = (found?.snapshot as TeamPlan | undefined)?.windows ?? [];
  const times = windows.filter((one) => one.status === "rejected" || (one.usedPercent ?? 0) >= 100).map((one) => one.resetsAt ?? 0).filter((at) => at > now);
  return times.length === 0 ? null : Math.max(...times);
}
