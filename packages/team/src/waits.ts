import type pg from "pg";
import { chosenFor, mayStart } from "./dispatch.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { closeRequest, follow, reopenRequest, tell } from "./notify.js";
import { notFound, Refusal } from "./refusal.js";
import { announceRun, queueRun, runOf } from "./runs.js";
import { guest, seenByWhom, seenComment, sightOf } from "./sight.js";
import { isFinal } from "./statuses.js";
import { heldTask } from "./tasks.js";
import { announceComment, announceTask, commentRow, fullComment, systemLine, type Comment } from "./thread.js";

export const AWAITED_MAX = 20;
const KIND = "answer_awaited";

export interface Held {
  agentId: string;
  squadId?: string;
}

export const badWaitFor = (): Refusal => new Refusal(422, "bad_wait_for", `name at most ${AWAITED_MAX} other people who can see the task`);

export async function requireAwaited(db: pg.PoolClient, workspaceId: string, projectId: string | null, writer: string, wanted: string[]): Promise<string[]> {
  const people = [...new Set(wanted)];
  if (people.length > AWAITED_MAX || people.includes(writer)) throw badWaitFor();
  if (people.length > 0 && (await seenByWhom(db, workspaceId, projectId, people)).length !== people.length) throw badWaitFor();
  return people;
}

export async function heldBy(db: pg.PoolClient, comment: pg.QueryResultRow, redo = false): Promise<Set<string>> {
  const { rows } = await db.query("SELECT w.held, c.ord FROM waits w JOIN comments c ON c.id = w.comment_id WHERE w.task_id = $1 AND w.top_id = $2", [comment.task_id, comment.top_id]);
  const open = redo ? rows.filter((row) => BigInt(row.ord) <= BigInt(comment.ord)) : rows;
  return new Set(open.flatMap((row) => (row.held as Held[]).map((one) => one.agentId)));
}

export async function startersOf(db: pg.PoolClient, comment: pg.QueryResultRow, struck: string[]): Promise<Held[]> {
  const sight = await sightOf(db, comment.workspace_id, comment.author_id);
  if (sight === null || guest(sight)) return [];
  const project = (await db.query("SELECT project_id FROM tasks WHERE id = $1", [comment.task_id])).rows[0].project_id as string | null;
  const other = await db.query("SELECT held FROM waits WHERE task_id = $1 AND top_id = $2 AND comment_id <> $3", [comment.task_id, comment.top_id, comment.id]);
  const taken = new Set([...struck, ...other.rows.flatMap((row) => (row.held as Held[]).map((one) => one.agentId))]);
  const held: Held[] = [];
  for (const one of await chosenFor(db, comment)) {
    if (taken.has(one.agentId) || "reason" in (await mayStart(db, comment.workspace_id, one.agentId, comment.author_id, project))) continue;
    held.push({ agentId: one.agentId, ...(one.squadId === undefined ? {} : { squadId: one.squadId }) });
  }
  return held;
}

const taskRow = async (db: pg.PoolClient, taskId: string): Promise<pg.QueryResultRow> => (await db.query("SELECT * FROM tasks WHERE id = $1", [taskId])).rows[0] as pg.QueryResultRow;

async function announce(unit: Unit, comment: pg.QueryResultRow): Promise<void> {
  await announceComment(unit, comment, "comment.changed");
  await announceTask(unit, comment.workspace_id, comment.task_id);
}

async function ask(unit: Unit, comment: pg.QueryResultRow, people: string[]): Promise<void> {
  const task = await taskRow(unit.db, comment.task_id);
  await follow(unit, task, people, "mentioned");
  await tell(unit, task, people, { kind: KIND, actor: { type: "person", id: comment.author_id }, commentId: comment.id, always: true, wakes: true });
}

export async function openWait(unit: Unit, comment: pg.QueryResultRow, people: string[], held: Held[], struck: string[]): Promise<void> {
  const task = await taskRow(unit.db, comment.task_id);
  await unit.db.query("INSERT INTO waits (comment_id, workspace_id, task_id, top_id, held, struck, closed, at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)", [
    comment.id,
    comment.workspace_id,
    comment.task_id,
    comment.top_id,
    JSON.stringify(held),
    struck,
    isFinal(task.category),
    Date.now(),
  ]);
  await unit.db.query("INSERT INTO wait_people (comment_id, person_id, place) SELECT $1, p.id, p.place FROM unnest($2::text[]) WITH ORDINALITY p(id, place)", [comment.id, people]);
  await ask(unit, comment, people);
  await announce(unit, comment);
}

const settleLater = (unit: Unit, taskId: string): void => unit.defer(`waits ${taskId}`, () => settleWaits(unit, taskId));

export const taskMoved = (unit: Unit, taskId: string): void => settleLater(unit, taskId);

export async function sightMoved(unit: Unit, workspaceId: string): Promise<void> {
  const { rows } = await unit.db.query("SELECT DISTINCT task_id FROM waits WHERE workspace_id = $1", [workspaceId]);
  for (const row of rows) settleLater(unit, row.task_id);
}

