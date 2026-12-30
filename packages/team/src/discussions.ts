import type pg from "pg";
import { actorSight, authorOf, type Actor, readsTyped } from "./actor.js";
import { bare, masked } from "./answer.js";
import { transaction } from "./db.js";
import { blocked, chainAfter, mayStart, overChain, type Outcome, type Placed } from "./dispatch.js";
import { cancelThread } from "./docruns.js";
import { docView, forbidden, heldDoc, holdFiles, personSees, scopeOf, writing } from "./docsight.js";
import { guest, sightOf } from "./sight.js";
import type { Feed, Unit } from "./feed.js";
import type { Tell } from "./members.js";
import { mentionsOf } from "./mentions.js";
import { docCommented } from "./notify.js";
import { badRequest, clean, newId, notFound, Refusal } from "./refusal.js";
import { cutOffLine } from "./prompt.js";
import { announceRun, queueRun, runOf, stampStop, type Run } from "./runs.js";
import { asTyped, longerThan } from "./text.js";
import { agentsIn } from "./routing.js";

/** A document's discussions: what is said, whom that starts, and what a finished run says back. */

const TEXT_MAX = 20_000;
const QUOTE_MAX = 4_000;
const BESIDE = 64;
const FINISHED_MAX = 200;
const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";

export interface DocComment {
  id: string;
  docId: string;
  parentId: string | null;
  replyTo: string | null;
  by: { type: "person" | "agent"; id: string };
  text: string;
  quote: string | null;
  prefix: string | null;
  suffix: string | null;
  runId: string | null;
  createdAt: number;
  resolved: { at: number; by: string } | null;
}

const commentOf = (row: pg.QueryResultRow): DocComment => ({
  id: row.id,
  docId: row.doc_id,
  parentId: row.parent_id,
  replyTo: row.reply_to,
  by: { type: row.by_type, id: row.by_id },
  text: row.text,
  quote: row.quote,
  prefix: row.prefix,
  suffix: row.suffix,
  runId: row.run_id,
  createdAt: Number(row.created_at),
  resolved: row.resolved_at === null ? null : { at: Number(row.resolved_at), by: row.resolved_by },
});

const changed = (unit: Unit, doc: pg.QueryResultRow): Promise<void> => unit.emit(doc.workspace_id, "doc.comments", { docId: doc.id }, scopeOf(doc as never));

async function commentIn(db: pg.PoolClient, docId: string, id: string): Promise<pg.QueryResultRow | undefined> {
  return (await db.query("SELECT * FROM doc_comments WHERE id = $1 AND doc_id = $2", [id, docId])).rows[0];
}

export async function listDiscussion(pool: pg.Pool, workspaceId: string, actor: Actor, docId: string): Promise<{ comments: DocComment[] }> {
  return transaction(
    pool,
    async (db) => {
      await heldDoc(db, await docView(db, workspaceId, actor), docId);
      const said = (await db.query("SELECT * FROM doc_comments WHERE doc_id = $1 ORDER BY ord", [docId])).rows.map(commentOf);
      return { comments: readsTyped(actor) ? said.map((one) => (one.by.type === "person" ? { ...one, text: asTyped(one.text) } : one)) : said };
    },
    reading,
  );
}

interface Said {
  parent: pg.QueryResultRow | null;
  by: { type: "person" | "agent"; id: string };
  text: string;
  quote?: string | null;
  prefix?: string | null;
  suffix?: string | null;
  runId: string | null;
}

/** `parent` is the comment answered; a thread is one level under its first. */
async function write(unit: Unit, doc: pg.QueryResultRow, said: Said): Promise<pg.QueryResultRow> {
  const { rows } = await unit.db.query(
    "INSERT INTO doc_comments (id, workspace_id, doc_id, parent_id, reply_to, by_type, by_id, text, quote, prefix, suffix, run_id, created_at) " +
      "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *",
    [
      newId("dc"),
      doc.workspace_id,
      doc.id,
      said.parent === null ? null : (said.parent.parent_id ?? said.parent.id),
      said.parent?.id ?? null,
      said.by.type,
      said.by.id,
      said.text,
      said.quote ?? null,
      said.prefix ?? null,
      said.suffix ?? null,
      said.runId,
      Date.now(),
    ],
  );
  const row = rows[0] as pg.QueryResultRow;
  await changed(unit, doc);
  await docCommented(unit, doc, row);
  return row;
}

