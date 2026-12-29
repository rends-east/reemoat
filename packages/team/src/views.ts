import { applyView, BUILTIN_VIEWS, dayIn, isDay, readDefinition, VIEW_LIMITS, VIEW_QUALIFIERS, VIEW_SCOPES, VIEW_VISIBILITIES } from "@reemoat/protocol";
import type { TeamView, ViewDefinition, ViewPreferences, ViewQualifier, ViewScope, ViewVisibility } from "@reemoat/protocol";
import type pg from "pg";
import { actorSight, enterActor, type Actor } from "./actor.js";
import { transaction } from "./db.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { listPropertyShapes } from "./properties.js";
import { badRequest, clean, newId, notFound, Refusal } from "./refusal.js";
import { guest, need, taskCondition, visibleProjects, type Sight } from "./sight.js";
import { catalogue, liveStatuses } from "./statuses.js";
import { loadRows, viewed, type Task } from "./tasks.js";

/** Saved views of tasks and each person's order of them; a view is stored, and run only when its tasks are asked for. */

const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";

const viewOf = (row: pg.QueryResultRow): TeamView => ({
  id: row.id,
  name: row.name,
  scope: row.scope,
  projectId: row.project_id,
  qualifier: row.qualifier,
  visibility: row.visibility,
  ownerId: row.owner_id,
  revision: row.revision,
  definition: row.definition as ViewDefinition,
  createdAt: Number(row.created_at),
  updatedAt: Number(row.updated_at),
});

/** An agent has its person's private views only where its machine is that person's. */
const ownsAsked = (actor: Actor): boolean => actor.run === null || actor.run.ownerId === actor.userId;

/** Whether the reader has this view at all; a guest has none. */
export function seesView(sight: Sight, actor: Actor, projects: ReadonlySet<string>, row: pg.QueryResultRow): boolean {
  if (guest(sight) || (row.project_id !== null && !projects.has(row.project_id))) return false;
  return row.visibility === "workspace" || (row.owner_id === actor.userId && ownsAsked(actor));
}

async function heldView(db: pg.PoolClient, sight: Sight, actor: Actor, viewId: string): Promise<pg.QueryResultRow> {
  need(sight, "owner", "admin", "member");
  const row = (await db.query("SELECT * FROM task_views WHERE id = $1 AND workspace_id = $2", [viewId, sight.workspaceId])).rows[0];
  if (row === undefined || !seesView(sight, actor, await visibleProjects(db, sight), row)) throw notFound();
  return row;
}

/** Every view the reader has. */
export async function listViewRows(db: pg.PoolClient, sight: Sight, actor: Actor): Promise<pg.QueryResultRow[]> {
  if (guest(sight)) return [];
  const projects = await visibleProjects(db, sight);
  const { rows } = await db.query("SELECT * FROM task_views WHERE workspace_id = $1 AND (owner_id = $2 OR visibility = 'workspace') ORDER BY created_at, id", [sight.workspaceId, actor.userId]);
  return rows.filter((row) => seesView(sight, actor, projects, row));
}

export const listViews = (pool: pg.Pool, workspaceId: string, actor: Actor): Promise<{ views: TeamView[] }> =>
  transaction(pool, async (db) => ({ views: (await listViewRows(db, await actorSight(db, workspaceId, actor), actor)).map(viewOf) }), reading);

export const readView = (pool: pg.Pool, workspaceId: string, actor: Actor, viewId: string): Promise<TeamView> =>
  transaction(pool, async (db) => viewOf(await heldView(db, await actorSight(db, workspaceId, actor), actor, viewId)), reading);

/** Told to the owner, and to whoever sees its project if it is or was shared. */
async function announceView(unit: Unit, row: pg.QueryResultRow, kind: "view.changed" | "view.deleted", shared: boolean, before?: { access: string; people: string[] }): Promise<void> {
  const scope = { project: row.project_id, view: { owner: row.owner_id, shared }, ...(before === undefined ? {} : { before }) };
  await unit.emit(row.workspace_id, kind, { id: row.id }, scope);
}

function viewName(value: unknown): string {
  const read = typeof value === "string" ? clean(value.trim()) : "";
  if (read.length < 1 || read.length > VIEW_LIMITS.name) throw badRequest(`name must be 1 to ${VIEW_LIMITS.name} characters`);
  return read;
}

