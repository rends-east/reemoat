import type pg from "pg";
import { actorSight, type Actor } from "./actor.js";
import { transaction } from "./db.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { newId, notFound, Refusal } from "./refusal.js";
import { need } from "./sight.js";

export const LABEL_COLORS = ["gray", "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink"];
const LABELS_MAX = 200;

export interface Label {
  id: string;
  name: string;
  color: string;
}

const labelOf = (row: pg.QueryResultRow): Label => ({ id: row.id, name: row.name, color: row.color });

export async function listLabels(pool: pg.Pool, workspaceId: string, actor: Actor): Promise<Label[]> {
  return transaction(pool, async (db) => {
    await actorSight(db, workspaceId, actor);
    return (await db.query("SELECT * FROM labels WHERE workspace_id = $1 ORDER BY folded, id", [workspaceId])).rows.map(labelOf);
  });
}

/** Every task that carries it, a private project's too: a bare number, so nothing of them is told. */
export async function labelledTasks(pool: pg.Pool, workspaceId: string, actor: Actor, labelId: string): Promise<number> {
  return transaction(pool, async (db) => {
    need(await actorSight(db, workspaceId, actor), "owner", "admin", "member");
    if ((await db.query("SELECT 1 FROM labels WHERE id = $1 AND workspace_id = $2", [labelId, workspaceId])).rowCount === 0) throw notFound();
    return (await db.query("SELECT count(*)::int AS n FROM task_labels WHERE label_id = $1", [labelId])).rows[0].n as number;
  });
}

async function requireFree(unit: Unit, workspaceId: string, name: string, except: string): Promise<void> {
  const taken = await unit.db.query("SELECT 1 FROM labels WHERE workspace_id = $1 AND folded = $2 AND id <> $3", [workspaceId, name.toLowerCase(), except]);
  if (taken.rowCount !== 0) throw new Refusal(409, "label_exists", "there is a label of that name");
}

async function writing<T>(feed: Feed, workspaceId: string, userId: string, work: (unit: Unit) => Promise<T>): Promise<T> {
  return feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner", "admin", "member");
    return work(unit);
  });
}

export async function createLabel(feed: Feed, workspaceId: string, userId: string, name: string, color: string): Promise<Label> {
  return writing(feed, workspaceId, userId, async (unit) => {
    const id = newId("l");
    await requireFree(unit, workspaceId, name, id);
    const count = (await unit.db.query("SELECT count(*)::int AS n FROM labels WHERE workspace_id = $1", [workspaceId])).rows[0].n;
    if (count >= LABELS_MAX) throw new Refusal(409, "too_many_labels", `a workspace has at most ${LABELS_MAX} labels`);
    await unit.db.query("INSERT INTO labels (id, workspace_id, name, folded, color, created_at) VALUES ($1, $2, $3, $4, $5, $6)", [id, workspaceId, name, name.toLowerCase(), color, Date.now()]);
    const label = { id, name, color };
    await unit.emit(workspaceId, "label.created", label);
    return label;
  });
}

export async function changeLabel(feed: Feed, workspaceId: string, userId: string, labelId: string, change: { name?: string; color?: string }): Promise<Label> {
  return writing(feed, workspaceId, userId, async (unit) => {
    const held = (await unit.db.query("SELECT * FROM labels WHERE id = $1 AND workspace_id = $2", [labelId, workspaceId])).rows[0];
    if (held === undefined) throw notFound();
    const name = change.name ?? held.name;
    await requireFree(unit, workspaceId, name, labelId);
    const { rows } = await unit.db.query("UPDATE labels SET name = $2, folded = $3, color = $4 WHERE id = $1 RETURNING *", [labelId, name, name.toLowerCase(), change.color ?? held.color]);
    const label = labelOf(rows[0]);
    await unit.emit(workspaceId, "label.changed", label);
    return label;
  });
}

export async function deleteLabel(feed: Feed, workspaceId: string, userId: string, labelId: string): Promise<void> {
  await writing(feed, workspaceId, userId, async (unit) => {
    if ((await unit.db.query("SELECT 1 FROM labels WHERE id = $1 AND workspace_id = $2", [labelId, workspaceId])).rowCount === 0) throw notFound();
    await unit.db.query("DELETE FROM task_labels WHERE label_id = $1", [labelId]);
    await unit.db.query("DELETE FROM labels WHERE id = $1", [labelId]);
    await unit.emit(workspaceId, "label.deleted", { id: labelId });
  });
}
