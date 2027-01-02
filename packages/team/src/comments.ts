import type pg from "pg";
import { happened } from "./wakeevents.js";
import { actorSight, authorOf, enterActor, type Actor, readsTyped } from "./actor.js";
import { transaction } from "./db.js";
import { chosenFor, dispatch, personActed, withdraw, type Outcome } from "./dispatch.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { attach, discard } from "./files.js";
import type { Tell } from "./members.js";
import { mentionsOf, type Mention } from "./mentions.js";
import { autoArchive, edited, questionClosed } from "./notify.js";
import { answerGone } from "./questions.js";
import { notFound, Refusal } from "./refusal.js";
import { announceRun, runOf, stampStop } from "./runs.js";
import { guest, need, seenComment, type Sight } from "./sight.js";
import { heldTask } from "./tasks.js";
import type { Store } from "./store.js";
import { endWait, heard, openWait, requireAwaited, rewritten, startersOf, unheard } from "./waits.js";
import { asTyped, longText } from "./text.js";
import { announceComment, announceTask, commentRow, commentsOf, fullComment, writeComment, type Comment } from "./thread.js";

const PAGE = 2_000;
const KEY_MS = 7 * 24 * 60 * 60_000;
const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";
const LIVE = "status IN ('queued', 'claimed', 'waiting_folder', 'running') AND NOT cancelling";

export async function listComments(
  pool: pg.Pool,
  workspaceId: string,
  actor: Actor,
  taskId: string,
  wanted: { thread: string | null; since: number },
): Promise<{ comments: Comment[]; truncated: boolean; seq: number }> {
  return transaction(
    pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      await heldTask(db, sight, taskId);
      const seq = Number((await db.query("SELECT feed_seq FROM workspaces WHERE id = $1", [workspaceId])).rows[0].feed_seq);
      const { rows } = await db.query(
        `SELECT * FROM comments WHERE task_id = $1 AND created_at >= $2 AND ($3::text IS NULL OR top_id = $3) ORDER BY ord DESC LIMIT ${PAGE + 1}`,
        [taskId, wanted.since, wanted.thread],
      );
      const said = (await commentsOf(db, rows.slice(0, PAGE).reverse())).map((comment) => seenComment(sight, comment));
      const comments = readsTyped(actor) ? said.map((one) => (one.author.type === "person" ? { ...one, text: asTyped(one.text) } : one)) : said;
      return { comments, truncated: rows.length > PAGE, seq };
    },
    reading,
  );
}

function written(value: unknown, before: string, carries: boolean): string {
  const text = longText(value, "text", before);
  if (text.trim() === "" && !carries) throw new Refusal(400, "bad_request", "text must not be empty");
  return text;
}

function guestMayNot(sight: Sight, mentions: Mention[]): void {
  if (guest(sight) && mentions.some((one) => one.type !== "member" && one.type !== "squad")) throw new Refusal(403, "guest_mention", "a guest may not call agents or everybody");
}

async function parentOf(db: pg.PoolClient, taskId: string, parentId: string | null): Promise<pg.QueryResultRow | null> {
  if (parentId === null) return null;
  const parent = await commentRow(db, parentId);
  if (parent === undefined || parent.task_id !== taskId) throw new Refusal(400, "bad_parent", "there is no such comment to answer on this task");
  return parent;
}

async function requireMayReply(db: pg.PoolClient, actor: Actor, taskId: string, parentId: string | null): Promise<void> {
  if (actor.run === null || actor.run.taskId !== taskId) return;
  const run = (await db.query("SELECT trigger_id, plan FROM runs WHERE id = $1", [actor.run.id])).rows[0];
  if (run.trigger_id === null || (parentId !== null && (run.plan as string[]).includes(parentId))) return;
  throw new Refusal(409, "reply_not_allowed", `answer under ${run.trigger_id}`);
}

