import type pg from "pg";
import { historyHappened } from "./wakeevents.js";
import { actorSight, viaOf, type Actor } from "./actor.js";
import { transaction } from "./db.js";
import type { Unit } from "./feed.js";
import { newId } from "./refusal.js";
import { guest, seenComment, seenEntry, taskSeer, visibleProjects } from "./sight.js";
import { heldTask } from "./tasks.js";
import { commentsOf, projectOf } from "./thread.js";

export interface Entry {
  type: "event";
  id: string;
  at: number;
  kind: string;
  actor: { type: "person" | "agent" | "system"; id: string };
  data: Record<string, unknown>;
  via?: { client: string };
}

const PAGE = 2_000;

/** `quiet` is for the server's own housekeeping, which no wake-up hears of. */
export async function record(unit: Unit, workspaceId: string, taskId: string, actor: Entry["actor"], kind: string, data: Record<string, unknown> = {}, quiet = false): Promise<void> {
  const via = viaOf(unit, actor);
  const entry: Entry = { type: "event", id: newId("h"), at: Date.now(), kind, actor, data, ...(via === null ? {} : { via: { client: via } }) };
  await unit.db.query("INSERT INTO history (id, workspace_id, task_id, at, kind, actor_type, actor_id, data, via) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)", [
    entry.id,
    workspaceId,
    taskId,
    entry.at,
    kind,
    actor.type,
    actor.id,
    JSON.stringify(data),
    via,
  ]);
  if (!quiet) historyHappened(unit, workspaceId, taskId, actor, kind, data);
  // `task.created` already says a task is new.
  if (kind === "created") return;
  const named = await projectsOf(unit.db, namedIn([entry]));
  await unit.emit(workspaceId, "history.added", { taskId, entry }, { project: await projectOf(unit.db, taskId), tasks: Object.fromEntries(named) });
}

/** The tasks entries speak of. */
function namedIn(entries: { kind: string; data: Record<string, unknown> }[]): string[] {
  const about = entries.filter((one) => ["parent", "blockers", "duplicate"].includes(one.kind));
  return [...new Set(about.flatMap((one) => Object.values(one.data).flat()).filter((id): id is string => typeof id === "string"))];
}

async function projectsOf(db: pg.PoolClient, ids: string[]): Promise<Map<string, string | null>> {
  if (ids.length === 0) return new Map();
  const { rows } = await db.query("SELECT id, project_id FROM tasks WHERE id = ANY($1)", [ids]);
  return new Map(rows.map((row) => [row.id as string, row.project_id as string | null]));
}

/** A task's comments and events by time, the newest of each. */
export async function timeline(pool: pg.Pool, workspaceId: string, actor: Actor, taskId: string): Promise<{ entries: unknown[]; truncated: { comments: boolean; events: boolean } }> {
  return transaction(
    pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      await heldTask(db, sight, taskId);
      const visible = await visibleProjects(db, sight);
      const newest = async (table: string): Promise<pg.QueryResultRow[]> =>
        (await db.query(`SELECT * FROM ${table} WHERE task_id = $1 ORDER BY ord DESC LIMIT ${PAGE + 1}`, [taskId])).rows;
      const comments = await newest("comments");
      const events = await newest("history");
      const shownEvents = events.slice(0, PAGE).filter((row) => !(guest(sight) && /^(wakeup_|squad|launch$)/.test(String(row.kind))));
      const said = shownEvents.reverse().map(
        (row) => ({ type: "event", id: row.id, at: Number(row.at), kind: row.kind, actor: { type: row.actor_type, id: row.actor_id }, data: row.data, ...(row.via === null ? {} : { via: { client: row.via } }) }) as Entry,
      );
      const projects = await projectsOf(db, namedIn(said));
      const sees = taskSeer(sight, visible);
      const named = (id: string): boolean => projects.has(id) && sees(projects.get(id) as string | null);
      const entries = [
        ...said.map((entry) => ({ at: entry.at, entry: seenEntry(visible, entry, named) })),
        ...(await commentsOf(db, comments.slice(0, PAGE).reverse())).map((comment) => ({ at: comment.createdAt, entry: { type: "comment", comment: seenComment(sight, comment) } })),
      ];
      entries.sort((a, b) => a.at - b.at);
      return { entries: entries.map((one) => one.entry), truncated: { comments: comments.length > PAGE, events: events.length > PAGE } };
    },
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
  );
}
