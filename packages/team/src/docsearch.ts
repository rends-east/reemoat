import type pg from "pg";
import type { Actor } from "./actor.js";
import { transaction } from "./db.js";
import { docOf, scopeAsked, scoped } from "./docs.js";
import { AUTHOR, docView } from "./docsight.js";
import { badRequest, clean, Refusal } from "./refusal.js";

/** Finding documents by their title and text, among those the reader sees. */

const SEARCH_MS = 8_000;
const Q_MAX = 200;
const EXCERPT = 200;
const BEFORE = 60;

/** `%`, `_` and `\` stand for themselves. */
const literal = (text: string): string => text.replace(/[\\%_]/g, "\\$&");

function excerpt(text: string, needles: string[]): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const lower = flat.toLowerCase();
  const at = needles.map((needle) => lower.indexOf(needle.toLowerCase())).find((i) => i >= 0) ?? 0;
  const from = Math.max(0, at - BEFORE);
  // A surrogate pair cut by either end is mended.
  return clean(flat.slice(from, from + EXCERPT));
}

export async function searchDocs(
  pool: pg.Pool,
  workspaceId: string,
  actor: Actor,
  wanted: { q: string | undefined; scope: string | undefined; limit: number; offset: number },
): Promise<{ docs: unknown[] }> {
  try {
    return await transaction(
      pool,
      async (db) => {
        const view = await docView(db, workspaceId, actor);
        const q = clean(wanted.q ?? "").trim();
        if (q === "" || q.length > Q_MAX) throw badRequest(`q must be 1 to ${Q_MAX} characters`);
        // The database stops the query itself.
        await db.query(`SET LOCAL statement_timeout = ${SEARCH_MS}`);
        const words = [...new Set(q.split(/\s+/))];
        const params: unknown[] = [workspaceId];
        const seen = scoped(view, params, "d", scopeAsked(wanted.scope, actor));
        const bind = (value: unknown): string => `$${params.push(value)}`;
        const all = bind(words.map((word) => `%${literal(word)}%`));
        const phrase = bind(`%${literal(q)}%`);
        const prefix = bind(`${literal(q)}%`);
        const exact = bind(q);
        const rank = `CASE WHEN lower(d.title) = lower(${exact}) THEN 0 WHEN d.title ILIKE ${prefix} THEN 1 WHEN d.title ILIKE ${phrase} THEN 2 WHEN d.title ILIKE ALL(${all}) THEN 3 WHEN d.content ILIKE ${phrase} THEN 4 ELSE 5 END`;
        const matches = `SELECT d.id, d.updated_at, ${rank} AS rank FROM docs d WHERE d.workspace_id = $1 AND ${seen} AND NOT EXISTS (SELECT 1 FROM unnest(${all}::text[]) word WHERE NOT (d.title ILIKE word OR d.content ILIKE word))`;
        const sql =
          `SELECT d.*, h.owner_id AS author_owner, m.rank, m.rank > 3 AND d.content ILIKE ANY(${all}) AS inside FROM (${matches} ORDER BY rank, updated_at DESC, id LIMIT ${bind(wanted.limit)} OFFSET ${bind(wanted.offset)}) m ` +
          `JOIN docs d ON d.id = m.id ${AUTHOR("d")} ORDER BY m.rank, m.updated_at DESC, m.id`;
        const { rows } = await db.query(sql, params);
        return { docs: rows.map((row) => ({ ...docOf(view, row), where: row.inside ? "content" : "title", excerpt: row.inside ? excerpt(row.content, [q, ...words]) : null })) };
      },
      "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
    );
  } catch (error) {
    if ((error as { code?: unknown }).code === "57014") throw new Refusal(503, "search_too_slow", "that search took too long");
    throw error;
  }
}