/** Whom a comment calls, before anything is asked about them. */
async function chosen(db: pg.PoolClient, comment: pg.QueryResultRow, answered: pg.QueryResultRow | null): Promise<string[]> {
  const mentions = mentionsOf(comment.text);
  const named = [...new Set(agentsIn(mentions))];
  if (comment.by_type === "agent") return named.filter((id) => id !== comment.by_id);
  if (named.length > 0 || mentions.length > 0 || answered === null) return named;
  if (answered.by_type === "agent") return [answered.by_id];
  const last = await db.query(
    "SELECT agent_id FROM (SELECT agent_id, queued_at AS at FROM runs WHERE doc_id = $1 AND thread = $2 " +
      "UNION ALL SELECT by_id, created_at FROM doc_comments WHERE (id = $2 OR parent_id = $2) AND by_type = 'agent') x ORDER BY at DESC LIMIT 1",
    [comment.doc_id, comment.parent_id],
  );
  return last.rows.map((row) => row.agent_id as string);
}

interface Wanted {
  agent: Placed;
  comment: pg.QueryResultRow;
  initiator: string;
  chain: number;
  byRun: string | null;
}

/** Folds the comment into the queued run of (agent, thread), or queues one. */
async function startOn(unit: Unit, doc: pg.QueryResultRow, wanted: Wanted, tell: Tell): Promise<Outcome> {
  const { agent, comment } = wanted;
  const thread = comment.parent_id ?? comment.id;
  const queued = (await unit.db.query("SELECT * FROM runs WHERE doc_id = $1 AND agent_id = $2 AND thread = $3 AND status = 'queued' ORDER BY ord DESC LIMIT 1", [doc.id, agent.id, thread])).rows[0];
  if (queued !== undefined) {
    const plan = [...(queued.plan as string[]), comment.id];
    const people = await unit.db.query("SELECT 1 FROM doc_comments WHERE id = ANY($1) AND by_type = 'person' LIMIT 1", [plan]);
    const chain = people.rowCount === 0 ? Math.max(queued.chain, wanted.chain) : 1;
    const { rows } = await unit.db.query("UPDATE runs SET plan = $2, trigger_id = $3, started_by = $4, stoppers = array_append(array_remove(stoppers, $4), $4), chain = $5 WHERE id = $1 RETURNING *", [queued.id, plan, comment.id, wanted.initiator, chain]);
    await announceRun(unit, doc.workspace_id, runOf(rows[0]));
    return { type: "agent", id: agent.id, status: "coalesced", reason: null, runId: queued.id };
  }
  let run = await queueRun(unit, doc.workspace_id, null, agent, wanted.initiator, tell.notify, {
    docId: doc.id,
    trigger: comment.id,
    plan: [comment.id],
    thread,
    chain: wanted.chain,
    byRun: wanted.byRun,
    cause: "comment",
  });
  const able = (await unit.db.query("SELECT docs FROM machines WHERE id = $1", [agent.machineId])).rows[0]?.docs === true;
  if (!able) {
    const { rows } = await unit.db.query("UPDATE runs SET status = 'failed', error_code = 'machine_outdated', error_message = $2, finished_at = $3 WHERE id = $1 RETURNING *", [
      run.id,
      "the agent's machine has to be updated before it can work on documents",
      Date.now(),
    ]);
    run = runOf(rows[0]);
  }
  await announceRun(unit, doc.workspace_id, run);
  return able ? { type: "agent", id: agent.id, status: "queued", reason: null, runId: run.id } : blocked(agent.id, "machine_outdated");
}