async function requireHeard(db: pg.PoolClient, actor: Actor, taskId: string): Promise<void> {
  if (actor.run === null || actor.run.taskId !== taskId) return;
  if ((await db.query("SELECT 1 FROM runs WHERE id = $1 AND silent", [actor.run.id])).rowCount !== 0) {
    throw new Refusal(409, "squad_no_action", "you recorded that nothing has to be done: this run writes no more on the task");
  }
}

export interface NewComment {
  text: unknown;
  parentId: string | null;
  kind: string;
  suppress: string[];
  key: string | null;
  fileIds: string[];
  waitFor?: string[];
}

export interface Posted {
  comment: Comment;
  outcomes: Outcome[];
  replayed?: true;
}

async function replay(unit: Unit, workspaceId: string, author: string, taskId: string, wanted: NewComment): Promise<pg.QueryResultRow | null> {
  const held = (
    await unit.db.query("SELECT * FROM comment_keys WHERE workspace_id = $1 AND author = $2 AND key = $3 AND created_at > $4", [workspaceId, author, wanted.key, Date.now() - KEY_MS])
  ).rows[0];
  if (held === undefined) return null;
  if (held.task_id !== taskId || held.parent_id !== wanted.parentId || held.kind !== wanted.kind) {
    throw new Refusal(422, "idempotency_mismatch", "this key was used for another comment");
  }
  const row = await commentRow(unit.db, held.comment_id);
  if (row === undefined || row.deleted) throw new Refusal(409, "comment_deleted", "the comment this key made was deleted");
  return row;
}

export async function postComment(feed: Feed, workspaceId: string, actor: Actor, taskId: string, wanted: NewComment, tell: Tell): Promise<Posted> {
  return feed.write(async (unit) => postIn(unit, await enterActor(unit, workspaceId, actor), actor, taskId, wanted, tell));
}

export async function postIn(unit: Unit, sight: Sight, actor: Actor, taskId: string, wanted: NewComment, tell: Tell): Promise<Posted> {
  const workspaceId = sight.workspaceId;
  const task = await heldTask(unit.db, sight, taskId);
  const text = written(wanted.text, "", wanted.fileIds.length > 0);
  const who = authorOf(actor);
  const author = `${who.type}:${who.id}`;
  if (wanted.key !== null) {
    const made = await replay(unit, workspaceId, author, taskId, wanted);
    if (made !== null) return { comment: seenComment(sight, await fullComment(unit.db, made)), outcomes: [], replayed: true };
  }
  const mentions = mentionsOf(text);
  guestMayNot(sight, mentions);
  const parent = await parentOf(unit.db, taskId, wanted.parentId);
  await requireMayReply(unit.db, actor, taskId, wanted.parentId);
  await requireHeard(unit.db, actor, taskId);
  const awaited = actor.run !== null ? [] : await requireAwaited(unit.db, workspaceId, task.project_id, actor.userId, wanted.waitFor ?? []);
  if (actor.run === null && !guest(sight)) await personActed(unit.db, taskId);
  const row = await writeComment(unit, workspaceId, { taskId, parent, author: who, kind: wanted.kind, text, mentions, runId: actor.run?.id ?? null, fileIds: wanted.fileIds });
  if (wanted.key !== null) {
    await unit.db.query(
      "INSERT INTO comment_keys (workspace_id, author, key, comment_id, task_id, parent_id, kind, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) " +
        "ON CONFLICT (workspace_id, author, key) DO UPDATE SET comment_id = $4, task_id = $5, parent_id = $6, kind = $7, created_at = $8",
      [workspaceId, author, wanted.key, row.id, taskId, wanted.parentId, wanted.kind, Date.now()],
    );
  }
  const held = awaited.length === 0 ? [] : await startersOf(unit.db, row, wanted.suppress);
  const outcomes = await dispatch(unit, workspaceId, row, tell, { suppress: [...wanted.suppress, ...held.map((one) => one.agentId)] });
  if (held.length > 0) await openWait(unit, row, awaited, held, wanted.suppress);
  await heard(unit, row);
  if (actor.run === null) {
    const started = outcomes.some((one) => one.status === "queued" || one.status === "coalesced");
    const task = await heldTask(unit.db, sight, taskId);
    await autoArchive(unit, task, actor.userId, ["auto_archive_on_comment", ...(started ? ["auto_archive_on_agent_trigger"] : [])]);
  }
  return { comment: seenComment(sight, await fullComment(unit.db, row)), outcomes };
}

