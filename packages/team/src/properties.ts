import {
  findProperty,
  noProperty,
  propertiesFull,
  PROPERTY_TYPES,
  propertyWords,
  readPropertyName,
  readPropertyOptions,
  readPropertyValue,
  type PropertyPerson,
  type PropertyRead,
  type PropertyType,
  type PropertyValue,
  type PropertyValues,
  type TeamProperty,
} from "@reemoat/protocol";
import type pg from "pg";
import { actorSight, type Actor } from "./actor.js";
import { transaction } from "./db.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { record } from "./history.js";
import { LABEL_COLORS } from "./labels.js";
import { badRequest, newId, notFound, Refusal } from "./refusal.js";
import { guest, need, taskCondition, type Sight } from "./sight.js";
import { announceTask } from "./thread.js";

/** A workspace's own fields of a task: their definitions, and each task's values. */

function held<T>(read: PropertyRead<T>): T {
  if (read.ok) return read.value;
  throw new Refusal(read.status, read.code, read.error, read.detail);
}

const propertyOf = (row: pg.QueryResultRow): TeamProperty => ({
  id: row.id,
  name: row.name,
  type: row.type,
  options: row.options,
  position: row.position,
  archived: row.archived_at !== null,
});

/** Living ones first, in their order. */
async function definitions(db: pg.PoolClient, workspaceId: string): Promise<TeamProperty[]> {
  const { rows } = await db.query("SELECT * FROM properties WHERE workspace_id = $1 ORDER BY (archived_at IS NOT NULL), position, made_at, id", [workspaceId]);
  return rows.map(propertyOf);
}

export const listPropertyShapes = definitions;

/** With how many tasks have each property and option; a guest counts only the tasks they see. */
async function counted(db: pg.PoolClient, sight: Sight | null, workspaceId: string, properties: TeamProperty[]): Promise<TeamProperty[]> {
  const params: unknown[] = [workspaceId];
  const seen = sight !== null && guest(sight) ? ` AND EXISTS (SELECT 1 FROM tasks t WHERE t.id = v.task_id AND ${taskCondition(sight, params, "t.project_id")})` : "";
  const { rows } = await db.query(
    "SELECT v.property_id, v.value #>> '{}' AS value, count(*)::int AS n FROM task_properties v JOIN properties p ON p.id = v.property_id " +
      `WHERE v.workspace_id = $1${seen} GROUP BY 1, 2`,
    params,
  );
  return properties.map((property) => {
    const mine = rows.filter((row) => row.property_id === property.id);
    return {
      ...property,
      tasks: mine.reduce((sum, row) => sum + row.n, 0),
      options: property.options.map((option) => ({ ...option, tasks: mine.find((row) => row.value === option.id)?.n ?? 0 })),
    };
  });
}

export async function listProperties(pool: pg.Pool, workspaceId: string, actor: Actor): Promise<TeamProperty[]> {
  return transaction(pool, async (db) => {
    const sight = await actorSight(db, workspaceId, actor);
    return counted(db, sight, workspaceId, await definitions(db, workspaceId));
  });
}

async function defining<T>(feed: Feed, workspaceId: string, userId: string, work: (unit: Unit, all: TeamProperty[]) => Promise<T>): Promise<T> {
  return feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner", "admin");
    return work(unit, await definitions(unit.db, workspaceId));
  });
}

const one = async (unit: Unit, workspaceId: string, id: string): Promise<TeamProperty> =>
  (await counted(unit.db, null, workspaceId, (await definitions(unit.db, workspaceId)).filter((each) => each.id === id)))[0] as TeamProperty;

export async function createProperty(feed: Feed, workspaceId: string, userId: string, wanted: Record<string, unknown>): Promise<TeamProperty> {
  const type = wanted["type"];
  if (typeof type !== "string" || !(PROPERTY_TYPES as readonly string[]).includes(type)) throw badRequest(`type must be one of ${PROPERTY_TYPES.join(", ")}`);
  return defining(feed, workspaceId, userId, async (unit, all) => {
    const living = all.filter((each) => !each.archived);
    const name = held(readPropertyName(wanted["name"], living, null));
    const full = propertiesFull(living.length);
    if (full !== null) held(full);
    const options = held(readPropertyOptions(type as PropertyType, wanted["options"], [], LABEL_COLORS, () => 0, () => newId("o")));
    const made: TeamProperty = { id: newId("pr"), name, type: type as PropertyType, options, position: living.length, archived: false };
    await unit.db.query("INSERT INTO properties (id, workspace_id, name, folded, type, options, position, made_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)", [
      made.id,
      workspaceId,
      name,
      name.toLowerCase(),
      type,
      JSON.stringify(options),
      made.position,
      Date.now(),
    ]);
    await unit.emit(workspaceId, "property.created", made);
    return one(unit, workspaceId, made.id);
  });
}

