import { chmodSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const CP_SCHEMA_VERSION = 1;

const BUSY_TIMEOUT_MS = 250;

export function controlDbPath(value: string | undefined): string | null {
  const raw = (value ?? "").trim();
  if (raw.length === 0) return join(homedir(), ".reemoat", "control-plane.db");
  if (raw === ":memory:") return raw;
  const expanded = raw === "~" ? homedir() : raw.startsWith(`~${sep}`) ? join(homedir(), raw.slice(2)) : raw;
  return isAbsolute(expanded) ? expanded : null;
}

export interface OpenControlStoreOptions {
  path: string;
}

export interface ControlStore {
  db: DatabaseSync;
  close(): void;
}

export function openControlStore(options: OpenControlStoreOptions): ControlStore {
  const inMemory = options.path === ":memory:";
  if (!inMemory) {
    mkdirSync(dirname(options.path), { recursive: true, mode: 0o700 });
  }

  const db = new DatabaseSync(options.path, { timeout: BUSY_TIMEOUT_MS });

  if (!inMemory) {
    try {
      chmodSync(dirname(options.path), 0o700);
    } catch {}
    try {
      chmodSync(options.path, 0o600);
    } catch {}
  }

  applyPragmas(db, inMemory);
  applyControlPlaneSchema(db);

  return {
    db,
    close() {
      try {
        db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
      } catch {}
      try {
        db.close();
      } catch {}
    },
  };
}

function applyPragmas(db: DatabaseSync, inMemory: boolean): void {
  const mode = db.prepare("PRAGMA journal_mode = WAL").get();
  const journal = typeof mode?.["journal_mode"] === "string" ? mode["journal_mode"] : "";
  if (!inMemory && journal.toLowerCase() !== "wal") {
    throw new Error(
      `could not enable WAL journalling (got "${journal}"). ` +
        "A networked or read-only filesystem is the usual cause.",
    );
  }
  db.exec("PRAGMA synchronous = FULL");
  db.exec("PRAGMA foreign_keys = OFF");
}

export function applyControlPlaneSchema(db: DatabaseSync): void {
  db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
  checkSchemaVersion(db);
  migrate(db);
}

function migrate(db: DatabaseSync): void {
  const columnsOf = (pragma: string): Set<string> =>
    new Set(db.prepare(pragma).all().map((column) => String(column["name"])));
  const machines = columnsOf("PRAGMA table_info(machines)");
  const users = columnsOf("PRAGMA table_info(users)");
  const apiKeys = columnsOf("PRAGMA table_info(api_keys)");
  const userSessions = columnsOf("PRAGMA table_info(user_sessions)");
  const machinePermissions = columnsOf("PRAGMA table_info(machine_permissions)");
  const accountPermissions = columnsOf("PRAGMA table_info(account_permissions)");
  const has = (name: string): boolean => machines.has(name);

  addColumn(db, has("daemon_version"), "ALTER TABLE machines ADD COLUMN daemon_version TEXT");
  addColumn(db, has("daemon_protocol"), "ALTER TABLE machines ADD COLUMN daemon_protocol INTEGER");
  addColumn(db, has("daemon_seen_at"), "ALTER TABLE machines ADD COLUMN daemon_seen_at INTEGER");
  addColumn(db, has("daemon_agents"), "ALTER TABLE machines ADD COLUMN daemon_agents TEXT");
  addColumn(db, has("daemon_keyset"), "ALTER TABLE machines ADD COLUMN daemon_keyset INTEGER");
  addColumn(db, has("enrolled_by"), "ALTER TABLE machines ADD COLUMN enrolled_by TEXT");
  const deviceColumns = db.prepare("PRAGMA table_info(devices)").all();
  const hasDevice = (name: string): boolean => deviceColumns.some((column) => column["name"] === name);
  addColumn(db, hasDevice("public_key"), "ALTER TABLE devices ADD COLUMN public_key TEXT");
  addColumn(db, hasDevice("key_set_at"), "ALTER TABLE devices ADD COLUMN key_set_at INTEGER");
  addColumn(db, hasDevice("approved"), "ALTER TABLE devices ADD COLUMN approved INTEGER NOT NULL DEFAULT 1");
  addColumn(db, apiKeys.has("approved"), "ALTER TABLE api_keys ADD COLUMN approved INTEGER NOT NULL DEFAULT 1");
  addColumn(db, has("machine_key"), "ALTER TABLE machines ADD COLUMN machine_key TEXT");
  addColumn(db, has("machine_key_set_at"), "ALTER TABLE machines ADD COLUMN machine_key_set_at INTEGER");
  addColumn(db, users.has("password_changed_at"), "ALTER TABLE users ADD COLUMN password_changed_at INTEGER");
  addColumn(db, apiKeys.has("last_used_at"), "ALTER TABLE api_keys ADD COLUMN last_used_at INTEGER");
  addColumn(db, apiKeys.has("public_key"), "ALTER TABLE api_keys ADD COLUMN public_key TEXT");
  addColumn(db, apiKeys.has("key_set_at"), "ALTER TABLE api_keys ADD COLUMN key_set_at INTEGER");
  addColumn(db, apiKeys.has("name"), "ALTER TABLE api_keys ADD COLUMN name TEXT");
  addColumn(db, apiKeys.has("expires_at"), "ALTER TABLE api_keys ADD COLUMN expires_at INTEGER");
  addColumn(db, apiKeys.has("scopes"), "ALTER TABLE api_keys ADD COLUMN scopes TEXT");
  addColumn(db, apiKeys.has("workspace_id"), "ALTER TABLE api_keys ADD COLUMN workspace_id TEXT");
  addColumn(db, columnsOf("PRAGMA table_info(pending_registrations)").has("claim_hash"), "ALTER TABLE pending_registrations ADD COLUMN claim_hash TEXT");
  addColumn(db, userSessions.has("device_id"), "ALTER TABLE user_sessions ADD COLUMN device_id TEXT");
  addColumn(
    db,
    machinePermissions.has("isolated"),
    "ALTER TABLE machine_permissions ADD COLUMN isolated INTEGER NOT NULL DEFAULT 0",
  );
  addColumn(db, machinePermissions.has("tasks_move_off"), "ALTER TABLE machine_permissions ADD COLUMN tasks_move_off INTEGER NOT NULL DEFAULT 0");
  addColumn(db, accountPermissions.has("tasks_move_off"), "ALTER TABLE account_permissions ADD COLUMN tasks_move_off INTEGER NOT NULL DEFAULT 0");
  db.exec("CREATE INDEX IF NOT EXISTS idx_user_sessions_device ON user_sessions (device_id)");
}

function addColumn(db: DatabaseSync, present: boolean, statement: string): void {
  if (present) return;
  try {
    db.exec(statement);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/duplicate column name/i.test(message)) throw error;
  }
}

function checkSchemaVersion(db: DatabaseSync): void {
  const row = db.prepare("PRAGMA user_version").get();
  const found = Number(row?.["user_version"] ?? 0);
  if (found > CP_SCHEMA_VERSION) {
    throw new Error(
      `this file was written by a newer control plane (schema v${found}, this is v${CP_SCHEMA_VERSION}). ` +
        "Old code reading new columns mis-parses rather than fails, so it refuses instead.",
    );
  }
  if (found !== CP_SCHEMA_VERSION) db.exec(`PRAGMA user_version = ${CP_SCHEMA_VERSION}`);
}