export async function previewComment(
  feed: Feed,
  workspaceId: string,
  userId: string,
  taskId: string,
  wanted: { text: unknown; parentId: string | null; commentId: string | null },
): Promise<{ agents: { id: string; reason: string }[]; outcomes: Outcome[] }> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin", "member");
    await heldTask(unit.db, sight, taskId);
    let edited: pg.QueryResultRow | null = null;
    if (wanted.commentId !== null) {
      edited = (await commentRow(unit.db, wanted.commentId)) ?? null;
      if (edited === null || edited.task_id !== taskId) throw notFound();
    }
    const carries = edited !== null && (await fullComment(unit.db, edited)).files.length > 0;
    const text = written(wanted.text, "", carries);
    const parent = await parentOf(unit.db, taskId, edited === null ? wanted.parentId : edited.parent_id);
    const draft = {
      id: edited?.id ?? "",
      task_id: taskId,
      parent_id: parent?.id ?? null,
      top_id: parent?.top_id ?? edited?.id ?? "",
      author_type: "person",
      author_id: userId,
      text,
      mentions: mentionsOf(text),
      deleted: false,
    };
    const outcomes = await dispatch(unit, workspaceId, draft, { cancel: () => {}, notify: () => {} }, { dry: true });
    const refused = new Set(outcomes.filter((one) => one.status === "blocked").map((one) => one.id));
    const agents = (await chosenFor(unit.db, draft)).filter((one) => !refused.has(one.agentId)).map((one) => ({ id: one.agentId, reason: one.reason }));
    return { agents, outcomes };
  });
}

async function heldComment(db: pg.PoolClient, sight: Sight, commentId: string): Promise<pg.QueryResultRow> {
  const row = await commentRow(db, commentId);
  if (row === undefined || row.workspace_id !== sight.workspaceId) throw notFound();
  await heldTask(db, sight, row.task_id);
  return row;
}

async function carrying(db: pg.PoolClient, commentId: string): Promise<pg.QueryResultRow[]> {
  return (await db.query(`SELECT * FROM runs WHERE $1 = ANY(plan) AND NOT $1 = ANY(heard) AND ${LIVE} ORDER BY ord`, [commentId])).rows;
}

async function unplan(unit: Unit, workspaceId: string, commentId: string): Promise<void> {
  const { rows } = await unit.db.query(
    "UPDATE runs SET plan = array_remove(plan, $1), heard = array_remove(heard, $1), trigger_id = CASE WHEN trigger_id = $1 THEN (array_remove(plan, $1))[cardinality(array_remove(plan, $1))] ELSE trigger_id END " +
      "WHERE workspace_id = $2 AND status = 'queued' AND $1 = ANY(heard) RETURNING *",
    [commentId, workspaceId],
  );
  for (const row of rows) await announceRun(unit, workspaceId, runOf(row));
}

async function rewriteFeed(db: pg.PoolClient, workspaceId: string, commentId: string, now: object, dropped: string[] = []): Promise<void> {
  await db.query(
    "UPDATE feed SET data = ((data::jsonb - $4::text[]) || $3::jsonb)::json WHERE workspace_id = $1 AND kind IN ('comment.created', 'comment.changed') AND data->>'id' = $2",
    [workspaceId, commentId, JSON.stringify(now), dropped],
  );
}

