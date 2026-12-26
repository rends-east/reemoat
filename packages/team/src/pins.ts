import type { TeamPin } from "@reemoat/protocol";
import type pg from "pg";
import { actorSight, enterActor, type Actor } from "./actor.js";
import { transaction } from "./db.js";
import type { Feed, Unit } from "./feed.js";
import { badRequest, notFound, Refusal } from "./refusal.js";
import { taskCondition, visibleProjects, type Sight } from "./sight.js";
import { listViewRows } from "./views.js";

/** A person's pins in the side panel; a pin of what is no longer seen is kept and not listed. */

const TYPES = ["task", "project", "view"] as const;
export type PinType = (typeof TYPES)[number];

const PINS_MAX = 200;

export function pinType(value: unknown): PinType {
  if (typeof value !== "string" || !(TYPES as readonly string[]).includes(value)) throw badRequest(`type must be one of ${TYPES.join(", ")}`);
  return value as PinType;
}

const rowsOf = async (db: pg.PoolClient, sight: Sight, userId: string): Promise<pg.QueryResultRow[]> =>
  (await db.query("SELECT type, target_id, position FROM pins WHERE workspace_id = $1 AND user_id = $2 ORDER BY position, type, target_id", [sight.workspaceId, userId])).rows;

/** Which of `wanted` the reader sees, as `type id`. */
async function seen(db: pg.PoolClient, sight: Sight, actor: Actor, wanted: { type: string; id: string }[]): Promise<Set<string>> {
  const ids = (type: PinType): string[] => wanted.filter((one) => one.type === type).map((one) => one.id);
  const found = new Set<string>();
  const params: unknown[] = [sight.workspaceId, ids("task")];
  const tasks = await db.query(`SELECT t.id FROM tasks t WHERE t.workspace_id = $1 AND t.id = ANY($2) AND ${taskCondition(sight, params, "t.project_id")}`, params);
  for (const row of tasks.rows) found.add(`task ${row.id}`);
  for (const id of await visibleProjects(db, sight)) found.add(`project ${id}`);
  for (const row of await listViewRows(db, sight, actor)) found.add(`view ${row.id}`);
  return found;
}

async function pinsOf(db: pg.PoolClient, sight: Sight, actor: Actor): Promise<{ pins: TeamPin[] }> {
  const rows = await rowsOf(db, sight, actor.userId);
  const held: TeamPin[] = rows.map((row) => ({ type: row.type, id: row.target_id, position: row.position }));
  const shown = await seen(db, sight, actor, held);
  return { pins: held.filter((one) => shown.has(`${one.type} ${one.id}`)) };
}

export const listPins = (pool: pg.Pool, workspaceId: string, actor: Actor): Promise<{ pins: TeamPin[] }> =>
  transaction(pool, async (db) => pinsOf(db, await actorSight(db, workspaceId, actor), actor), "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");

const changed = (unit: Unit, workspaceId: string, userId: string): Promise<void> => unit.emitTo(workspaceId, "pins.changed", {}, [userId], {});

/** Pins of what has been deleted take no place among the 200. */
async function sweep(db: pg.PoolClient, workspaceId: string, userId: string): Promise<void> {
  await db.query(
    "DELETE FROM pins p WHERE p.workspace_id = $1 AND p.user_id = $2 AND (" +
      "(p.type = 'task' AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.id = p.target_id)) OR " +
      "(p.type = 'project' AND NOT EXISTS (SELECT 1 FROM projects j WHERE j.id = p.target_id)) OR " +
      "(p.type = 'view' AND NOT EXISTS (SELECT 1 FROM task_views v WHERE v.id = p.target_id)))",
    [workspaceId, userId],
  );
}

export async function addPin(feed: Feed, workspaceId: string, actor: Actor, type: PinType, id: string): Promise<{ pins: TeamPin[] }> {
  return feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    if (!(await seen(unit.db, sight, actor, [{ type, id }])).has(`${type} ${id}`)) throw notFound();
    await sweep(unit.db, workspaceId, actor.userId);
    const rows = await rowsOf(unit.db, sight, actor.userId);
    if (rows.some((row) => row.type === type && row.target_id === id)) throw new Refusal(409, "already_pinned", "that is pinned already");
    if (rows.length >= PINS_MAX) throw new Refusal(409, "too_many_pins", `at most ${PINS_MAX} pins`);
    const position = ((rows.at(-1)?.position as number | undefined) ?? 0) + 1;
    await unit.db.query("INSERT INTO pins (workspace_id, user_id, type, target_id, position) VALUES ($1, $2, $3, $4, $5)", [workspaceId, actor.userId, type, id, position]);
    await changed(unit, workspaceId, actor.userId);
    return pinsOf(unit.db, sight, actor);
  });
}

export async function removePin(feed: Feed, workspaceId: string, actor: Actor, type: PinType, id: string): Promise<void> {
  await feed.write(async (unit) => {
    await enterActor(unit, workspaceId, actor);
    const gone = await unit.db.query("DELETE FROM pins WHERE workspace_id = $1 AND user_id = $2 AND type = $3 AND target_id = $4", [workspaceId, actor.userId, type, id]);
    if (gone.rowCount !== 0) await changed(unit, workspaceId, actor.userId);
  });
}

/** Those named come first, in that order; the rest, unseen ones among them, keep theirs behind. */
export async function orderPins(feed: Feed, workspaceId: string, actor: Actor, wanted: unknown): Promise<void> {
  if (!Array.isArray(wanted) || wanted.length > PINS_MAX) throw badRequest(`pins must be a list of at most ${PINS_MAX}`);
  const named = wanted.map((one: unknown) => {
    const each = typeof one === "object" && one !== null ? (one as Record<string, unknown>) : {};
    if (typeof each["id"] !== "string") throw badRequest("a pin is a type and an id");
    return `${pinType(each["type"])} ${each["id"]}`;
  });
  await feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    const rows = await rowsOf(unit.db, sight, actor.userId);
    const place = (row: pg.QueryResultRow): number => {
      const at = named.indexOf(`${row.type} ${row.target_id}`);
      return at < 0 ? named.length : at;
    };
    for (const [i, row] of [...rows].sort((a, b) => place(a) - place(b)).entries()) {
      await unit.db.query("UPDATE pins SET position = $5 WHERE workspace_id = $1 AND user_id = $2 AND type = $3 AND target_id = $4", [workspaceId, actor.userId, row.type, row.target_id, i + 1]);
    }
    await changed(unit, workspaceId, actor.userId);
  });
}