async function closeFor(unit: Unit, comment: pg.QueryResultRow, people: string[] | null): Promise<void> {
  await closeRequest(unit, await taskRow(unit.db, comment.task_id), comment.id, KIND, people);
}

export async function heard(unit: Unit, answer: pg.QueryResultRow): Promise<void> {
  if (answer.author_type !== "person" || answer.parent_id === null) return;
  const { rows } = await unit.db.query(
    "UPDATE wait_people p SET answered_at = $4, answer_id = $5 FROM waits w WHERE w.comment_id = p.comment_id AND w.task_id = $1 AND w.top_id = $2 AND p.person_id = $3 AND p.answered_at IS NULL RETURNING p.comment_id",
    [answer.task_id, answer.top_id, answer.author_id, Number(answer.created_at), answer.id],
  );
  for (const row of rows) {
    const comment = (await commentRow(unit.db, row.comment_id)) as pg.QueryResultRow;
    await closeFor(unit, comment, [answer.author_id]);
    await announce(unit, comment);
  }
  if (rows.length > 0) settleLater(unit, answer.task_id);
}

export async function unheard(unit: Unit, gone: pg.QueryResultRow): Promise<void> {
  const { rows } = await unit.db.query("SELECT comment_id, person_id FROM wait_people WHERE answer_id = $1", [gone.id]);
  for (const row of rows) {
    const comment = (await commentRow(unit.db, row.comment_id)) as pg.QueryResultRow;
    const next = (
      await unit.db.query("SELECT id, created_at FROM comments WHERE top_id = $1 AND ord > $2 AND id <> $3 AND author_type = 'person' AND author_id = $4 AND NOT deleted ORDER BY ord LIMIT 1", [
        comment.top_id,
        comment.ord,
        gone.id,
        row.person_id,
      ])
    ).rows[0];
    await unit.db.query("UPDATE wait_people SET answered_at = $3, answer_id = $4 WHERE comment_id = $1 AND person_id = $2", [row.comment_id, row.person_id, next?.created_at ?? null, next?.id ?? null]);
    if (next === undefined) await reopenRequest(unit, await taskRow(unit.db, comment.task_id), comment.id, KIND, [row.person_id]);
    await announce(unit, comment);
  }
}

export async function endWait(unit: Unit, comment: pg.QueryResultRow): Promise<boolean> {
  await closeFor(unit, comment, null);
  return (await unit.db.query("DELETE FROM waits WHERE comment_id = $1", [comment.id])).rowCount !== 0;
}

export async function rewritten(unit: Unit, comment: pg.QueryResultRow, suppress: string[]): Promise<boolean> {
  const wait = (await unit.db.query("SELECT struck FROM waits WHERE comment_id = $1", [comment.id])).rows[0];
  if (wait === undefined) return false;
  const struck = [...new Set([...(wait.struck as string[]), ...suppress])];
  const held = await startersOf(unit.db, comment, struck);
  if (held.length === 0) await endWait(unit, comment);
  else await unit.db.query("UPDATE waits SET held = $2, struck = $3 WHERE comment_id = $1", [comment.id, JSON.stringify(held), struck]);
  await announce(unit, comment);
  return true;
}

async function startHeld(unit: Unit, comment: pg.QueryResultRow, held: Held[]): Promise<void> {
  const { workspace_id: workspaceId, task_id: taskId, author_id: writer } = comment;
  const said = (
    await unit.db.query("SELECT id, author_type, author_id FROM comments WHERE top_id = $1 AND ord >= $2 AND NOT deleted AND author_type <> 'system' ORDER BY ord", [comment.top_id, comment.ord])
  ).rows;
  const plan = said.map((row) => row.id as string);
  if (!plan.includes(comment.id)) return;
  const heardIds = said.filter((row) => row.author_type !== "person" || row.author_id !== writer).map((row) => row.id as string);
  const sight = await sightOf(unit.db, workspaceId, writer);
  const project = (await taskRow(unit.db, taskId)).project_id as string | null;
  const refused: string[] = [];
  for (const { agentId, squadId } of held) {
    const may = sight === null || guest(sight) ? { reason: "invocation_not_allowed" } : await mayStart(unit.db, workspaceId, agentId, writer, project);
    if ("reason" in may) {
      refused.push(agentId);
      continue;
    }
    const queued = (await unit.db.query("SELECT id, plan, heard FROM runs WHERE task_id = $1 AND agent_id = $2 AND thread = $3 AND status = 'queued' ORDER BY ord DESC LIMIT 1", [taskId, agentId, comment.top_id])).rows[0];
    const id =
      queued?.id ??
      (await queueRun(unit, workspaceId, taskId, may.agent, writer, (machineId) => unit.work(machineId), { trigger: comment.id, thread: comment.top_id, cause: "comment", ...(squadId === undefined ? {} : { squadId }) })).id;
    const ordered = (await unit.db.query("SELECT id FROM comments WHERE id = ANY($1) ORDER BY ord", [[...new Set([...((queued?.plan ?? []) as string[]), ...plan])]])).rows.map((row) => row.id as string);
    const { rows } = await unit.db.query(
      "UPDATE runs SET plan = $2, trigger_id = $3, heard = $4, started_by = $5, stoppers = array_append(array_remove(stoppers, $5), $5) WHERE id = $1 RETURNING *",
      [id, ordered, ordered.at(-1), [...new Set([...((queued?.heard ?? []) as string[]), ...heardIds])], writer],
    );
    await announceRun(unit, workspaceId, runOf(rows[0]));
  }
  if (refused.length === 0) return;
  const names = (await unit.db.query("SELECT name FROM agents WHERE id = ANY($1) ORDER BY name", [refused])).rows.map((row) => row.name as string);
  await systemLine(unit, workspaceId, taskId, comment, `Could not call: ${names.join(", ")}.`, { code: "mention_refused", targets: names });
}