async function takenBack(db: pg.PoolClient, sight: Sight, comment: pg.QueryResultRow, runs: pg.QueryResultRow[]): Promise<pg.QueryResultRow[]> {
  const stamped = await stampStop(db, sight, runs.map(runOf));
  const theirs = "SELECT 1 FROM comments WHERE id = ANY($1) AND id <> $2 AND author_type = 'person' AND author_id <> $3 AND NOT deleted LIMIT 1";
  const [commentId, author] = [comment.id as string, comment.author_type === "person" ? (comment.author_id as string) : sight.userId];
  const alone = (run: pg.QueryResultRow): boolean => comment.author_type !== "person" || (run.stoppers as string[]).every((id) => id === author);
  const taken: pg.QueryResultRow[] = [];
  for (const [at, run] of runs.entries()) {
    if (run.status === "queued" || (stamped[at]!.canStop === true && alone(run) && (await db.query(theirs, [run.plan, commentId, author])).rowCount === 0)) taken.push(run);
  }
  return taken;
}

export async function editComment(
  feed: Feed,
  store: Store | null,
  workspaceId: string,
  userId: string,
  commentId: string,
  wanted: { text: unknown; expectedRevision: number | null; suppress: string[]; fileIds: string[] | null },
  tell: Tell,
): Promise<{ comment: Comment; outcomes: Outcome[] }> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    const held = await heldComment(unit.db, sight, commentId);
    if (held.deleted) throw notFound();
    if (held.author_type !== "person" || held.author_id !== userId) throw new Refusal(403, "comment_author_required", "only its author changes a comment");
    const before = (await fullComment(unit.db, held)).files.map((file) => file.id);
    const files = wanted.fileIds === null ? before : [...new Set(wanted.fileIds)];
    const text = written(wanted.text, held.text, files.length > 0);
    const mentions = mentionsOf(text);
    guestMayNot(sight, mentions);
    if (wanted.expectedRevision !== null && wanted.expectedRevision !== held.revision) throw new Refusal(409, "revision_conflict", "the comment has changed since it was read");
    const refiled = files.length !== before.length || files.some((id) => !before.includes(id));
    const reworded = text !== held.text;
    if (!reworded && !refiled) return { comment: seenComment(sight, await fullComment(unit.db, held)), outcomes: [] };
    if (refiled) {
      await attach(unit.db, workspaceId, { type: "person", id: userId }, files, held.task_id, commentId);
      await discard(unit, store, "comment_id = $1 AND NOT id = ANY($2)", [commentId, files]);
    }
    const { rows } = await unit.db.query("UPDATE comments SET text = $2, mentions = $3, revision = revision + 1, edited_at = $4 WHERE id = $1 RETURNING *", [
      commentId,
      text,
      JSON.stringify(mentions),
      Date.now(),
    ]);
    const now = await fullComment(unit.db, rows[0]);
    await rewriteFeed(unit.db, workspaceId, commentId, { text: now.text, mentions: now.mentions, files: now.files });
    await announceComment(unit, rows[0], "comment.changed");
    const said = (kind: string, ref: string): void => happened(unit, { workspaceId, taskId: held.task_id, actor: { type: "person", id: userId }, runId: null, kind, ref });
    said("comment.edited", commentId);
    for (const file of files) if (!before.includes(file)) said("file.added", file);
    for (const file of before) if (!files.includes(file)) said("file.removed", file);
    if (reworded) await edited(unit, held, rows[0]);
    let outcomes: Outcome[] = [];
    if (reworded && !(await rewritten(unit, rows[0], wanted.suppress))) {
      if (!guest(sight)) await personActed(unit.db, held.task_id);
      await unit.db.query("DELETE FROM held WHERE comment_id = $1", [commentId]);
      await withdraw(unit, workspaceId, await takenBack(unit.db, sight, held, await carrying(unit.db, commentId)), commentId, tell);
      outcomes = await dispatch(unit, workspaceId, rows[0], tell, { suppress: wanted.suppress });
    }
    return { comment: seenComment(sight, await fullComment(unit.db, rows[0])), outcomes };
  });
}

const answered = async (db: pg.PoolClient, commentId: string): Promise<boolean> => (await db.query("SELECT 1 FROM comments WHERE parent_id = $1 LIMIT 1", [commentId])).rowCount !== 0;

