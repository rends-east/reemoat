import type { DatabaseSync } from "node:sqlite";

export type VisibilityMode = "all" | "listed";

export interface Visibility {
  mode: VisibilityMode;
  devices: string[];
  agents: boolean;
}

export const MAX_VISIBLE_DEVICES = 64;

const SHOWN_TO_ALL: Visibility = { mode: "all", devices: [], agents: true };

export function callerRef(caller: { apiKeyId: string | null; deviceId: string | null }): string | null {
  return caller.apiKeyId ?? caller.deviceId;
}

export function visibilityOf(db: DatabaseSync, machineId: string): Visibility {
  const row = db.prepare("SELECT listed, agents FROM machine_visibility WHERE machine_id = ?").get(machineId);
  if (row === undefined) return SHOWN_TO_ALL;
  const listed = Number(row["listed"]) === 1;
  const devices = listed
    ? db
        .prepare("SELECT ref FROM machine_visible_devices WHERE machine_id = ? ORDER BY ref ASC")
        .all(machineId)
        .map((one) => String(one["ref"]))
    : [];
  return { mode: listed ? "listed" : "all", devices, agents: row["agents"] === null ? !listed : Number(row["agents"]) === 1 };
}

export function shownTo(db: DatabaseSync, machineId: string, ref: string | null): boolean {
  const held = visibilityOf(db, machineId);
  return held.mode === "all" || (ref !== null && held.devices.includes(ref));
}

export function ownRefs(db: DatabaseSync, userId: string, refs: readonly string[]): string[] {
  const device = db.prepare("SELECT 1 FROM devices WHERE id = ? AND user_id = ? AND revoked_at IS NULL");
  const key = db.prepare("SELECT 1 FROM api_keys WHERE id = ? AND user_id = ? AND revoked_at IS NULL");
  return [...new Set(refs)].filter((ref) => device.get(ref, userId) !== undefined || key.get(ref, userId) !== undefined);
}

export function writeVisibility(
  db: DatabaseSync,
  machineId: string,
  next: { mode: VisibilityMode; devices: readonly string[]; agents: boolean | null },
  now = Date.now(),
): void {
  db.prepare(
    "INSERT INTO machine_visibility (machine_id, listed, agents, updated_at) VALUES (?, ?, ?, ?) " +
      "ON CONFLICT(machine_id) DO UPDATE SET listed = excluded.listed, agents = excluded.agents, updated_at = excluded.updated_at",
  ).run(machineId, next.mode === "listed" ? 1 : 0, next.agents === null ? null : next.agents ? 1 : 0, now);
  db.prepare("DELETE FROM machine_visible_devices WHERE machine_id = ?").run(machineId);
  if (next.mode === "all") return;
  for (const ref of next.devices) addVisibleDevice(db, machineId, ref);
}

export function addVisibleDevice(db: DatabaseSync, machineId: string, ref: string): void {
  db.prepare("INSERT OR IGNORE INTO machine_visible_devices (machine_id, ref) VALUES (?, ?)").run(machineId, ref);
}

export function agentsChoice(db: DatabaseSync, machineId: string): boolean | null {
  const row = db.prepare("SELECT agents FROM machine_visibility WHERE machine_id = ?").get(machineId);
  return row === undefined || row["agents"] === null ? null : Number(row["agents"]) === 1;
}

export function dropVisibility(db: DatabaseSync, machineId: string): void {
  db.prepare("DELETE FROM machine_visibility WHERE machine_id = ?").run(machineId);
  db.prepare("DELETE FROM machine_visible_devices WHERE machine_id = ?").run(machineId);
}