/** Answers for each agent mentioned, and for each other one it could not start; a guest is told nothing. */
async function call(unit: Unit, doc: pg.QueryResultRow, comment: pg.QueryResultRow, answered: pg.QueryResultRow | null, tell: Tell): Promise<Outcome[]> {
  const agents = await chosen(unit.db, comment, answered);
  if (agents.length === 0) return [];
  let initiator = comment.by_id as string;
  let chain = 1;
  let byRun: string | null = null;
  if (comment.by_type === "agent") {
    const run = (await unit.db.query("SELECT started_by FROM runs WHERE id = $1", [comment.run_id])).rows[0];
    if (run === undefined) return [];
    initiator = run.started_by;
    byRun = comment.run_id;
    chain = await chainAfter(unit.db, comment.run_id);
  } else {
    const sight = await sightOf(unit.db, doc.workspace_id, initiator);
    if (sight === null || guest(sight)) return [];
  }
  if (await overChain(unit.db, doc.workspace_id, chain)) return agents.map((id) => blocked(id, "chain_limit"));
  const named = new Set(agentsIn(mentionsOf(comment.text)));
  const outcomes: Outcome[] = [];
  for (const agentId of agents) {
    const may = await mayStart(unit.db, doc.workspace_id, agentId, initiator, null);
    if ("reason" in may) {
      outcomes.push(blocked(agentId, may.reason));
      continue;
    }
    if (doc.visibility === "private") {
      const owner = (await unit.db.query("SELECT owner_id FROM machines WHERE id = $1", [may.agent.machineId])).rows[0]?.owner_id;
      if (doc.owner_id !== initiator || owner !== initiator) {
        outcomes.push(blocked(agentId, "target_unavailable"));
        continue;
      }
    }
    const outcome = await startOn(unit, doc, { agent: may.agent, comment, initiator, chain, byRun }, tell);
    if (named.has(agentId) || outcome.status === "blocked") outcomes.push(outcome);
  }
  return outcomes;
}

/** A string of the body, cut to the side of `text` that is next to the quote. */
function beside(value: unknown, what: string, side: "before" | "after"): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw badRequest(`${what} must be a string`);
  const points = [...clean(value)];
  return (side === "before" ? points.slice(-BESIDE) : points.slice(0, BESIDE)).join("");
}

export async function postDocComment(feed: Feed, workspaceId: string, actor: Actor, docId: string, wanted: Record<string, unknown>, tell: Tell): Promise<{ comment: DocComment; outcomes: Outcome[] }> {
  return writing(feed, workspaceId, actor, async (unit, view) => {
    const doc = await heldDoc(unit.db, view, docId);
    const parentId = wanted["parentId"] ?? null;
    if (actor.run !== null && parentId === null) throw forbidden(view);
    if (typeof wanted["text"] !== "string") throw badRequest("text must be a string");
    const text = clean(wanted["text"]).trim();
    if (text === "" || longerThan(text, TEXT_MAX)) throw badRequest(`text must be 1 to ${TEXT_MAX} characters`);
    const quoted = wanted["quote"] ?? "";
    if (typeof quoted !== "string") throw badRequest("quote must be a string");
    const quote = clean(quoted);
    if (longerThan(quote, QUOTE_MAX)) throw badRequest(`quote is at most ${QUOTE_MAX} characters`);
    const parent = parentId === null ? null : typeof parentId === "string" && /^\w{1,100}$/.test(parentId) ? ((await commentIn(unit.db, docId, parentId)) ?? undefined) : undefined;
    if (parent === undefined) throw new Refusal(400, "bad_parent", "there is no such comment to answer on this document");
    const anchored = parent === null && quote !== "";
    const prefix = beside(wanted["prefix"], "prefix", "before");
    const suffix = beside(wanted["suffix"], "suffix", "after");
    if (actor.run === null) await unit.db.query("UPDATE docs SET person_mark = nextval(pg_get_serial_sequence('runs', 'ord')) WHERE id = $1", [docId]);
    const row = await write(unit, doc, {
      parent,
      by: authorOf(actor),
      text,
      quote: anchored ? quote : null,
      prefix: anchored ? prefix : null,
      suffix: anchored ? suffix : null,
      runId: actor.run?.id ?? null,
    });
    await holdFiles(unit.db, view, docId, text);
    return { comment: commentOf(row), outcomes: await call(unit, doc, row, parent, tell) };
  });
}

export async function deleteDocComment(feed: Feed, workspaceId: string, actor: Actor, docId: string, commentId: string, tell: Tell): Promise<void> {
  await writing(feed, workspaceId, actor, async (unit, view) => {
    const doc = await heldDoc(unit.db, view, docId);
    const row = await commentIn(unit.db, docId, commentId);
    if (row === undefined) throw notFound();
    if (actor.run !== null || row.by_type !== "person" || row.by_id !== view.userId) throw forbidden(view);
    await unit.db.query("DELETE FROM doc_comments WHERE id = $1 OR parent_id = $1", [commentId]);
    if (row.parent_id === null) await cancelThread(unit, workspaceId, docId, commentId, tell);
    await changed(unit, doc);
  });
}

