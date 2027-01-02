import type { DatabaseSync } from "node:sqlite";
import { deviceRevoked } from "./devices.js";
import { credentialMatches, keyPrefix, newId, newSessionToken } from "./keys.js";
import { MAX_ADDRESS_CHARS } from "./net.js";

export const SESSION_IDLE_MS = 180 * 24 * 60 * 60 * 1000;

export const LAST_SEEN_WRITE_INTERVAL_MS = 15 * 60 * 1000;

export const MAX_SESSIONS_PER_USER = 10;

interface AuthStatements {
  byPrefix: ReturnType<DatabaseSync["prepare"]>;
  touch: ReturnType<DatabaseSync["prepare"]>;
}

const authStatements = new WeakMap<DatabaseSync, AuthStatements>();

function statements(db: DatabaseSync): AuthStatements {
  let held = authStatements.get(db);
  if (held === undefined) {
    held = {
      byPrefix: db.prepare(
        "SELECT id, user_id, token_hash, revoked_at, expires_at, last_seen_at, device_id FROM user_sessions WHERE prefix = ?",
      ),
      touch: db.prepare("UPDATE user_sessions SET last_seen_at = ?, expires_at = ? WHERE id = ? AND last_seen_at < ?"),
    };
    authStatements.set(db, held);
  }
  return held;
}

const MAX_USER_AGENT_CHARS = 256;

export interface SessionRow {
  id: string;
  createdAt: number;
  expiresAt: number;
  lastSeenAt: number;
  ip: string | null;
  userAgent: string | null;
  deviceId: string | null;
  deviceName: string | null;
}

export interface SessionOrigin {
  ip: string | null;
  userAgent: string | null;
}

export interface MintedSession {
  token: string;
  id: string;
  expiresAt: number;
}

export function mintSession(
  db: DatabaseSync,
  userId: string,
  origin: SessionOrigin,
  deviceId: string | null,
  now = Date.now(),
): MintedSession {
  const minted = newSessionToken();
  const id = newId("s");
  const expiresAt = now + SESSION_IDLE_MS;

  db.exec("BEGIN");
  try {
    const live = db
      .prepare(
        "SELECT id FROM user_sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? " +
          "ORDER BY created_at DESC",
      )
      .all(userId, now);
    for (const row of live.slice(MAX_SESSIONS_PER_USER - 1)) {
      db.prepare("UPDATE user_sessions SET revoked_at = ? WHERE id = ?").run(now, String(row["id"]));
    }
    db.prepare(
      "INSERT INTO user_sessions (id, user_id, prefix, token_hash, created_at, expires_at, last_seen_at, device_id) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(id, userId, minted.prefix, minted.hash, now, expiresAt, now, deviceId);
    db.prepare("INSERT INTO user_session_origins (session_id, ip, user_agent) VALUES (?, ?, ?)").run(
      id,
      clamp(origin.ip, MAX_ADDRESS_CHARS),
      clamp(origin.userAgent, MAX_USER_AGENT_CHARS),
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  return { token: minted.token, id, expiresAt };
}

function clamp(value: string | null, max: number): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed.slice(0, max);
}

export type SessionRefusal = "unknown" | "revoked" | "expired" | "device_revoked";

export interface ResolvedSession {
  id: string;
  userId: string;
  deviceId: string | null;
}

export function resolveSession(
  db: DatabaseSync,
  presented: string,
  now = Date.now(),
): { ok: true; session: ResolvedSession } | { ok: false; reason: SessionRefusal } {
  const token = presented.trim();
  if (token.length === 0) return { ok: false, reason: "unknown" };

  const rows = statements(db).byPrefix.all(keyPrefix(token));

  for (const row of rows) {
    if (!credentialMatches(token, String(row["token_hash"]))) continue;
    const deviceId = row["device_id"] === null || row["device_id"] === undefined ? null : String(row["device_id"]);
    if (deviceId !== null && deviceRevoked(db, deviceId)) {
      return { ok: false, reason: "device_revoked" };
    }
    if (row["revoked_at"] !== null) return { ok: false, reason: "revoked" };
    if (Number(row["expires_at"]) <= now) return { ok: false, reason: "expired" };
    if (now - Number(row["last_seen_at"]) > SESSION_IDLE_MS) return { ok: false, reason: "expired" };
    return { ok: true, session: { id: String(row["id"]), userId: String(row["user_id"]), deviceId } };
  }
  return { ok: false, reason: "unknown" };
}

export function touchSession(db: DatabaseSync, sessionId: string, now = Date.now()): void {
  try {
    statements(db).touch.run(now, now + SESSION_IDLE_MS, sessionId, now - LAST_SEEN_WRITE_INTERVAL_MS);
  } catch {}
}

export function revokeSession(db: DatabaseSync, sessionId: string, now = Date.now()): boolean {
  const changed = db
    .prepare("UPDATE user_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL")
    .run(now, sessionId);
  return changed.changes === 1;
}

export function revokeAllSessions(
  db: DatabaseSync,
  userId: string,
  exceptId: string | null,
  now = Date.now(),
): number {
  const changed =
    exceptId === null
      ? db
          .prepare("UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL")
          .run(now, userId)
      : db
          .prepare("UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND id != ?")
          .run(now, userId, exceptId);
  return Number(changed.changes);
}

export function listSessions(db: DatabaseSync, userId: string, now = Date.now()): SessionRow[] {
  const rows = db
    .prepare(
      "SELECT s.id, s.created_at, s.expires_at, s.last_seen_at, o.ip, o.user_agent, " +
        "s.device_id, d.name AS device_name FROM user_sessions s " +
        "LEFT JOIN user_session_origins o ON o.session_id = s.id " +
        "LEFT JOIN devices d ON d.id = s.device_id " +
        "WHERE s.user_id = ? AND s.revoked_at IS NULL AND s.expires_at > ? ORDER BY s.created_at DESC",
    )
    .all(userId, now);
  return rows
    .map((row) => ({
      id: String(row["id"]),
      createdAt: Number(row["created_at"]),
      expiresAt: Number(row["expires_at"]),
      lastSeenAt: Number(row["last_seen_at"]),
      ip: row["ip"] === null || row["ip"] === undefined ? null : String(row["ip"]),
      userAgent: row["user_agent"] === null || row["user_agent"] === undefined ? null : String(row["user_agent"]),
      deviceId: row["device_id"] === null || row["device_id"] === undefined ? null : String(row["device_id"]),
      deviceName: row["device_name"] === null || row["device_name"] === undefined ? null : String(row["device_name"]),
    }))
    .filter((row) => now - row.lastSeenAt <= SESSION_IDLE_MS);
}

export const REVOKED_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export function pruneSessions(db: DatabaseSync, now = Date.now()): number {
  const cutoff = now - REVOKED_RETENTION_MS;
  const changed = db
    .prepare("DELETE FROM user_sessions WHERE expires_at <= ? OR (revoked_at IS NOT NULL AND revoked_at <= ?)")
    .run(now, cutoff);
  db.exec("DELETE FROM user_session_origins WHERE session_id NOT IN (SELECT id FROM user_sessions)");
  return Number(changed.changes);
}
