import { readAnswer, readAsked, readQuestion, writtenQuestion, written, type Asked, type Question } from "@reemoat/protocol";
import type pg from "pg";
import { authorOf, enterActor, personActor, type Actor } from "./actor.js";
import { changed, sendIn } from "./chats.js";
import { postIn } from "./comments.js";
import { mayStart } from "./dispatch.js";
import { enter, type Feed, type Unit } from "./feed.js";
import type { Tell } from "./members.js";
import { mentionsOf } from "./mentions.js";
import { questionClosed, questionReopened } from "./notify.js";
import { badRequest, cleanJson, newId, notFound, Refusal } from "./refusal.js";
import { need, type Sight } from "./sight.js";
import { heldTask } from "./tasks.js";
import { longText } from "./text.js";
import { announceComment, commentRow, writeComment } from "./thread.js";

/** An agent asks a person to choose. The run ends; the answer is what starts the next. */

export function askedOf(body: Record<string, unknown>): Asked {
  const wanted = cleanJson(body) as Record<string, unknown>;
  const asked = readAsked(wanted);
  if (typeof asked === "string") throw badRequest(asked);
  return { text: asked.text === null ? null : longText(asked.text, "text"), items: asked.items };
}

/** A comment on the run's task, or a message in its chat. */
export async function ask(feed: Feed, workspaceId: string, actor: Actor, wanted: Asked): Promise<{ commentId: string } | { messageId: string }> {
  const run = actor.run;
  if (run === null) throw new Refusal(403, "forbidden", "only an agent asks this");
  return feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    const asked: Question = { ...wanted, agentId: run.agentId, state: "open", answer: null, dismissed: null, closed: null };
    if (run.taskId !== null) {
      await heldTask(unit.db, sight, run.taskId);
      const trigger = (await unit.db.query("SELECT trigger_id FROM runs WHERE id = $1", [run.id])).rows[0]?.trigger_id;
      const parent = trigger == null ? null : ((await commentRow(unit.db, trigger)) ?? null);
      // A question calls people, never an agent or a squad.
      const mentions = mentionsOf(asked.text ?? "").filter((one) => one.type === "member" || one.type === "all");
      const row = await writeComment(unit, workspaceId, { taskId: run.taskId, parent, author: authorOf(actor), kind: "comment", text: writtenQuestion(asked), mentions, runId: run.id, question: asked });
      await replaceOlder(unit, row);
      return { commentId: row.id as string };
    }
    if (run.chatId === null || run.group === true) throw new Refusal(409, "nowhere_to_ask", "a question is asked on a task or in a chat");
    const id = newId("n");
    await unit.db.query(
      "INSERT INTO messages (id, place, workspace_id, chat_id, author, kind, text, run_id, at, question) VALUES ($1, nextval('message_place'), $2, $3, 'agent', 'message', $4, $5, $6, $7)",
      [id, workspaceId, run.chatId, writtenQuestion(asked), run.id, Date.now(), JSON.stringify(asked)],
    );
    await replaceAsked(unit, run.chatId, run.agentId, run.id, id);
    await changed(unit, (await unit.db.query("SELECT * FROM chats WHERE id = $1", [run.chatId])).rows[0]);
    return { messageId: id };
  });
}

const closedBy = (asked: Question, replacedBy?: string): Question => ({
  ...asked,
  state: "closed",
  answer: null,
  closed: { by: asked.agentId, at: Date.now(), ...(replacedBy === undefined ? {} : { replacedBy }) },
});

/** What earlier runs of the agent left open in the thread gives way to its new question. */
async function replaceOlder(unit: Unit, newer: pg.QueryResultRow): Promise<void> {
  const { rows } = await unit.db.query(
    "SELECT id, question FROM comments WHERE top_id = $1 AND author_type = 'agent' AND author_id = $2 AND question IS NOT NULL AND run_id IS DISTINCT FROM $3 ORDER BY ord",
    [newer.top_id, newer.author_id, newer.run_id],
  );
  for (const row of rows) {
    const asked = readQuestion(row.question);
    if (asked?.state !== "open") continue;
    await keep(unit, row.id, closedBy(asked, newer.id));
    await questionClosed(unit, await taskOf(unit, newer.task_id), row.id);
  }
}

const taskOf = async (unit: Unit, taskId: string): Promise<pg.QueryResultRow> => (await unit.db.query("SELECT * FROM tasks WHERE id = $1", [taskId])).rows[0];

async function keepAsked(unit: Unit, messageId: string, asked: Question): Promise<void> {
  await unit.db.query("UPDATE messages SET question = $2 WHERE id = $1", [messageId, JSON.stringify(asked)]);
}

