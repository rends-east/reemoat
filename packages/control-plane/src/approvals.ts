import type { DatabaseSync } from "node:sqlite";
import { readDevicePublicKey, startsApproved } from "./devices.js";
import { machineKeyFor } from "./machinekeys.js";
import { accountMessaging, isolatedMachineIds, messagingOffMachineIds } from "./permissions.js";
import { visibilityOf } from "./visibility.js";

// An owner's app says which other keys are theirs (Q1.668). This service keeps that word and hands it on: it can make none,
// only the machine it was made for can check one, and letting a key in is that machine's alone.

/** Mirrors MAX_VOUCHES and VOUCH_TTL_MS in packages/protocol, which this package may not import; relaycheck compares them. */
export const MAX_APPROVALS_OFFERED = 8;
export const APPROVAL_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const APPROVAL_SKEW_MS = 24 * 60 * 60 * 1000;

/** One request's worth: past every machine an account may hold. */
export const MAX_APPROVALS_PER_WRITE = 256;

export interface ApprovalInput {
  machine: string;
  machineKey: string;
  at: number;
  mac: string;
}

export interface Waiting {
  ref: string;
  /** A machine asks for its agents: they message the ones on the owner's other machines. */
  kind: "device" | "key" | "machine";
  name: string;
  platform: string | null;
  publicKey: string;
  since: number;
}

/**
 * Null where there is nobody to answer about: no device, or a key that is bound to nothing. A device left waiting with nobody to ask,
 * every approved one retired, is taken as the first; written down, so the next to sign in does not take its place.
 */
export function isApproved(db: DatabaseSync, caller: { userId: string; apiKeyId: string | null; deviceId: string | null }): boolean | null {
  if (caller.apiKeyId !== null) {
    const row = db.prepare("SELECT approved FROM api_keys WHERE id = ? AND public_key IS NOT NULL").get(caller.apiKeyId);
    return row === undefined ? null : Number(row["approved"]) === 1;
  }
  if (caller.deviceId === null) return null;
  const row = db.prepare("SELECT approved FROM devices WHERE id = ? AND user_id = ? AND public_key IS NOT NULL AND revoked_at IS NULL").get(caller.deviceId, caller.userId);
  if (row === undefined) return null;
  if (Number(row["approved"]) === 1) return true;
  if (!startsApproved(db, caller.userId, caller.deviceId)) return false;
  db.prepare("UPDATE devices SET approved = 1 WHERE id = ?").run(caller.deviceId);
  return true;
}

/** Machines whose agents nobody has spoken for to any other: a planted one would message them on the server's word alone. */
function machinesWaiting(db: DatabaseSync, userId: string): Waiting[] {
  if (!accountMessaging(db, userId).on) return [];
  const quiet = new Set([...messagingOffMachineIds(db, userId), ...isolatedMachineIds(db, userId)]);
  const rows = db
    .prepare(
      "SELECT o.machine_id, o.label, m.machine_key, COALESCE(m.enrolled_at, o.created_at) AS since FROM machine_owners o " +
        "JOIN machines m ON m.id = o.machine_id WHERE o.user_id = ? AND m.enrolled_at IS NOT NULL AND m.revoked_at IS NULL AND m.machine_key IS NOT NULL",
    )
    .all(userId)
    .filter((row) => !quiet.has(String(row["machine_id"])));
  const spokenFor = db.prepare("SELECT 1 FROM approvals WHERE ref = ? AND user_id = ? AND asker_key = ? LIMIT 1");
  return rows
    // With no other machine that takes messages there is nothing to be let in to.
    .filter((row) => rows.some((other) => other["machine_id"] !== row["machine_id"] && visibilityOf(db, String(other["machine_id"])).agents))
    .filter((row) => spokenFor.get(String(row["machine_id"]), userId, String(row["machine_key"])) === undefined)
    .map((row): Waiting => ({
      ref: String(row["machine_id"]),
      kind: "machine",
      name: String(row["label"]),
      platform: null,
      publicKey: String(row["machine_key"]),
      since: Number(row["since"]),
    }));
}

/** What somebody has yet to say is theirs. Without a key there is nothing to approve, and nothing it could open. */
export function waitingFor(db: DatabaseSync, userId: string): Waiting[] {
  const devices = db
    .prepare(
      "SELECT id, name, platform, public_key, COALESCE(key_set_at, created_at) AS since FROM devices " +
        "WHERE user_id = ? AND approved = 0 AND public_key IS NOT NULL AND revoked_at IS NULL",
    )
    .all(userId)
    .map((row): Waiting => ({ ref: String(row["id"]), kind: "device", name: String(row["name"]), platform: String(row["platform"]), publicKey: String(row["public_key"]), since: Number(row["since"]) }));
  const keys = db
    .prepare(
      "SELECT id, prefix, public_key, COALESCE(key_set_at, created_at) AS since FROM api_keys " +
        "WHERE user_id = ? AND approved = 0 AND public_key IS NOT NULL AND revoked_at IS NULL",
    )
    .all(userId)
    .map((row): Waiting => ({ ref: String(row["id"]), kind: "key", name: String(row["prefix"]), platform: null, publicKey: String(row["public_key"]), since: Number(row["since"]) }));
  return [...devices, ...keys, ...machinesWaiting(db, userId)].sort((a, b) => a.since - b.since || (a.ref < b.ref ? -1 : 1));
}

