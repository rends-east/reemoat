import type { DatabaseSync } from "node:sqlite";
import { newId } from "./keys.js";
import { writeVisibility } from "./visibility.js";

export const MACHINE_LABEL = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export const MACHINE_LABEL_RESERVED = /^m_(?:[0-9a-f]{8}|[0-9a-f]{16})$/;

export const MACHINE_LABEL_HELP =
  "name may contain letters, digits, and . _ - only, and must start with a letter or digit";

export const MACHINE_LABEL_RESERVED_HELP = "name may not be spelled like a machine id (m_ followed by hex digits)";

export function labelIsWellFormed(label: string): boolean {
  return MACHINE_LABEL.test(label) && !MACHINE_LABEL_RESERVED.test(label);
}

export const MAX_MACHINES_PER_USER = 50;

export function qualifiedName(label: string, machineId: string): string {
  return `${label}-${machineId.replace(/^m_/, "")}`;
}

export interface OwnedMachine {
  id: string;
  label: string;
  userId: string;
}

export function ownerOf(db: DatabaseSync, machineId: string): OwnedMachine | null {
  const row = db.prepare("SELECT machine_id, user_id, label FROM machine_owners WHERE machine_id = ?").get(machineId);
  if (!row) return null;
  return { id: String(row["machine_id"]), label: String(row["label"]), userId: String(row["user_id"]) };
}

export function resolveMachineRef(db: DatabaseSync, userId: string, ref: string): string | null {
  const byId = db.prepare("SELECT id FROM machines WHERE id = ?").get(ref);
  if (byId) return String(byId["id"]);

  const owned = db
    .prepare("SELECT machine_id FROM machine_owners WHERE user_id = ? AND label = ?")
    .get(userId, ref);
  if (owned) return String(owned["machine_id"]);

  const byName = db.prepare("SELECT id FROM machines WHERE name = ?").get(ref);
  return byName ? String(byName["id"]) : null;
}

export function labelOrName(label: unknown, rowName: string): string {
  return label === null || label === undefined ? rowName : String(label);
}

export type CreateRefusal = "label_taken" | "too_many";

export function isUniqueViolation(error: unknown): boolean {
  return String(error).includes("UNIQUE");
}

export function releaseOwner(db: DatabaseSync, machineId: string): number {
  return Number(db.prepare("DELETE FROM machine_owners WHERE machine_id = ?").run(machineId).changes);
}

export function nameVisibleTo(db: DatabaseSync, userId: string, label: string, exceptMachineId?: string): boolean {
  const rows = db
    .prepare(
      "SELECT m.id, m.name, o.label FROM grants g " +
        "JOIN machines m ON m.id = g.machine_id " +
        "LEFT JOIN machine_owners o ON o.machine_id = m.id AND o.user_id = g.user_id " +
        "WHERE g.user_id = ? AND m.revoked_at IS NULL",
    )
    .all(userId);
  return rows.some((row) => {
    if (exceptMachineId !== undefined && String(row["id"]) === exceptMachineId) return false;
    const shown = labelOrName(row["label"], String(row["name"]));
    return shown.toLowerCase() === label.toLowerCase();
  });
}

export function nameVisibleToGrantees(db: DatabaseSync, machineId: string, name: string): boolean {
  const owner = ownerOf(db, machineId);
  const grantees = db.prepare("SELECT user_id FROM grants WHERE machine_id = ?").all(machineId);
  return grantees.some((row) => {
    const userId = String(row["user_id"]);
    if (owner !== null && userId === owner.userId) return false;
    return nameVisibleTo(db, userId, name, machineId);
  });
}

export function createOwnedMachine(
  db: DatabaseSync,
  userId: string,
  label: string,
  scopes: readonly string[],
  limit: number,
  now = Date.now(),
  only: string | null = null,
): { id: string; name: string } | { error: CreateRefusal } {
  const owned = Number(
    db.prepare("SELECT COUNT(*) AS n FROM machine_owners WHERE user_id = ?").get(userId)?.["n"] ?? 0,
  );
  if (owned >= Math.min(limit, MAX_MACHINES_PER_USER)) return { error: "too_many" };

  const id = newId("m");
  const name = qualifiedName(label, id);

  db.exec("BEGIN");
  try {
    db.prepare("INSERT INTO machines (id, name, created_at) VALUES (?, ?, ?)").run(id, name, now);
    db.prepare("INSERT INTO machine_owners (machine_id, user_id, label, created_at) VALUES (?, ?, ?, ?)").run(
      id,
      userId,
      label,
      now,
    );
    db.prepare("INSERT INTO grants (user_id, machine_id, scopes, created_at) VALUES (?, ?, ?, ?)").run(
      userId,
      id,
      scopes.join(" "),
      now,
    );
    if (only !== null) writeVisibility(db, id, { mode: "listed", devices: [only], agents: null }, now);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    if (isUniqueViolation(error)) return { error: "label_taken" };
    throw error;
  }

  return { id, name };
}

export function relabelMachine(
  db: DatabaseSync,
  machineId: string,
  userId: string,
  label: string,
): { error: CreateRefusal } | null {
  try {
    db.prepare("UPDATE machine_owners SET label = ? WHERE machine_id = ? AND user_id = ?").run(
      label,
      machineId,
      userId,
    );
  } catch (error) {
    if (isUniqueViolation(error)) return { error: "label_taken" };
    throw error;
  }
  return null;
}
