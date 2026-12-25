import type pg from "pg";
import { actorSight, type Actor } from "./actor.js";
import { transaction } from "./db.js";
import { clean, Refusal } from "./refusal.js";
import { taskCondition, type Sight } from "./sight.js";
import { loadRows, viewed, type Task } from "./tasks.js";

/** Finding tasks by their title, description and comments, among those the reader sees. */

const SEARCH_MS = 8_000;
const EXCERPT = 200;
const BEFORE = 60;

export interface Search {
  q: string;
  closed: boolean;
  projectId: string | null;
  limit: number;
  offset: number;
}

export interface Hit {
  task: Task;
  where: "title" | "description" | "comment";
  excerpt: string | null;
}

/** `%`, `_` and `\` stand for themselves. */
const literal = (text: string): string => text.replace(/[\\%_]/g, "\\$&");

const LIVE_COMMENT = "c.task_id = s.id AND NOT c.deleted AND c.author_type <> 'system'";

function excerpt(text: string, needles: string[]): string {
  const flat = text.replace(/\[([^\]]*)\]\(mention:\/\/[^)]*\)/g, "$1").replace(/\s+/g, " ").trim();
  const lower = flat.toLowerCase();
  const at = needles.map((needle) => lower.indexOf(needle.toLowerCase())).find((i) => i >= 0) ?? 0;
  const from = Math.max(0, at - BEFORE);
  // A surrogate pair cut by either end is mended.
  return clean(flat.slice(from, from + EXCERPT));
}

async function ranked(db: pg.PoolClient, sight: Sight, search: Search): Promise<pg.QueryResultRow[]> {
  const words = [...new Set(search.q.split(/\s+/))];
  const digits = /^\d{1,9}$/.test(search.q);
  const params: unknown[] = [sight.workspaceId];
  const seen = taskCondition(sight, params, "t.project_id");
  const bind = (value: unknown): string => `$${params.push(value)}`;
  const open = search.closed ? "" : "AND t.status NOT IN ('done', 'cancelled')";
  const project = search.projectId === null ? "" : `AND t.project_id = ${bind(search.projectId)}`;
  const from = `SELECT t.* FROM tasks t WHERE t.workspace_id = $1 AND ${seen} ${open} ${project}`;
  // A full key names one task and nothing is searched for.
  const key = new RegExp(`^${sight.prefix}-(\\d{1,9})$`, "i").exec(search.q)?.[1];
  if (key !== undefined) {
    if (search.offset > 0) return [];
    return (await db.query(`SELECT s.*, 'title' AS found, NULL AS comment FROM (${from}) s WHERE s.number = ${bind(Number(key))}`, params)).rows;
  }
  const phrase = bind(`%${literal(search.q)}%`);
  const prefix = bind(`${literal(search.q)}%`);
  const all = bind(words.map((word) => `%${literal(word)}%`));
  const exact = bind(search.q);
  const number = bind(digits ? Number(search.q) : null);
  // Digits alone are not looked for in comments.
  const comments = digits ? "AND false" : "";
  const comment = (test: string): string => `(SELECT c.text FROM comments c WHERE ${LIVE_COMMENT} ${comments} AND ${test} ORDER BY c.ord DESC LIMIT 1)`;
  const scattered =
    `NOT EXISTS (SELECT 1 FROM unnest(${all}::text[]) word WHERE NOT (s.title ILIKE word OR s.description ILIKE word ` +
    `OR EXISTS (SELECT 1 FROM comments c WHERE ${LIVE_COMMENT} ${comments} AND c.text ILIKE word)))`;
  const matches =
    `SELECT s.*, s.title ILIKE ${prefix} AS t_prefix, s.title ILIKE ${phrase} AS t_phrase, s.title ILIKE ALL(${all}) AS t_all, ` +
    `s.description ILIKE ${phrase} AS d_phrase, s.description ILIKE ALL(${all}) AS d_all, ` +
    `${comment(`c.text ILIKE ${phrase}`)} AS c_phrase, ${comment(`c.text ILIKE ALL(${all})`)} AS c_all, ` +
    `${comment(`c.text ILIKE ANY(${all})`)} AS c_any, s.title ILIKE ANY(${all}) AS t_any, s.description ILIKE ANY(${all}) AS d_any, ` +
    `COALESCE(s.number = ${number}::int, false) AS numbered, (lower(s.title) = lower(${exact}) AND s.title !~ '[_%\\\\]') AS titled ` +
    `FROM (${from}) s WHERE COALESCE(s.number = ${number}::int, false) OR ${scattered}`;
  const tier =
    "CASE WHEN t_prefix THEN 60 WHEN t_phrase THEN 55 WHEN t_all THEN 48 WHEN d_phrase THEN 32 WHEN d_all THEN 28 " +
    "WHEN c_phrase IS NOT NULL THEN 22 WHEN c_all IS NOT NULL THEN 18 ELSE 14 END";
  // Half of the freshness is left after two weeks.
  const fresh = `30.0 * 14 / (14 + GREATEST(0, ${bind(Date.now())}::bigint - updated_at) / 86400000.0)`;
  const busy = "CASE status WHEN 'in_progress' THEN 4 WHEN 'todo' THEN 2 ELSE 0 END";
  const found =
    "CASE WHEN numbered OR t_phrase OR t_all THEN 'title' WHEN d_phrase OR d_all THEN 'description' WHEN c_phrase IS NOT NULL OR c_all IS NOT NULL THEN 'comment' " +
    "WHEN t_any THEN 'title' WHEN d_any THEN 'description' ELSE 'comment' END";
  const sql =
    `SELECT m.*, ${found} AS found, COALESCE(c_phrase, c_all, c_any) AS comment FROM (${matches}) m ` +
    `ORDER BY numbered DESC, titled DESC, (status = 'cancelled' AND NOT numbered AND NOT titled), ${tier} + ${fresh} + ${busy} DESC, number DESC ` +
    `LIMIT ${bind(search.limit + 1)} OFFSET ${bind(search.offset)}`;
  return (await db.query(sql, params)).rows;
}

export async function searchTasks(pool: pg.Pool, workspaceId: string, actor: Actor, search: Search): Promise<{ tasks: Hit[]; more: boolean }> {
  try {
    return await transaction(
      pool,
      async (db) => {
        const sight = await actorSight(db, workspaceId, actor);
        // The database stops the query itself.
        await db.query(`SET LOCAL statement_timeout = ${SEARCH_MS}`);
        const rows = await ranked(db, sight, search);
        const shown = rows.slice(0, search.limit);
        const tasks = await viewed(db, sight, await loadRows(db, sight.prefix, shown));
        const needles = [search.q, ...search.q.split(/\s+/)];
        const hits = shown.map((row, i): Hit => {
          const text = row.found === "description" ? row.description : row.found === "comment" ? row.comment : null;
          return { task: tasks[i] as Task, where: row.found, excerpt: text === null ? null : excerpt(text, needles) };
        });
        return { tasks: hits, more: rows.length > search.limit };
      },
      "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
    );
  } catch (error) {
    if ((error as { code?: unknown }).code === "57014") throw new Refusal(503, "search_too_slow", "that search took too long");
    throw error;
  }
}
