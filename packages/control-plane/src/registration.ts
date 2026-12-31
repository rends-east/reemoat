import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { hashCredential, newId, newRegistrationToken } from "./keys.js";
import { foldEmail } from "./mail/address.js";

export const REGISTRATION_TTL_MS = 24 * 60 * 60 * 1000;

export type RegistrationBurnReason = "superseded" | "name_taken" | "email_taken";

export interface PendingRow {
  id: string;
  name: string;
  email: string;
  emailFolded: string;
  passwordHash: string;
  claimHash: string | null;
}

export function foldName(raw: string): string {
  return raw.trim().toLowerCase();
}

export function nameTaken(db: DatabaseSync, name: string, now = Date.now()): boolean {
  const folded = foldName(name);
  const user = db.prepare("SELECT 1 AS hit FROM users WHERE lower(name) = ?").get(folded);
  if (user !== undefined) return true;
  const pending = db
    .prepare(
      "SELECT 1 AS hit FROM pending_registrations WHERE name_folded = ? AND used_at IS NULL AND expires_at > ?",
    )
    .get(folded, now);
  return pending !== undefined;
}

export function nameTakenByAnother(
  db: DatabaseSync,
  name: string,
  emailFolded: string | null,
  now = Date.now(),
): boolean {
  const folded = foldName(name);
  if (db.prepare("SELECT 1 AS hit FROM users WHERE lower(name) = ?").get(folded) !== undefined) return true;
  const held = db
    .prepare(
      "SELECT 1 AS hit FROM pending_registrations " +
        "WHERE name_folded = ? AND used_at IS NULL AND expires_at > ? AND email_folded IS NOT ?",
    )
    .get(folded, now, emailFolded);
  return held !== undefined;
}

const COLUMNS = "id, name, email, email_folded, password_hash, claim_hash";

export function readRegistration(db: DatabaseSync, token: string, now = Date.now()): PendingRow | null {
  const row = db
    .prepare(`SELECT ${COLUMNS} FROM pending_registrations WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?`)
    .get(hashCredential(token), now);
  return row === undefined ? null : rowOf(row);
}

export function otherSpellingWaiting(db: DatabaseSync, name: string, emailFolded: string, now = Date.now()): boolean {
  return (
    db
      .prepare("SELECT 1 AS hit FROM pending_registrations WHERE email_folded = ? AND name_folded = ? AND name != ? AND used_at IS NULL AND expires_at > ?")
      .get(emailFolded, foldName(name), name, now) !== undefined
  );
}

export function endRegistrations(db: DatabaseSync, emailFolded: string, now = Date.now()): void {
  db.prepare("UPDATE pending_registrations SET used_at = ?, used_from = 'superseded' WHERE email_folded = ? AND used_at IS NULL").run(now, emailFolded);
}

function rowOf(row: Record<string, unknown>): PendingRow {
  return {
    id: String(row["id"]),
    name: String(row["name"]),
    email: String(row["email"]),
    emailFolded: String(row["email_folded"]),
    passwordHash: String(row["password_hash"]),
    claimHash: row["claim_hash"] === null ? null : String(row["claim_hash"]),
  };
}

export interface MintedRegistration {
  token: string;
  claim: string;
  expiresAt: number;
}

export function mintRegistration(
  db: DatabaseSync,
  input: { name: string; email: string; passwordHash: string },
  ttlMs = REGISTRATION_TTL_MS,
  now = Date.now(),
): MintedRegistration {
  const minted = newRegistrationToken();
  const claim = randomBytes(32).toString("base64url");
  const expiresAt = now + ttlMs;
  db.prepare(
    "INSERT INTO pending_registrations " +
      "(id, token_hash, name, name_folded, email, email_folded, password_hash, claim_hash, created_at, expires_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
  ).run(
    newId("pr"),
    minted.hash,
    input.name,
    foldName(input.name),
    input.email,
    foldEmail(input.email),
    input.passwordHash,
    hashCredential(claim),
    now,
    expiresAt,
  );
  return { token: minted.token, claim, expiresAt };
}

export function claimRegistration(
  db: DatabaseSync,
  token: string,
  from: string,
  now = Date.now(),
): PendingRow | null {
  const hash = hashCredential(token);
  const claimed = db
    .prepare(
      "UPDATE pending_registrations SET used_at = ?, used_from = ? " +
        "WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?",
    )
    .run(now, from, hash, now);
  if (Number(claimed.changes) !== 1) return null;

  const row = db
    .prepare(`SELECT ${COLUMNS} FROM pending_registrations WHERE token_hash = ?`)
    .get(hash);
  return row === undefined ? null : rowOf(row);
}

export function burnRegistration(
  db: DatabaseSync,
  id: string,
  reason: RegistrationBurnReason,
  now = Date.now(),
): void {
  db.prepare("UPDATE pending_registrations SET used_at = ?, used_from = ? WHERE id = ?").run(now, reason, id);
}

export function pruneRegistrations(db: DatabaseSync, now = Date.now()): number {
  const changed = db.prepare("DELETE FROM pending_registrations WHERE expires_at < ?").run(now - REGISTRATION_TTL_MS);
  return Number(changed.changes);
}