/** Archived keys too: a saved view may still name one. */
async function definitionOf(db: pg.PoolClient, workspaceId: string, value: unknown): Promise<ViewDefinition> {
  if (Buffer.byteLength(JSON.stringify(value ?? null)) > VIEW_LIMITS.bytes) throw new Refusal(413, "payload_too_large", "that definition is too large");
  const read = readDefinition(value, (await catalogue(db, workspaceId)).map((one) => one.key));
  if (!read.ok) throw badRequest(read.error);
  return read.definition;
}

function among<T extends string>(value: unknown, allowed: readonly T[], what: string): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) throw badRequest(`${what} must be one of ${allowed.join(", ")}`);
  return value as T;
}

const notShared = (): Refusal => badRequest("a view of my tasks is private");

export async function createView(feed: Feed, workspaceId: string, userId: string, wanted: Record<string, unknown>): Promise<TeamView> {
  const name = viewName(wanted["name"]);
  const scope = among<ViewScope>(wanted["scope"], VIEW_SCOPES, "scope");
  const visibility = among<ViewVisibility>(wanted["visibility"] ?? "private", VIEW_VISIBILITIES, "visibility");
  if (scope === "my" && visibility !== "private") throw notShared();
  const asked = wanted["qualifier"] ?? null;
  if (scope === "my" && asked === null) throw badRequest("a view of my tasks has a qualifier");
  const qualifier = asked === null ? null : among<ViewQualifier>(asked, VIEW_QUALIFIERS[scope], "qualifier");
  const project = wanted["projectId"] ?? null;
  if ((scope === "project") !== (project !== null) || (project !== null && typeof project !== "string")) throw badRequest("projectId goes with the scope project, and only with it");
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin", "member");
    const definition = await definitionOf(unit.db, workspaceId, wanted["definition"]);
    if (project !== null && !(await visibleProjects(unit.db, sight)).has(project)) throw notFound();
    const held = (await unit.db.query("SELECT count(*)::int AS n FROM task_views WHERE workspace_id = $1 AND owner_id = $2", [workspaceId, userId])).rows[0].n;
    if (held >= VIEW_LIMITS.perPerson) throw new Refusal(409, "too_many_views", `at most ${VIEW_LIMITS.perPerson} views each`);
    const now = Date.now();
    const { rows } = await unit.db.query(
      "INSERT INTO task_views (id, workspace_id, owner_id, name, scope, project_id, qualifier, visibility, definition, created_at, updated_at) " +
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10) RETURNING *",
      [newId("v"), workspaceId, userId, name, scope, project, qualifier, visibility, JSON.stringify(definition), now],
    );
    await announceView(unit, rows[0], "view.changed", visibility === "workspace");
    return viewOf(rows[0]);
  });
}

/** Its owner changes a view; a shared one also an owner or admin of the workspace. */
function needChange(sight: Sight, userId: string, row: pg.QueryResultRow): void {
  if (row.owner_id !== userId) need(sight, "owner", "admin");
}

export async function changeView(feed: Feed, workspaceId: string, actor: Actor, viewId: string, wanted: Record<string, unknown>): Promise<TeamView> {
  const expected = wanted["expectedRevision"];
  if (typeof expected !== "number" || !Number.isInteger(expected)) throw badRequest("expectedRevision must be a number");
  const name = wanted["name"] === undefined ? undefined : viewName(wanted["name"]);
  const visibility = wanted["visibility"] === undefined ? undefined : among<ViewVisibility>(wanted["visibility"], VIEW_VISIBILITIES, "visibility");
  return feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    const definition = wanted["definition"] === undefined ? undefined : await definitionOf(unit.db, workspaceId, wanted["definition"]);
    const before = await heldView(unit.db, sight, actor, viewId);
    needChange(sight, actor.userId, before);
    if (before.scope === "my" && visibility === "workspace") throw notShared();
    if (before.revision !== expected) throw new Refusal(409, "revision_conflict", "the view has changed since it was read");
    const { rows } = await unit.db.query("UPDATE task_views SET name = $2, visibility = $3, definition = $4, revision = revision + 1, updated_at = $5 WHERE id = $1 RETURNING *", [
      viewId,
      name ?? before.name,
      visibility ?? before.visibility,
      JSON.stringify(definition ?? before.definition),
      Date.now(),
    ]);
    await announceView(unit, rows[0], "view.changed", before.visibility === "workspace" || rows[0].visibility === "workspace");
    return viewOf(rows[0]);
  });
}