/** The tasks holding a value are told again when it appears or goes. */
async function announceHolders(unit: Unit, workspaceId: string, propertyId: string): Promise<void> {
  const { rows } = await unit.db.query("SELECT task_id FROM task_properties WHERE property_id = $1 ORDER BY task_id", [propertyId]);
  for (const row of rows) await announceTask(unit, workspaceId, row.task_id);
}

export async function changeProperty(feed: Feed, workspaceId: string, userId: string, propertyId: string, wanted: Record<string, unknown>): Promise<TeamProperty> {
  if (wanted["type"] !== undefined) throw badRequest("the type of a property does not change");
  const { position, archived } = wanted;
  if (position !== undefined && (typeof position !== "number" || !Number.isInteger(position) || position < 0)) throw badRequest("position is a place among the properties, from 0");
  if (archived !== undefined && typeof archived !== "boolean") throw badRequest("archived must be true or false");
  return defining(feed, workspaceId, userId, async (unit, all) => {
    const before = all.find((each) => each.id === propertyId);
    if (before === undefined) throw notFound();
    let living = all.filter((each) => !each.archived);
    const gone = archived ?? before.archived;
    const restored = before.archived && !gone;
    let name = wanted["name"] === undefined ? before.name : held(readPropertyName(wanted["name"], living, propertyId));
    if (restored) {
      name = held(readPropertyName(name, living, propertyId));
      const full = propertiesFull(living.length);
      if (full !== null) held(full);
    }
    let options = before.options;
    if (wanted["options"] !== undefined) {
      const counts = (await counted(unit.db, null, workspaceId, [before]))[0] as TeamProperty;
      const used = (id: string): number => counts.options.find((each) => each.id === id)?.tasks ?? 0;
      options = held(readPropertyOptions(before.type, wanted["options"], before.options, LABEL_COLORS, used, () => newId("o")));
    }
    await unit.db.query("UPDATE properties SET name = $2, folded = $3, options = $4, archived_at = CASE WHEN $5 THEN COALESCE(archived_at, $6) END WHERE id = $1", [
      propertyId,
      name,
      name.toLowerCase(),
      JSON.stringify(options),
      gone,
      Date.now(),
    ]);
    living = living.filter((each) => each.id !== propertyId);
    if (!gone) {
      const at = position ?? (before.archived ? living.length : before.position);
      living.splice(Math.min(at, living.length), 0, before);
    }
    for (const [index, each] of living.entries()) {
      if (each.id !== propertyId && each.position === index) continue;
      await unit.db.query("UPDATE properties SET position = $2 WHERE id = $1", [each.id, index]);
    }
    for (const each of await definitions(unit.db, workspaceId)) {
      const was = all.find((other) => other.id === each.id) as TeamProperty;
      if (each.id === propertyId || was.position !== each.position) await unit.emit(workspaceId, "property.changed", each);
    }
    if (gone !== before.archived) await announceHolders(unit, workspaceId, propertyId);
    return one(unit, workspaceId, propertyId);
  });
}

/** Only of an archived one; its values go with it. */
export async function deleteProperty(feed: Feed, workspaceId: string, userId: string, propertyId: string): Promise<void> {
  await defining(feed, workspaceId, userId, async (unit, all) => {
    const before = all.find((each) => each.id === propertyId);
    if (before === undefined) throw notFound();
    if (!before.archived) throw new Refusal(409, "not_archived", "archive it first");
    await unit.db.query("DELETE FROM task_properties WHERE property_id = $1", [propertyId]);
    await unit.db.query("DELETE FROM properties WHERE id = $1", [propertyId]);
    await unit.emit(workspaceId, "property.deleted", { id: propertyId });
  });
}

/** The members by the name and address a value may name them with. */
async function members(db: pg.PoolClient, workspaceId: string): Promise<PropertyPerson[]> {
  const { rows } = await db.query("SELECT m.user_id AS id, COALESCE(p.name, '') AS name, p.email FROM members m LEFT JOIN people p ON p.id = m.user_id WHERE m.workspace_id = $1", [workspaceId]);
  return rows as PropertyPerson[];
}

interface Wanted {
  property: TeamProperty;
  value: PropertyValue | null;
}