async function settleOne(unit: Unit, commentId: string): Promise<void> {
  const wait = (await unit.db.query("SELECT w.held, w.closed, t.category, t.project_id FROM waits w JOIN tasks t ON t.id = w.task_id WHERE w.comment_id = $1", [commentId])).rows[0];
  if (wait === undefined) return;
  const comment = (await commentRow(unit.db, commentId)) as pg.QueryResultRow;
  if (isFinal(wait.category) && !wait.closed) {
    await endWait(unit, comment);
    return announce(unit, comment);
  }
  if (wait.closed && !isFinal(wait.category)) await unit.db.query("UPDATE waits SET closed = false WHERE comment_id = $1", [commentId]);
  const pending = (await unit.db.query("SELECT person_id FROM wait_people WHERE comment_id = $1 AND answered_at IS NULL", [commentId])).rows.map((row) => row.person_id as string);
  const sees = new Set(await seenByWhom(unit.db, comment.workspace_id, wait.project_id, pending));
  const lost = pending.filter((one) => !sees.has(one));
  if (lost.length > 0) {
    await unit.db.query("DELETE FROM wait_people WHERE comment_id = $1 AND person_id = ANY($2)", [commentId, lost]);
    await closeFor(unit, comment, lost);
  }
  if (lost.length === pending.length) {
    await endWait(unit, comment);
    await startHeld(unit, comment, wait.held as Held[]);
    return announce(unit, comment);
  }
  if (lost.length > 0) await announce(unit, comment);
}

export async function settleWaits(unit: Unit, taskId: string): Promise<void> {
  const { rows } = await unit.db.query("SELECT w.comment_id FROM waits w JOIN comments c ON c.id = w.comment_id WHERE w.task_id = $1 ORDER BY c.ord", [taskId]);
  for (const row of rows) await settleOne(unit, row.comment_id);
}

export async function changeAwaited(feed: Feed, workspaceId: string, userId: string, commentId: string, wanted: string[]): Promise<Comment> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    const comment = await commentRow(unit.db, commentId);
    if (comment === undefined || comment.workspace_id !== workspaceId) throw notFound();
    const task = await heldTask(unit.db, sight, comment.task_id);
    const mine = comment.author_type === "person" && comment.author_id === userId;
    if (!mine && sight.role !== "owner" && sight.role !== "admin") throw new Refusal(403, "forbidden", "only its writer, an owner or an admin changes who is awaited");
    if ((await unit.db.query("SELECT 1 FROM waits WHERE comment_id = $1", [commentId])).rowCount === 0) throw new Refusal(409, "not_waiting", "this comment does not wait for anybody");
    const answered = new Set((await unit.db.query("SELECT person_id FROM wait_people WHERE comment_id = $1 AND answered_at IS NOT NULL", [commentId])).rows.map((row) => row.person_id as string));
    const people = await requireAwaited(unit.db, workspaceId, task.project_id, comment.author_id, wanted.filter((one) => !answered.has(one)));
    const held = (await unit.db.query("SELECT person_id FROM wait_people WHERE comment_id = $1 AND answered_at IS NULL", [commentId])).rows.map((row) => row.person_id as string);
    const gone = held.filter((one) => !people.includes(one));
    const added = people.filter((one) => !held.includes(one));
    if (gone.length > 0) {
      await unit.db.query("DELETE FROM wait_people WHERE comment_id = $1 AND person_id = ANY($2)", [commentId, gone]);
      await closeFor(unit, comment, gone);
    }
    if (added.length > 0) {
      await unit.db.query(
        "INSERT INTO wait_people (comment_id, person_id, place) SELECT $1, p.id, p.place + (SELECT COALESCE(max(place), 0) FROM wait_people WHERE comment_id = $1) FROM unnest($2::text[]) WITH ORDINALITY p(id, place)",
        [commentId, added],
      );
      await ask(unit, comment, added);
    }
    if (gone.length > 0 || added.length > 0) await announce(unit, comment);
    await settleOne(unit, commentId);
    return seenComment(sight, await fullComment(unit.db, comment));
  });
}