/** Takes the views away with everybody's pins of them. */
async function erase(unit: Unit, rows: pg.QueryResultRow[], before?: { access: string; people: string[] }): Promise<void> {
  for (const row of rows) {
    const pinned = await unit.db.query("DELETE FROM pins WHERE workspace_id = $1 AND type = 'view' AND target_id = $2 RETURNING user_id", [row.workspace_id, row.id]);
    await unit.db.query("DELETE FROM task_views WHERE id = $1", [row.id]);
    await announceView(unit, row, "view.deleted", row.visibility === "workspace", before);
    const users = pinned.rows.map((one) => one.user_id as string);
    if (users.length > 0) await unit.emitTo(row.workspace_id, "pins.changed", {}, users, {});
  }
}

export async function deleteView(feed: Feed, workspaceId: string, actor: Actor, viewId: string): Promise<void> {
  await feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    const row = await heldView(unit.db, sight, actor, viewId);
    needChange(sight, actor.userId, row);
    await erase(unit, [row]);
  });
}

/** A project's views and the pins of it go with it. */
export async function dropProjectViews(unit: Unit, workspaceId: string, projectId: string, before: { access: string; people: string[] }): Promise<void> {
  const { rows } = await unit.db.query("SELECT * FROM task_views WHERE workspace_id = $1 AND project_id = $2 ORDER BY id", [workspaceId, projectId]);
  await erase(unit, rows, before);
  const pinned = await unit.db.query("DELETE FROM pins WHERE workspace_id = $1 AND type = 'project' AND target_id = $2 RETURNING user_id", [workspaceId, projectId]);
  const users = pinned.rows.map((one) => one.user_id as string);
  if (users.length > 0) await unit.emitTo(workspaceId, "pins.changed", {}, users, {});
}

/** Their private views go; on leaving, their pins and order too. Shared views stay. */
export async function dropPersonViews(unit: Unit, workspaceId: string, userId: string, gone: boolean): Promise<void> {
  const { rows } = await unit.db.query("SELECT * FROM task_views WHERE workspace_id = $1 AND owner_id = $2 AND visibility = 'private' ORDER BY id", [workspaceId, userId]);
  await erase(unit, rows);
  if (!gone) return;
  await unit.db.query("DELETE FROM pins WHERE workspace_id = $1 AND user_id = $2", [workspaceId, userId]);
  await unit.db.query("DELETE FROM view_preferences WHERE workspace_id = $1 AND user_id = $2", [workspaceId, userId]);
}

export interface ViewTasks {
  today: string | null;
  tz: string | null;
  limit: number;
  cursor: string | null;
}

/** The cursor names the last task given and how many came before, for when that one has since left the view. */
function after(tasks: Task[], cursor: string | null): number {
  if (cursor === null) return 0;
  const match = /^(\d{1,9}):(\w{1,100})$/.exec(cursor);
  if (match === null) throw badRequest("that is not a cursor");
  const at = tasks.findIndex((task) => task.id === match[2]);
  return at < 0 ? Number(match[1]) : at + 1;
}