/** The key a ref dials with now: a device's, an API key's, or a machine the account owns, whose agents dial with the machine's. */
export function keyOfRef(db: DatabaseSync, userId: string, ref: string): string | null {
  const device = db.prepare("SELECT public_key FROM devices WHERE id = ? AND user_id = ? AND revoked_at IS NULL").get(ref, userId);
  const key = db.prepare("SELECT public_key FROM api_keys WHERE id = ? AND user_id = ? AND revoked_at IS NULL").get(ref, userId);
  const held = device ?? key;
  if (held !== undefined) return held["public_key"] === null ? null : String(held["public_key"]);
  const owned = db.prepare("SELECT 1 FROM machine_owners WHERE machine_id = ? AND user_id = ?").get(ref, userId);
  return owned === undefined ? null : machineKeyFor(db, ref);
}

export function readApprovals(value: unknown, now = Date.now()): ApprovalInput[] | null {
  if (!Array.isArray(value) || value.length > MAX_APPROVALS_PER_WRITE) return null;
  const out: ApprovalInput[] = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null) return null;
    const { machine, at, ...rest } = entry as Record<string, unknown>;
    const machineKey = readDevicePublicKey(rest["machineKey"]);
    const mac = readDevicePublicKey(rest["mac"]);
    if (typeof machine !== "string" || machineKey === null || mac === null) return null;
    if (typeof at !== "number" || !Number.isSafeInteger(at) || at <= 0 || at > now + APPROVAL_SKEW_MS) return null;
    out.push({ machine, machineKey, at, mac });
  }
  return out;
}

/** Everything one device says of one key, in one write. A machine the account cannot reach is left out rather than refusing the rest. */
export function keepApprovals(
  db: DatabaseSync,
  userId: string,
  by: string,
  about: { ref: string; publicKey: string },
  entries: readonly ApprovalInput[],
): number {
  const granted = db.prepare("SELECT 1 FROM grants WHERE user_id = ? AND machine_id = ?");
  const insert = db.prepare(
    "INSERT INTO approvals (user_id, ref, asker_key, machine_id, machine_key, by_key, at, mac) VALUES (?, ?, ?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT(ref, machine_id, by_key) DO UPDATE SET user_id = excluded.user_id, asker_key = excluded.asker_key, " +
      "machine_key = excluded.machine_key, at = excluded.at, mac = excluded.mac",
  );
  let kept = 0;
  db.exec("BEGIN");
  try {
    db.prepare("UPDATE devices SET approved = 1 WHERE id = ? AND user_id = ?").run(about.ref, userId);
    db.prepare("UPDATE api_keys SET approved = 1 WHERE id = ? AND user_id = ?").run(about.ref, userId);
    // A device's earlier keys leave with it, or re-keying one would grow this table without an end.
    db.prepare(
      "DELETE FROM approvals WHERE user_id = ? AND by_key NOT IN (SELECT public_key FROM devices WHERE user_id = ? AND public_key IS NOT NULL AND revoked_at IS NULL)",
    ).run(userId, userId);
    for (const entry of entries) {
      if (entry.machine === about.ref || granted.get(userId, entry.machine) === undefined) continue;
      insert.run(userId, about.ref, about.publicKey, entry.machine, entry.machineKey, by, entry.at, entry.mac);
      kept += 1;
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return kept;
}

/** What one key may present to one machine: only what was said of this very key, by a device that is still this account's. */
export function approvalsFor(
  db: DatabaseSync,
  userId: string,
  asker: { ref: string; publicKey: string },
  machineId: string,
  now = Date.now(),
): { by: string; at: number; mac: string }[] {
  return db
    .prepare(
      "SELECT a.by_key, a.at, a.mac FROM approvals a WHERE a.user_id = ? AND a.ref = ? AND a.asker_key = ? AND a.machine_id = ? AND a.at > ? " +
        "AND EXISTS (SELECT 1 FROM devices d WHERE d.user_id = a.user_id AND d.public_key = a.by_key AND d.revoked_at IS NULL) " +
        "ORDER BY a.at DESC, a.by_key ASC LIMIT ?",
    )
    .all(userId, asker.ref, asker.publicKey, machineId, now - APPROVAL_TTL_MS, MAX_APPROVALS_OFFERED)
    .map((row) => ({ by: String(row["by_key"]), at: Number(row["at"]), mac: String(row["mac"]) }));
}

/** What this device has already said, so its app writes only what is missing or going stale. */
export function approvalsBy(db: DatabaseSync, userId: string, by: string): { ref: string; publicKey: string; machine: string; machineKey: string; at: number }[] {
  return db
    .prepare("SELECT ref, asker_key, machine_id, machine_key, at FROM approvals WHERE user_id = ? AND by_key = ? ORDER BY ref ASC, machine_id ASC")
    .all(userId, by)
    .map((row) => ({
      ref: String(row["ref"]),
      publicKey: String(row["asker_key"]),
      machine: String(row["machine_id"]),
      machineKey: String(row["machine_key"]),
      at: Number(row["at"]),
    }));
}

export function pruneApprovals(db: DatabaseSync, now = Date.now()): void {
  db.prepare("DELETE FROM approvals WHERE at <= ?").run(now - APPROVAL_TTL_MS);
  db.exec("DELETE FROM approvals WHERE user_id NOT IN (SELECT id FROM users) OR machine_id NOT IN (SELECT id FROM machines)");
}