async function replaceAsked(unit: Unit, chatId: string, agentId: string, runId: string, newer: string): Promise<void> {
  const { rows } = await unit.db.query("SELECT id, question FROM messages WHERE chat_id = $1 AND question IS NOT NULL AND run_id IS DISTINCT FROM $2", [chatId, runId]);
  for (const row of rows) {
    const asked = readQuestion(row.question);
    if (asked?.state === "open" && asked.agentId === agentId) await keepAsked(unit, row.id, closedBy(asked, newer));
  }
}

/** The agent's own question, on the task or in the chat its run is of. */
export async function closeQuestion(feed: Feed, workspaceId: string, actor: Actor, id: string): Promise<{ question: Question }> {
  const run = actor.run;
  if (run === null) throw new Refusal(403, "forbidden", "only an agent closes this");
  return feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    const own = (stored: unknown): Question => {
      const asked = readQuestion(stored);
      if (asked === null || asked.agentId !== run.agentId) throw notFound();
      requireOpen(asked);
      return closedBy(asked);
    };
    if (run.taskId !== null) {
      const held = await commentRow(unit.db, id);
      if (held === undefined || held.task_id !== run.taskId) throw notFound();
      const question = own(held.question);
      const task = await heldTask(unit.db, sight, run.taskId);
      await keep(unit, id, question);
      await questionClosed(unit, task, id);
      return { question };
    }
    if (run.chatId === null) throw notFound();
    const held = (await unit.db.query("SELECT question FROM messages WHERE id = $1 AND chat_id = $2", [id, run.chatId])).rows[0];
    const question = own(held?.question);
    await keepAsked(unit, id, question);
    await changed(unit, (await unit.db.query("SELECT * FROM chats WHERE id = $1", [run.chatId])).rows[0]);
    return { question };
  });
}

/** The first answer, dismissal or closing counts. */
function requireOpen(asked: Question): void {
  if (asked.state === "answered") throw new Refusal(409, "already_answered", "that question is already answered", { question: asked });
  if (asked.state === "dismissed") throw new Refusal(409, "already_dismissed", "that question was dismissed", { question: asked });
  if (asked.state === "closed") throw new Refusal(409, "already_closed", "that question is closed", { question: asked });
}

function answerOf(asked: Question, body: Record<string, unknown>) {
  const said = readAnswer(asked.items, cleanJson(body) as Record<string, unknown>);
  if (typeof said === "string") throw badRequest(said);
  return said;
}

const GONE = new Set(["target_unavailable", "agent_runtime_required"]);

async function requireMayAnswer(unit: Unit, sight: Sight, agentId: string, projectId: string | null): Promise<void> {
  need(sight, "owner", "admin", "member");
  const may = await mayStart(unit.db, sight.workspaceId, agentId, sight.userId, projectId);
  if (!("reason" in may)) return;
  if (GONE.has(may.reason)) throw new Refusal(409, may.reason, "the agent that asked cannot be started");
  throw new Refusal(403, may.reason, "you may not start the agent that asked");
}

/** Whoever may answer; of an agent that is gone, any member who sees the place. */
async function requireMayDismiss(unit: Unit, sight: Sight, agentId: string, projectId: string | null): Promise<void> {
  need(sight, "owner", "admin", "member");
  const may = await mayStart(unit.db, sight.workspaceId, agentId, sight.userId, projectId);
  if ("reason" in may && !GONE.has(may.reason)) throw new Refusal(403, may.reason, "you may not start the agent that asked");
}

async function heldQuestion(unit: Unit, sight: Sight, commentId: string): Promise<{ held: pg.QueryResultRow; task: pg.QueryResultRow; asked: Question }> {
  const held = await commentRow(unit.db, commentId);
  const asked = held === undefined || held.workspace_id !== sight.workspaceId ? null : readQuestion(held.question);
  if (held === undefined || asked === null) throw notFound();
  return { held, asked, task: await heldTask(unit.db, sight, held.task_id) };
}

async function keep(unit: Unit, commentId: string, asked: Question): Promise<void> {
  const { rows } = await unit.db.query("UPDATE comments SET question = $2 WHERE id = $1 RETURNING *", [commentId, JSON.stringify(asked)]);
  await announceComment(unit, rows[0], "comment.changed");
}

