import type { DatabaseSync } from "node:sqlite";

// Trust on first use: pin the first key, accept the same one, refuse a different one. Only re-enrollment replaces it.

const MAX_MACHINE_KEY_CHARS = 43;

// Strict alphabet: base64url decoding skips unknown characters.
export function parseMachineKey(text: unknown): string | null {
  if (typeof text !== "string") return null;
  const value = text.trim();
  if (value.length !== MAX_MACHINE_KEY_CHARS) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  return value;
}

export function machineKeyFor(db: DatabaseSync, machineId: string): string | null {
  const row = db.prepare("SELECT machine_key FROM machines WHERE id = ?").get(machineId);
  if (!row) return null;
  return row["machine_key"] == null ? null : String(row["machine_key"]);
}

export function setMachineKey(db: DatabaseSync, machineId: string, announced: string, now = Date.now()): void {
  db.prepare("UPDATE machines SET machine_key = ?, machine_key_set_at = ? WHERE id = ?").run(announced, now, machineId);
}