export async function resolveDiscussion(feed: Feed, workspaceId: string, actor: Actor, docId: string, commentId: string, resolved: boolean): Promise<DocComment> {
  return writing(feed, workspaceId, actor, async (unit, view) => {
    const doc = await heldDoc(unit.db, view, docId);
    const row = await commentIn(unit.db, docId, commentId);
    if (row === undefined) throw notFound();
    if (actor.run !== null) throw forbidden(view);
    if (row.parent_id !== null) throw badRequest("only a thread's first comment is resolved");
    if ((row.resolved_at !== null) === resolved) return commentOf(row);
    const { rows } = await unit.db.query("UPDATE doc_comments SET resolved_at = $2, resolved_by = $3 WHERE id = $1 RETURNING *", [commentId, resolved ? Date.now() : null, resolved ? view.userId : null]);
    await changed(unit, doc);
    return commentOf(rows[0]);
  });
}

export async function docRuns(pool: pg.Pool, workspaceId: string, actor: Actor, docId: string): Promise<{ runs: Run[] }> {
  return transaction(
    pool,
    async (db) => {
      await heldDoc(db, await docView(db, workspaceId, actor), docId);
      const live = "status IN ('queued', 'claimed', 'waiting_folder', 'running')";
      const { rows } = await db.query(
        `SELECT * FROM (SELECT * FROM runs WHERE doc_id = $1 AND ${live} UNION ALL ` +
          `(SELECT * FROM runs WHERE doc_id = $1 AND NOT ${live} ORDER BY ord DESC LIMIT ${FINISHED_MAX})) x ORDER BY ord DESC`,
        [docId],
      );
      return { runs: await stampStop(db, await actorSight(db, workspaceId, actor), rows.map(runOf)) };
    },
    reading,
  );
}

/** A run that succeeded and said nothing in its thread has its words posted there; this starts nobody. */
export async function docAnswer(unit: Unit, run: pg.QueryResultRow, text: string): Promise<void> {
  if (text.trim() === "" || bare(text)) return;
  const doc = (await unit.db.query("SELECT * FROM docs WHERE id = $1", [run.doc_id])).rows[0];
  if (doc === undefined) return;
  const thread = await commentIn(unit.db, doc.id, run.thread);
  if (thread === undefined) return;
  const owner = (await unit.db.query("SELECT owner_id FROM machines WHERE id = $1", [run.machine_id])).rows[0]?.owner_id;
  for (const person of [run.started_by, owner]) if (!(await personSees(unit.db, run.workspace_id, person, doc as never))) return;
  const spoke = await unit.db.query("SELECT 1 FROM doc_comments WHERE run_id = $1 AND (id = $2 OR parent_id = $2) LIMIT 1", [run.id, run.thread]);
  if (spoke.rowCount !== 0) return;
  const trigger = run.trigger_id === null ? undefined : await commentIn(unit.db, doc.id, run.trigger_id);
  const points = [...clean(masked(text)).trim()];
  await write(unit, doc, { parent: trigger ?? thread, by: { type: "agent", id: run.agent_id }, text: points.slice(0, TEXT_MAX).join(""), runId: run.id });
}

/** The first message of a document's run; the document itself is not in it. */
export async function docPrompt(db: pg.PoolClient, row: pg.QueryResultRow): Promise<string> {
  const thread = (await db.query("SELECT quote FROM doc_comments WHERE id = $1", [row.thread])).rows[0];
  const { rows } = await db.query(
    "SELECT c.id, c.text, c.by_type, COALESCE(p.name, a.name, '') AS name FROM doc_comments c " +
      "LEFT JOIN people p ON c.by_type = 'person' AND p.id = c.by_id LEFT JOIN agents a ON c.by_type = 'agent' AND a.id = c.by_id WHERE c.id = ANY($1) ORDER BY c.ord",
    [row.plan],
  );
  const parts = [row.instructions, `Document "${row.doc_title}" (id ${row.doc_id})`];
  if (thread?.quote != null) parts.push(`The discussion is about this text of the document:\n${String(thread.quote).replace(/^/gm, "> ")}`);
  if (rows.length > 0) parts.push("Comments to answer, oldest first:", ...rows.map((one) => `[${one.id}] ${one.name || one.by_type}:\n${one.by_type === "person" ? asTyped(one.text) : one.text}`));
  parts.push(
    "You were called in a discussion on a shared document. Read the document with team_doc_read and the discussion with team_doc_comments, do what is asked, " +
      "and change the document only if you are asked to, preferably with team_doc_edit. " +
      `Reply in this thread with team_doc_reply and replyTo ${row.trigger_id}.`,
  );
  parts.push(await cutOffLine(db, row));
  return parts.filter((part) => part !== "").join("\n\n");
}