export async function answerComment(feed: Feed, workspaceId: string, userId: string, commentId: string, body: Record<string, unknown>, tell: Tell): Promise<object> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    const { held, task, asked } = await heldQuestion(unit, sight, commentId);
    requireOpen(asked);
    const said = answerOf(asked, body);
    await requireMayAnswer(unit, sight, asked.agentId, task.project_id);
    const name = (await unit.db.query("SELECT name FROM agents WHERE id = $1", [asked.agentId])).rows[0]?.name ?? "";
    const mention = `[@${String(name).replace(/[[\]\\\r\n]+/g, " ").trim() || asked.agentId}](mention://agent/${asked.agentId})`;
    const text = `${mention}\n\n${written(asked.items, said.answers, said.note)}`;
    const posted = await postIn(unit, sight, personActor(userId), held.task_id, { text, parentId: commentId, kind: "comment", suppress: [], key: null, fileIds: [] }, tell);
    await keep(unit, commentId, { ...asked, state: "answered", answer: { by: userId, at: Date.now(), ...said, commentId: posted.comment.id } });
    await questionClosed(unit, task, commentId);
    return posted;
  });
}

export async function dismissComment(feed: Feed, workspaceId: string, userId: string, commentId: string): Promise<{ question: Question }> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    const { task, asked } = await heldQuestion(unit, sight, commentId);
    requireOpen(asked);
    await requireMayDismiss(unit, sight, asked.agentId, task.project_id);
    const question: Question = { ...asked, state: "dismissed", dismissed: { by: userId, at: Date.now() } };
    await keep(unit, commentId, question);
    await questionClosed(unit, task, commentId, userId);
    return { question };
  });
}

/** A deleted answer opens its question again, unless a newer one of the agent stands open in the thread. */
export async function answerGone(unit: Unit, task: pg.QueryResultRow, commentId: string): Promise<void> {
  const { rows } = await unit.db.query("SELECT * FROM comments WHERE task_id = $1 AND question->'answer'->>'commentId' = $2", [task.id, commentId]);
  for (const row of rows) {
    const asked = readQuestion(row.question) as Question;
    const later = await unit.db.query(
      "SELECT id, question FROM comments WHERE top_id = $1 AND author_type = 'agent' AND author_id = $2 AND question IS NOT NULL AND ord > $3 AND run_id IS DISTINCT FROM $4 ORDER BY ord DESC",
      [row.top_id, row.author_id, row.ord, row.run_id],
    );
    const newer = later.rows.find((one) => readQuestion(one.question)?.state === "open");
    if (newer !== undefined) await keep(unit, row.id, closedBy(asked, newer.id));
    else {
      await keep(unit, row.id, { ...asked, state: "open", answer: null });
      await questionReopened(unit, task, row.id);
    }
  }
}

/** A message with a question, in a chat of the person's own. */
async function heldAsked(unit: Unit, sight: Sight, chatId: string, messageId: string): Promise<Question> {
  const held = (
    await unit.db.query("SELECT m.question FROM messages m JOIN chats c ON c.id = m.chat_id WHERE m.id = $1 AND c.id = $2 AND c.workspace_id = $3 AND c.user_id = $4", [messageId, chatId, sight.workspaceId, sight.userId])
  ).rows[0];
  const asked = readQuestion(held?.question);
  if (asked === null) throw notFound();
  return asked;
}

export async function answerMessage(feed: Feed, workspaceId: string, userId: string, chatId: string, messageId: string, body: Record<string, unknown>, tell: Tell): Promise<object> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    const asked = await heldAsked(unit, sight, chatId, messageId);
    requireOpen(asked);
    const said = answerOf(asked, body);
    await requireMayAnswer(unit, sight, asked.agentId, null);
    const text = written(asked.items, said.answers, said.note);
    const sent = await sendIn(unit, sight, chatId, { text, files: [], said: JSON.stringify([text, []]), key: null }, tell);
    const answered: Question = { ...asked, state: "answered", answer: { by: userId, at: Date.now(), ...said, messageId: sent.message.id } };
    await keepAsked(unit, messageId, answered);
    return sent;
  });
}

export async function dismissMessage(feed: Feed, workspaceId: string, userId: string, chatId: string, messageId: string): Promise<{ question: Question }> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    const asked = await heldAsked(unit, sight, chatId, messageId);
    requireOpen(asked);
    await requireMayDismiss(unit, sight, asked.agentId, null);
    const question: Question = { ...asked, state: "dismissed", dismissed: { by: userId, at: Date.now() } };
    await keepAsked(unit, messageId, question);
    await changed(unit, (await unit.db.query("SELECT * FROM chats WHERE id = $1", [chatId])).rows[0]);
    return { question };
  });
}
