import type { JsonWebKey } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { hashCredential, newId } from "./keys.js";
import { foldRecoveryCode, newRecoveryCodes } from "./totp.js";

export const MAX_PASSKEYS = 20;

export interface Passkey {
  id: string;
  userId: string;
  credentialId: string;
  publicKey: JsonWebKey;
  algorithm: number;
  counter: number;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
}

const rowOf = (row: Record<string, unknown>): Passkey => ({
  id: String(row["id"]),
  userId: String(row["user_id"]),
  credentialId: String(row["credential_id"]),
  publicKey: JSON.parse(String(row["public_key"])) as JsonWebKey,
  algorithm: Number(row["algorithm"]),
  counter: Number(row["counter"]),
  name: String(row["name"]),
  createdAt: Number(row["created_at"]),
  lastUsedAt: row["last_used_at"] === null ? null : Number(row["last_used_at"]),
});

export function passkeysOf(db: DatabaseSync, userId: string): Passkey[] {
  return db.prepare("SELECT * FROM user_passkeys WHERE user_id = ? ORDER BY created_at, id").all(userId).map(rowOf);
}

export function passkeyByCredential(db: DatabaseSync, credentialId: string): Passkey | null {
  const row = db.prepare("SELECT * FROM user_passkeys WHERE credential_id = ?").get(credentialId);
  return row === undefined ? null : rowOf(row);
}

export function addPasskey(
  db: DatabaseSync,
  userId: string,
  one: { credentialId: string; publicKey: JsonWebKey; algorithm: number; counter: number; name: string },
  now = Date.now(),
): string {
  const id = newId("pk");
  db.prepare("INSERT INTO user_passkeys (id, user_id, credential_id, public_key, algorithm, counter, name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
    id, userId, one.credentialId, JSON.stringify(one.publicKey), one.algorithm, one.counter, one.name, now,
  );
  return id;
}

export function usedPasskey(db: DatabaseSync, id: string, counter: number, now = Date.now()): void {
  db.prepare("UPDATE user_passkeys SET counter = ?, last_used_at = ? WHERE id = ?").run(counter, now, id);
}

export function totpOf(db: DatabaseSync, userId: string): { sealed: string; lastStep: number; createdAt: number } | null {
  const row = db.prepare("SELECT sealed, last_step, created_at FROM user_totp WHERE user_id = ?").get(userId);
  return row === undefined ? null : { sealed: String(row["sealed"]), lastStep: Number(row["last_step"]), createdAt: Number(row["created_at"]) };
}

export function keepTotp(db: DatabaseSync, userId: string, sealed: string, step: number, now = Date.now()): void {
  db.prepare(
    "INSERT INTO user_totp (user_id, sealed, last_step, created_at) VALUES (?, ?, ?, ?) " +
      "ON CONFLICT(user_id) DO UPDATE SET sealed = excluded.sealed, last_step = excluded.last_step, created_at = excluded.created_at",
  ).run(userId, sealed, step, now);
}

/** False where another request spent this step first. */
export function spendTotpStep(db: DatabaseSync, userId: string, step: number): boolean {
  return Number(db.prepare("UPDATE user_totp SET last_step = ? WHERE user_id = ? AND last_step < ?").run(step, userId, step).changes) === 1;
}

/** On once there is one method: a confirmed app for codes, or a passkey. */
export function secondFactorOn(db: DatabaseSync, userId: string): boolean {
  return totpOf(db, userId) !== null || db.prepare("SELECT 1 FROM user_passkeys WHERE user_id = ? LIMIT 1").get(userId) !== undefined;
}

export function recoveryLeft(db: DatabaseSync, userId: string): number {
  return Number(db.prepare("SELECT COUNT(*) AS n FROM user_recovery_codes WHERE user_id = ? AND used_at IS NULL").get(userId)?.["n"] ?? 0);
}

/** Replaces every code. The plain values exist only in what this returns. */
export function mintRecoveryCodes(db: DatabaseSync, userId: string): string[] {
  const codes = newRecoveryCodes();
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM user_recovery_codes WHERE user_id = ?").run(userId);
    const insert = db.prepare("INSERT INTO user_recovery_codes (user_id, code_hash) VALUES (?, ?)");
    for (const code of codes) insert.run(userId, hashCredential(foldRecoveryCode(code)));
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return codes;
}

export function spendRecoveryCode(db: DatabaseSync, userId: string, code: string, now = Date.now()): boolean {
  return Number(
    db.prepare("UPDATE user_recovery_codes SET used_at = ? WHERE user_id = ? AND code_hash = ? AND used_at IS NULL").run(now, userId, hashCredential(foldRecoveryCode(code))).changes,
  ) === 1;
}

/** Every method and code. Passkeys go too: one is a second factor, so leaving it would leave the factor on. */
export function removeSecondFactor(db: DatabaseSync, userId: string): void {
  db.prepare("DELETE FROM user_totp WHERE user_id = ?").run(userId);
  db.prepare("DELETE FROM user_passkeys WHERE user_id = ?").run(userId);
  db.prepare("DELETE FROM user_recovery_codes WHERE user_id = ?").run(userId);
}

export function googleLinkOf(db: DatabaseSync, userId: string): { sub: string; email: string | null } | null {
  const row = db.prepare("SELECT sub, email FROM google_links WHERE user_id = ?").get(userId);
  return row === undefined ? null : { sub: String(row["sub"]), email: row["email"] === null ? null : String(row["email"]) };
}

export function googleOwner(db: DatabaseSync, sub: string): string | null {
  const row = db.prepare("SELECT user_id FROM google_links WHERE sub = ?").get(sub);
  return row === undefined ? null : String(row["user_id"]);
}

export function linkGoogle(db: DatabaseSync, userId: string, sub: string, email: string | null, now = Date.now()): void {
  db.prepare(
    "INSERT INTO google_links (user_id, sub, email, linked_at) VALUES (?, ?, ?, ?) " +
      "ON CONFLICT(user_id) DO UPDATE SET sub = excluded.sub, email = excluded.email, linked_at = excluded.linked_at",
  ).run(userId, sub, email, now);
}

export const PICTURE_MAX_BYTES = 1024 * 1024;

/** The type by the bytes, never by what the request called them. */
export function pictureType(bytes: Buffer): "image/png" | "image/jpeg" | "image/webp" | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length > 12 && bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

export function pictureVersion(db: DatabaseSync, userId: string): number | null {
  const row = db.prepare("SELECT version FROM user_pictures WHERE user_id = ?").get(userId);
  return row === undefined ? null : Number(row["version"]);
}

/** Every per-account row these tables hold; foreign_keys is off, so removeUser calls this. */
export function deleteAccessState(db: DatabaseSync, userId: string): void {
  removeSecondFactor(db, userId);
  for (const table of ["google_links", "user_pictures", "user_name_changes"]) db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(userId);
}
