import type pg from "pg";
import { transaction } from "./db.js";
import { enter, type Feed } from "./feed.js";
import { seenHeldProject } from "./projects.js";
import { badRequest } from "./refusal.js";
import { requireSight, seenEntry, taskSeer, visibleProjects } from "./sight.js";

/** Following a project, and what happened to its tasks. */

const PAGE = 50;
const KINDS = ["created", "status", "agent", "person", "squad", "priority", "dates", "title", "duplicate"];

export async function followProject(feed: Feed, workspaceId: string, userId: string, projectId: string, following: boolean): Promise<void> {
  await feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    await seenHeldProject(unit.db, sight, projectId);
    const done = following
      ? await unit.db.query("INSERT INTO project_followers (workspace_id, project_id, user_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", [workspaceId, projectId, userId])
      : await unit.db.query("DELETE FROM project_followers WHERE project_id = $1 AND user_id = $2", [projectId, userId]);
    if (done.rowCount !== 0) await unit.emitTo(workspaceId, "preferences.changed", {}, [userId], {});
  });
}

export async function projectActivity(pool: pg.Pool, workspaceId: string, userId: string, projectId: string, cursor: string | null): Promise<{ entries: object[]; next: string | null }> {
  if (cursor !== null && !/^\d{1,18}$/.test(cursor)) throw badRequest("that cursor is not of this list");
  return transaction(
    pool,
    async (db) => {
      const sight = await requireSight(db, workspaceId, userId);
      await seenHeldProject(db, sight, projectId);
      const { rows } = await db.query(
        "SELECT h.*, t.number, t.title FROM history h JOIN tasks t ON t.id = h.task_id " +
          `WHERE t.project_id = $1 AND h.kind = ANY($2) AND ($3::bigint IS NULL OR h.ord < $3) ORDER BY h.ord DESC LIMIT ${PAGE + 1}`,
        [projectId, KINDS, cursor],
      );
      const visible = await visibleProjects(db, sight);
      const sees = taskSeer(sight, visible);
      const named = [...new Set(rows.flatMap((row) => Object.values((row.data ?? {}) as Record<string, unknown>).filter((value): value is string => typeof value === "string" && value.startsWith("t_"))))];
      const projects = new Map((await db.query("SELECT id, project_id FROM tasks WHERE id = ANY($1)", [named])).rows.map((row) => [row.id as string, row.project_id as string | null]));
      const entries = rows.slice(0, PAGE).map((row) => {
        const entry = { id: row.id, taskId: row.task_id, key: `${sight.prefix}-${row.number}`, title: row.title, at: Number(row.at), kind: row.kind as string, actor: { type: row.actor_type, id: row.actor_id }, data: row.data as Record<string, unknown> };
        return seenEntry(visible, entry, (id) => projects.has(id) && sees(projects.get(id) as string | null));
      });
      return { entries, next: rows.length > PAGE ? String(rows[PAGE - 1]?.ord) : null };
    },
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
  );
}
