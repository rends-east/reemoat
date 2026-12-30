import type pg from "pg";
import { transaction } from "./db.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { requireSight, type Sight } from "./sight.js";

/** Work done as a member of the workspace: one snapshot to read, one write to change. */

const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";

export async function read<T>(pool: pg.Pool, workspaceId: string, userId: string, work: (db: pg.PoolClient, sight: Sight) => Promise<T>): Promise<T> {
  return transaction(pool, async (db) => work(db, await requireSight(db, workspaceId, userId)), reading);
}

export async function own<T>(feed: Feed, workspaceId: string, userId: string, work: (unit: Unit, sight: Sight) => Promise<T>): Promise<T> {
  return feed.write(async (unit) => work(unit, await enter(unit, workspaceId, userId)));
}
