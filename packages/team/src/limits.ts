import type pg from "pg";
import { transaction } from "./db.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { badRequest, Refusal } from "./refusal.js";
import { guest, need, requireSight } from "./sight.js";

/** A workspace's plain limits: runs at once, runs in a day, bytes of files. Null is none. */

export interface Limits {
  atOnce: number | null;
  perDay: number | null;
  storageBytes: number | null;
}

export const DAY_MS = 24 * 60 * 60_000;
export const DAILY_MESSAGE = "this workspace has started its runs for the day";

const RANGES: Record<keyof Limits, [number, number]> = { atOnce: [1, 1_000], perDay: [1, 100_000], storageBytes: [1024 ** 2, 1024 ** 4] };

/** All three are sent, each a whole number in its range or null. */
export function limitsOf(sent: Record<string, unknown>): Limits {
  const read = {} as Limits;
  for (const [key, [min, max]] of Object.entries(RANGES) as [keyof Limits, [number, number]][]) {
    const value = sent[key];
    if (value !== null && (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max)) throw badRequest(`${key} must be null or a whole number from ${min} to ${max}`);
    read[key] = value;
  }
  return read;
}

const stored = async (db: pg.PoolClient | pg.Pool, workspaceId: string): Promise<pg.QueryResultRow | undefined> =>
  (await db.query("SELECT at_once, per_day, storage_bytes FROM workspace_limits WHERE workspace_id = $1", [workspaceId])).rows[0];

const bytesUsed = async (db: pg.PoolClient | pg.Pool, workspaceId: string): Promise<number> =>
  Number((await db.query("SELECT COALESCE(sum(size), 0) AS n FROM files WHERE workspace_id = $1", [workspaceId])).rows[0].n);

async function shown(db: pg.PoolClient, workspaceId: string, now: number): Promise<object> {
  const row = await stored(db, workspaceId);
  const running = await db.query("SELECT count(*) AS n FROM runs WHERE workspace_id = $1 AND status IN ('claimed', 'waiting_folder', 'running')", [workspaceId]);
  const day = await db.query("SELECT count(*) AS n FROM runs WHERE workspace_id = $1 AND claimed_at > $2", [workspaceId, now - DAY_MS]);
  return {
    atOnce: row?.at_once ?? null,
    perDay: row?.per_day ?? null,
    storageBytes: row?.storage_bytes == null ? null : Number(row.storage_bytes),
    used: { atOnce: Number(running.rows[0].n), perDay: Number(day.rows[0].n), storageBytes: await bytesUsed(db, workspaceId) },
  };
}

export async function readLimits(pool: pg.Pool, workspaceId: string, userId: string, now: number): Promise<object> {
  return transaction(
    pool,
    async (db) => {
      if (guest(await requireSight(db, workspaceId, userId))) throw new Refusal(403, "forbidden", "your role does not allow this");
      return shown(db, workspaceId, now);
    },
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
  );
}

export async function setLimits(feed: Feed, workspaceId: string, userId: string, wanted: () => Limits): Promise<object> {
  return feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner");
    const { atOnce, perDay, storageBytes } = wanted();
    await unit.db.query(
      "INSERT INTO workspace_limits (workspace_id, at_once, per_day, storage_bytes) VALUES ($1, $2, $3, $4) ON CONFLICT (workspace_id) DO UPDATE SET at_once = $2, per_day = $3, storage_bytes = $4",
      [workspaceId, atOnce, perDay, storageBytes],
    );
    await unit.emit(workspaceId, "limits.changed", {});
    const queued = await unit.db.query("SELECT DISTINCT machine_id FROM runs WHERE workspace_id = $1 AND status = 'queued'", [workspaceId]);
    for (const row of queued.rows) unit.work(row.machine_id);
    return shown(unit.db, workspaceId, unit.now());
  });
}

/** A place may have come free: under a limit at once, every machine with a queued run here asks again. */
export function freed(unit: Unit, workspaceId: string): void {
  unit.defer(`freed ${workspaceId}`, async () => {
    const { rows } = await unit.db.query(
      "SELECT DISTINCT r.machine_id FROM workspace_limits l JOIN runs r ON r.workspace_id = l.workspace_id AND r.status = 'queued' WHERE l.workspace_id = $1 AND l.at_once IS NOT NULL",
      [workspaceId],
    );
    for (const row of rows) unit.work(row.machine_id);
  });
}

/** What each limited workspace of a batch of claimed rows has left of its day for those claimed the first time. */
export async function dayLeft(db: pg.PoolClient, rows: pg.QueryResultRow[], now: number): Promise<Map<string, number>> {
  const left = new Map<string, number>();
  const limited = await db.query("SELECT workspace_id, per_day FROM workspace_limits WHERE workspace_id = ANY($1) AND per_day IS NOT NULL", [rows.map((row) => row.workspace_id)]);
  for (const { workspace_id: workspaceId, per_day: perDay } of limited.rows) {
    const before = await db.query("SELECT count(*) AS n FROM runs WHERE workspace_id = $1 AND claimed_at > $2 AND NOT id = ANY($3)", [workspaceId, now - DAY_MS, rows.map((row) => row.id)]);
    // A run delivered again has its place already.
    const again = rows.filter((row) => row.workspace_id === workspaceId && row.attempt > 1).length;
    left.set(workspaceId, perDay - Number(before.rows[0].n) - again);
  }
  return left;
}

/** Refuses `more` bytes that would take the workspace's files past its limit. */
export async function requireRoom(db: pg.PoolClient | pg.Pool, workspaceId: string, more: number): Promise<void> {
  const limit = (await stored(db, workspaceId))?.storage_bytes;
  if (limit != null && (await bytesUsed(db, workspaceId)) + more > Number(limit)) throw new Refusal(409, "storage_full", "this workspace's file storage is full");
}