export async function deleteComment(feed: Feed, store: Store | null, workspaceId: string, userId: string, commentId: string, tell: Tell): Promise<void> {
  await feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    const held = await heldComment(unit.db, sight, commentId);
    if (held.deleted) throw notFound();
    if (!(held.author_type === "person" && held.author_id === userId)) need(sight, "owner", "admin");
    const runs = await takenBack(unit.db, sight, held, await carrying(unit.db, commentId));
    await unit.db.query("DELETE FROM held WHERE comment_id = $1", [commentId]);
    await discard(unit, store, "comment_id = $1", [commentId]);
    await endWait(unit, held);
    await unheard(unit, held);
    await unplan(unit, workspaceId, commentId);
    const task = await heldTask(unit.db, sight, held.task_id);
    if (held.question !== null) await questionClosed(unit, task, commentId);
    await answerGone(unit, task, commentId);
    await rewriteFeed(unit.db, workspaceId, commentId, { text: "", mentions: [], files: [], deleted: true }, ["question"]);
    if (await answered(unit.db, commentId)) {
      const { rows } = await unit.db.query("UPDATE comments SET deleted = true, text = '', mentions = '[]', resolved_at = NULL, resolved_by = NULL, pinned_at = NULL, pinned_by = NULL, question = NULL WHERE id = $1 RETURNING *", [commentId]);
      await unit.db.query("DELETE FROM reactions WHERE comment_id = $1", [commentId]);
      await announceComment(unit, rows[0], "comment.changed");
    } else {
      let gone: pg.QueryResultRow | undefined = held;
      while (gone !== undefined) {
        await unit.db.query("DELETE FROM comments WHERE id = $1", [gone.id]);
        await announceComment(unit, gone, "comment.deleted");
        const parent: pg.QueryResultRow | undefined = gone.parent_id === null ? undefined : await commentRow(unit.db, gone.parent_id);
        gone = parent?.deleted === true && !(await answered(unit.db, parent.id)) ? parent : undefined;
      }
    }
    happened(unit, { workspaceId, taskId: held.task_id, actor: { type: "person", id: userId }, runId: null, kind: "comment.deleted", ref: commentId });
    await withdraw(unit, workspaceId, runs, commentId, tell);
    await announceTask(unit, workspaceId, held.task_id);
  });
}

export async function resolveComment(feed: Feed, workspaceId: string, userId: string, commentId: string, resolved: boolean): Promise<Comment> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin", "member");
    const held = await heldComment(unit.db, sight, commentId);
    if (held.deleted) throw notFound();
    if (resolved) {
      const others = await unit.db.query("UPDATE comments SET resolved_at = NULL, resolved_by = NULL WHERE top_id = $1 AND id <> $2 AND resolved_at IS NOT NULL RETURNING *", [held.top_id, commentId]);
      for (const other of others.rows) await announceComment(unit, other, "comment.changed");
    }
    const { rows } = await unit.db.query("UPDATE comments SET resolved_at = $2, resolved_by = $3 WHERE id = $1 RETURNING *", [commentId, resolved ? Date.now() : null, resolved ? userId : null]);
    await announceComment(unit, rows[0], "comment.changed");
    happened(unit, { workspaceId, taskId: held.task_id, actor: { type: "person", id: userId }, runId: null, kind: resolved ? "comment.resolved" : "comment.unresolved", ref: commentId });
    return seenComment(sight, await fullComment(unit.db, rows[0]));
  });
}

export async function pinComment(feed: Feed, workspaceId: string, actor: Actor, commentId: string, pinned: boolean): Promise<Comment> {
  return feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    need(sight, "owner", "admin", "member");
    let row = await heldComment(unit.db, sight, commentId);
    if (row.deleted) throw notFound();
    if ((row.pinned_at !== null) !== pinned) {
      const by = pinned ? authorOf(actor).id : null;
      row = (await unit.db.query("UPDATE comments SET pinned_at = $2, pinned_by = $3 WHERE id = $1 RETURNING *", [commentId, pinned ? Date.now() : null, by])).rows[0];
      await announceComment(unit, row, "comment.changed");
    }
    return seenComment(sight, await fullComment(unit.db, row));
  });
}