/** What was sent, by id or name, as ids and values to keep; anything wrong refuses all of it. */
export async function resolveProperties(db: pg.PoolClient, workspaceId: string, wanted: Record<string, unknown>): Promise<{ read: Wanted[]; people: PropertyPerson[] }> {
  const all = await definitions(db, workspaceId);
  const people = await members(db, workspaceId);
  const read = new Map<string, Wanted>();
  for (const [ref, raw] of Object.entries(wanted)) {
    const property = findProperty(all, ref);
    if (property === undefined) held(noProperty(all, ref));
    else read.set(property.id, { property, value: held(readPropertyValue(property, raw, people)) });
  }
  return { read: [...read.values()], people };
}

export interface PropertyChange {
  propertyId: string;
  name: string;
  type: PropertyType;
  from: string | null;
  to: string | null;
  /** Of a person, whose name an account's deletion takes out of the words. */
  fromId?: string;
  toId?: string;
}

/** Writes the values sent and leaves the others; answers what changed, in words as they were then. */
export async function setProperties(unit: Unit, workspaceId: string, taskId: string, wanted: Record<string, unknown>): Promise<PropertyChange[]> {
  const { read, people } = await resolveProperties(unit.db, workspaceId, wanted);
  const before = new Map((await unit.db.query("SELECT property_id, value FROM task_properties WHERE task_id = $1", [taskId])).rows.map((row) => [row.property_id as string, row.value as PropertyValue]));
  const changes: PropertyChange[] = [];
  for (const { property, value } of read) {
    const from = before.get(property.id) ?? null;
    if (from === value) continue;
    if (value === null) await unit.db.query("DELETE FROM task_properties WHERE task_id = $1 AND property_id = $2", [taskId, property.id]);
    else {
      await unit.db.query("INSERT INTO task_properties (workspace_id, task_id, property_id, value) VALUES ($1, $2, $3, $4) ON CONFLICT (task_id, property_id) DO UPDATE SET value = $4", [
        workspaceId,
        taskId,
        property.id,
        JSON.stringify(value),
      ]);
    }
    const words = (of: PropertyValue | null): string | null => (of === null ? null : propertyWords(property, of, people));
    changes.push({
      propertyId: property.id,
      name: property.name,
      type: property.type,
      from: words(from),
      to: words(value),
      ...(property.type === "person" && from !== null ? { fromId: String(from) } : {}),
      ...(property.type === "person" && value !== null ? { toId: String(value) } : {}),
    });
  }
  return changes;
}

/** Each task's values of living properties. */
export async function propertiesOf(db: pg.PoolClient, taskIds: string[]): Promise<Map<string, PropertyValues>> {
  const { rows } = await db.query(
    "SELECT v.task_id, v.property_id, v.value FROM task_properties v JOIN properties p ON p.id = v.property_id AND p.archived_at IS NULL WHERE v.task_id = ANY($1) ORDER BY p.position, p.id",
    [taskIds],
  );
  const found = new Map<string, PropertyValues>(taskIds.map((id) => [id, {}]));
  for (const row of rows) (found.get(row.task_id) as PropertyValues)[row.property_id] = row.value;
  return found;
}

/** One line of a brief: what is set on the task, or nothing. */
export async function propertyLine(db: pg.PoolClient, workspaceId: string, taskId: string): Promise<string> {
  const values = (await propertiesOf(db, [taskId])).get(taskId) as PropertyValues;
  if (Object.keys(values).length === 0) return "";
  const people = await members(db, workspaceId);
  const set = (await definitions(db, workspaceId)).flatMap((property) => {
    const value = values[property.id];
    return property.archived || value === undefined ? [] : [`${property.name}: ${propertyWords(property, value, people).replace(/\s+/g, " ")}`];
  });
  return `Properties: ${set.join("; ")}`;
}

/** A person who has left is no value of anybody's task, as with an assignment. */
export async function dropPersonProperties(unit: Unit, workspaceId: string, userId: string): Promise<void> {
  const { rows } = await unit.db.query(
    "DELETE FROM task_properties v USING properties p WHERE p.id = v.property_id AND p.type = 'person' AND v.workspace_id = $1 AND v.value = to_jsonb($2::text) RETURNING v.task_id, p.id, p.name",
    [workspaceId, userId],
  );
  if (rows.length === 0) return;
  const name = propertyWords({ type: "person", options: [] }, userId, await members(unit.db, workspaceId));
  for (const row of rows) {
    await record(unit, workspaceId, row.task_id, { type: "system", id: "system" }, "property", { propertyId: row.id, name: row.name, type: "person", from: name, to: null, fromId: userId });
    await announceTask(unit, workspaceId, row.task_id);
  }
}