export async function viewTasks(pool: pg.Pool, workspaceId: string, actor: Actor, viewId: string, wanted: ViewTasks): Promise<{ tasks: Task[]; next: string | null }> {
  const tz = wanted.tz ?? "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
  } catch {
    throw badRequest("tz is not a time zone");
  }
  if (wanted.today !== null && !isDay(wanted.today)) throw badRequest("today must be a date, YYYY-MM-DD");
  return transaction(
    pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      const view = viewOf(await heldView(db, sight, actor, viewId));
      const params: unknown[] = [workspaceId];
      const { rows } = await db.query(`SELECT * FROM tasks t WHERE t.workspace_id = $1 AND ${taskCondition(sight, params, "t.project_id")} ORDER BY t.number`, params);
      const tasks = await viewed(db, sight, await loadRows(db, sight.prefix, rows));
      const shown = await visibleProjects(db, sight);
      const ids = async (sql: string): Promise<string[]> => (await db.query(sql, [workspaceId, actor.userId])).rows.map((row) => row.id as string);
      const projects = (await db.query("SELECT id, status FROM projects WHERE workspace_id = $1 ORDER BY created_at, id", [workspaceId])).rows;
      const statuses = (await liveStatuses(db, workspaceId)).map((one) => one.key);
      const applied = applyView(tasks, view.definition, {
        statuses,
        properties: await listPropertyShapes(db, workspaceId),
        me: actor.userId,
        myAgents: await ids("SELECT a.id FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.workspace_id = $1 AND h.owner_id = $2 AND NOT a.builder"),
        projects: projects.filter((one) => shown.has(one.id)) as { id: string; status: string }[],
        subscribed: await ids("SELECT task_id AS id FROM subscriptions WHERE workspace_id = $1 AND user_id = $2 AND NOT unsubscribed"),
        unread: await ids("SELECT task_id AS id FROM task_marks WHERE workspace_id = $1 AND user_id = $2"),
        today: wanted.today ?? dayIn(tz, Date.now()),
        tz,
        place: view,
      });
      const from = after(applied.tasks, wanted.cursor);
      const page = applied.tasks.slice(from, from + wanted.limit);
      const last = page.at(-1);
      return { tasks: page, next: last !== undefined && from + page.length < applied.tasks.length ? `${from + page.length}:${last.id}` : null };
    },
    reading,
  );
}

export const listSubscribed = (pool: pg.Pool, workspaceId: string, userId: string): Promise<{ taskIds: string[] }> =>
  transaction(
    pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, { userId, run: null });
      const params: unknown[] = [workspaceId, userId];
      const { rows } = await db.query(
        "SELECT s.task_id FROM subscriptions s JOIN tasks t ON t.id = s.task_id " +
          `WHERE t.workspace_id = $1 AND s.user_id = $2 AND NOT s.unsubscribed AND ${taskCondition(sight, params, "t.project_id")} ORDER BY t.number`,
        params,
      );
      return { taskIds: rows.map((row) => row.task_id as string) };
    },
    reading,
  );

const ENTRIES_MAX = 500;

async function preferencesOf(db: pg.PoolClient, workspaceId: string, userId: string): Promise<ViewPreferences> {
  const held = (await db.query("SELECT data FROM view_preferences WHERE workspace_id = $1 AND user_id = $2", [workspaceId, userId])).rows[0]?.data;
  return { order: [], hidden: [], projects: [], ...held };
}

export const readViewPreferences = (pool: pg.Pool, workspaceId: string, userId: string): Promise<ViewPreferences> =>
  transaction(
    pool,
    async (db) => {
      await actorSight(db, workspaceId, { userId, run: null });
      return preferencesOf(db, workspaceId, userId);
    },
    reading,
  );

function entries(value: unknown, what: string): string[] {
  if (!Array.isArray(value) || value.length > ENTRIES_MAX || !value.every((one) => typeof one === "string")) throw badRequest(`${what} must be a list of at most ${ENTRIES_MAX} ids`);
  return [...new Set(value as string[])];
}

/** Written whole; ids of nothing the person has are dropped. A body without `projects` leaves the held order of them. */
export async function writeViewPreferences(feed: Feed, workspaceId: string, userId: string, wanted: Record<string, unknown>): Promise<ViewPreferences> {
  const order = entries(wanted["order"], "order");
  const hidden = entries(wanted["hidden"], "hidden");
  const projects = wanted["projects"] === undefined ? null : entries(wanted["projects"], "projects");
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    const known = new Set<string>([...BUILTIN_VIEWS, ...(await listViewRows(unit.db, sight, { userId, run: null })).map((row) => row.id as string)]);
    const seen = await visibleProjects(unit.db, sight);
    const held = projects === null ? (await preferencesOf(unit.db, workspaceId, userId)).projects : projects;
    const data = { order: order.filter((id) => known.has(id)), hidden: hidden.filter((id) => known.has(id)), projects: held.filter((id) => seen.has(id)) };
    await unit.db.query("INSERT INTO view_preferences (workspace_id, user_id, data) VALUES ($1, $2, $3) ON CONFLICT (workspace_id, user_id) DO UPDATE SET data = $3", [
      workspaceId,
      userId,
      JSON.stringify(data),
    ]);
    await unit.emitTo(workspaceId, "view_preferences.changed", {}, [userId], {});
    return data;
  });
}
