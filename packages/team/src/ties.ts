import type pg from "pg";
import { Refusal } from "./refusal.js";

/** What tasks are to each other: the links, what each reader is shown of them, and which links may not be. */

export const closed = (status: string): boolean => status === "done" || status === "cancelled";
const OPEN = "status NOT IN ('done', 'cancelled')";

/** A task named by another: its id, its project and whether it is closed. */
export type Ref = [id: string, project: string | null, closed: boolean];

export interface Links {
  parent: Ref | null;
  original: Ref | null;
  blockers: Ref[];
  children: Ref[];
  /** A sibling of a lower stage is open. */
  staged: boolean;
}

export const waitingOf = (links: Links): boolean => links.staged || links.blockers.some((one) => !one[2]);

/** The links as somebody reads them: `sees` says whether they see a task in that project. */
export function shownLinks(links: Links, sees: (project: string | null) => boolean) {
  const children = links.children.filter((one) => sees(one[1]));
  return {
    parentId: links.parent !== null && sees(links.parent[1]) ? links.parent[0] : null,
    duplicateOf: links.original !== null && sees(links.original[1]) ? links.original[0] : null,
    blockedBy: links.blockers.filter((one) => sees(one[1])).map((one) => one[0]),
    hiddenBlockers: links.blockers.filter((one) => !sees(one[1]) && !one[2]).length,
    waiting: waitingOf(links),
    children: { total: children.length, closed: children.filter((one) => one[2]).length },
  };
}

const ref = (row: pg.QueryResultRow): Ref => [row.id, row.project_id, closed(row.status)];

/** The links of many tasks in a fixed number of queries. */
export async function linksOf(db: pg.PoolClient, ids: string[]): Promise<Map<string, Links>> {
  const found = new Map<string, Links>(ids.map((id) => [id, { parent: null, original: null, blockers: [], children: [], staged: false }]));
  const blockers = await db.query(
    "SELECT b.task_id AS of, t.id, t.project_id, t.status FROM task_blockers b JOIN tasks t ON t.id = b.blocker_id WHERE b.task_id = ANY($1) ORDER BY b.ord",
    [ids],
  );
  for (const row of blockers.rows) found.get(row.of)?.blockers.push(ref(row));
  const parents = await db.query("SELECT c.id AS of, p.id, p.project_id, p.status FROM tasks c JOIN tasks p ON p.id = c.parent_id WHERE c.id = ANY($1)", [ids]);
  for (const row of parents.rows) (found.get(row.of) as Links).parent = ref(row);
  const originals = await db.query("SELECT c.id AS of, p.id, p.project_id, p.status FROM tasks c JOIN tasks p ON p.id = c.duplicate_of WHERE c.id = ANY($1)", [ids]);
  for (const row of originals.rows) (found.get(row.of) as Links).original = ref(row);
  const children = await db.query("SELECT parent_id AS of, id, project_id, status FROM tasks WHERE parent_id = ANY($1) ORDER BY number", [ids]);
  for (const row of children.rows) found.get(row.of)?.children.push(ref(row));
  const staged = await db.query(
    `SELECT c.id FROM tasks c WHERE c.id = ANY($1) AND c.stage IS NOT NULL AND EXISTS (SELECT 1 FROM tasks s WHERE s.parent_id = c.parent_id AND s.stage < c.stage AND s.${OPEN})`,
    [ids],
  );
  for (const row of staged.rows) (found.get(row.id) as Links).staged = true;
  return found;
}

export async function isWaiting(db: pg.PoolClient, taskId: string): Promise<boolean> {
  return waitingOf((await linksOf(db, [taskId])).get(taskId) as Links);
}

const cycle = (): Refusal => new Refusal(400, "task_cycle", "that would make tasks wait on or contain themselves");

/**
 * Judges the links as they now are around a task just written, seen or not, under the workspace's lock;
 * a refusal takes the whole write back.
 */
export async function requireNoCircle(db: pg.PoolClient, taskId: string): Promise<void> {
  const above =
    "above(id) AS (SELECT parent_id FROM tasks WHERE id = $1 AND parent_id IS NOT NULL " +
    "UNION SELECT t.parent_id FROM above a JOIN tasks t ON t.id = a.id WHERE t.parent_id IS NOT NULL)";
  const below = "below(id) AS (SELECT $1::text UNION SELECT t.id FROM below b JOIN tasks t ON t.parent_id = b.id)";
  // A task inside itself, or waiting on what it is inside of or holds.
  const nested = await db.query(
    `WITH RECURSIVE ${above}, ${below} SELECT 1 FROM above WHERE id = $1 ` +
      "UNION ALL SELECT 1 FROM task_blockers k WHERE k.task_id = $1 AND (k.blocker_id IN (SELECT id FROM above) OR k.blocker_id IN (SELECT id FROM below)) " +
      "UNION ALL SELECT 1 FROM task_blockers k WHERE (k.task_id IN (SELECT id FROM below) AND k.blocker_id IN (SELECT id FROM above)) " +
      "OR (k.task_id IN (SELECT id FROM above) AND k.blocker_id IN (SELECT id FROM below)) LIMIT 1",
    [taskId],
  );
  if (nested.rowCount !== 0) throw cycle();
  // Waiting goes by blockers and by stages; every new edge touches this task, so any new circle passes through it.
  const next = (id: string): string =>
    `SELECT blocker_id AS id FROM task_blockers WHERE task_id = ${id} ` +
    `UNION ALL SELECT s.id FROM tasks c JOIN tasks s ON s.parent_id = c.parent_id AND s.stage < c.stage WHERE c.id = ${id}`;
  const round = await db.query(
    `WITH RECURSIVE waits(id) AS (SELECT e.id FROM (${next("$1")}) e UNION SELECT e.id FROM waits w CROSS JOIN LATERAL (${next("w.id")}) e) SELECT 1 FROM waits WHERE id = $1`,
    [taskId],
  );
  if (round.rowCount !== 0) throw cycle();
}

/** The tasks whose shown values a write of `taskId` may change, the parent it is going under included. */
export async function around(db: pg.PoolClient, taskId: string, newParent: string | null): Promise<string[]> {
  const { rows } = await db.query(
    "WITH homes(id) AS (SELECT parent_id FROM tasks WHERE id = $1 AND parent_id IS NOT NULL UNION SELECT $2::text WHERE $2::text IS NOT NULL) " +
      "SELECT $1::text AS id UNION SELECT task_id FROM task_blockers WHERE blocker_id = $1 " +
      "UNION SELECT id FROM tasks WHERE parent_id = $1 OR duplicate_of = $1 UNION SELECT id FROM homes UNION SELECT id FROM tasks WHERE parent_id IN (SELECT id FROM homes)",
    [taskId, newParent],
  );
  return rows.map((row) => row.id as string);
}
