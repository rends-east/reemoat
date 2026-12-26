import { authorOf, enterActor, personActor, type Actor } from "./actor.js";
import { changed, sendIn } from "./chats.js";
import { postIn } from "./comments.js";
import { mayStart } from "./dispatch.js";
import { enter, type Feed, type Unit } from "./feed.js";
import type { Tell } from "./members.js";
import { badRequest, clean, newId, notFound, Refusal } from "./refusal.js";
import { need, type Sight } from "./sight.js";
import { heldTask } from "./tasks.js";
import { announceComment, commentRow, writeComment } from "./thread.js";

/** An agent asks its person to choose. The run ends; the answer is what starts the next. */

export interface Question {
  question: string;
  options: string[];
  multiple: boolean;
  note: string | null;
  agentId: string;
  answer: { by: string; choices: string[]; at: number; commentId?: string; messageId?: string } | null;
}

const QUESTION_MAX = 300;
const NOTE_MAX = 1_000;
const OPTION_MAX = 120;
const OWN_MAX = 2_000;

function line(value: unknown, what: string, max: number): string {
  const read = typeof value === "string" ? clean(value).trim() : "";
  if (read === "" || read.length > max || read.includes("mention://")) throw badRequest(`${what} is 1 to ${max} characters and mentions nobody`);
  return read;
}

export function questionOf(wanted: Record<string, unknown>): Omit<Question, "agentId" | "answer"> {
  const options = Array.isArray(wanted["options"]) ? wanted["options"].map((one) => line(one, "an option", OPTION_MAX)) : [];
  if (options.length < 2 || options.length > 6 || new Set(options).size !== options.length) throw badRequest("options are 2 to 6 different ones");
  const multiple = wanted["multiple"] ?? false;
  if (typeof multiple !== "boolean") throw badRequest("multiple must be true or false");
  const note = wanted["note"] === undefined || wanted["note"] === null ? null : line(wanted["note"], "note", NOTE_MAX);
  return { question: line(wanted["question"], "question", QUESTION_MAX), options, multiple, note };
}

const written = (asked: Question): string => [asked.question, ...(asked.note === null ? [] : [asked.note]), asked.options.map((one) => `- ${one}`).join("\n")].join("\n\n");

/** A comment on the run's task, or a message in its chat. */
export async function ask(feed: Feed, workspaceId: string, actor: Actor, wanted: Omit<Question, "agentId" | "answer">): Promise<{ commentId: string } | { messageId: string }> {
  const run = actor.run;
  if (run === null) throw new Refusal(403, "forbidden", "only an agent asks this");
  return feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    const asked: Question = { ...wanted, agentId: run.agentId, answer: null };
    if (run.taskId !== null) {
      await heldTask(unit.db, sight, run.taskId);
      const trigger = (await unit.db.query("SELECT trigger_id FROM runs WHERE id = $1", [run.id])).rows[0]?.trigger_id;
      const parent = trigger == null ? null : ((await commentRow(unit.db, trigger)) ?? null);
      const row = await writeComment(unit, workspaceId, { taskId: run.taskId, parent, author: authorOf(actor), kind: "comment", text: written(asked), mentions: [], runId: run.id, question: asked });
      return { commentId: row.id as string };
    }
    if (run.chatId === null || run.group === true) throw new Refusal(409, "nowhere_to_ask", "a question is asked on a task or in a chat");
    const id = newId("n");
    await unit.db.query(
      "INSERT INTO messages (id, place, workspace_id, chat_id, author, kind, text, run_id, at, question) VALUES ($1, nextval('message_place'), $2, $3, 'agent', 'message', $4, $5, $6, $7)",
      [id, workspaceId, run.chatId, written(asked), run.id, Date.now(), JSON.stringify(asked)],
    );
    await changed(unit, (await unit.db.query("SELECT * FROM chats WHERE id = $1", [run.chatId])).rows[0]);
    return { messageId: id };
  });
}

/** The first answer counts. */
function chosen(asked: Question, choices: unknown, own: unknown): { choices: string[]; text: string } {
  if (asked.answer !== null) throw new Refusal(409, "already_answered", "that question is already answered", { answer: asked.answer });
  if (!Array.isArray(choices) || choices.length === 0 || !choices.every((one) => asked.options.includes(one as string))) throw badRequest("choices must be options of the question");
  const picked = [...new Set(choices as string[])];
  if (picked.length > 1 && !asked.multiple) throw badRequest("that question takes one choice");
  const more = own === undefined || own === null || own === "" ? "" : line(own, "text", OWN_MAX);
  return { choices: picked, text: [picked.join(", "), more].filter((part) => part !== "").join("\n\n") };
}

async function requireMayAnswer(unit: Unit, sight: Sight, agentId: string, projectId: string | null): Promise<void> {
  need(sight, "owner", "admin", "member");
  const may = await mayStart(unit.db, sight.workspaceId, agentId, sight.userId, projectId);
  if ("reason" in may) throw new Refusal(403, may.reason, "you may not start the agent that asked");
}

export async function answerComment(feed: Feed, workspaceId: string, userId: string, commentId: string, choices: unknown, own: unknown, tell: Tell): Promise<object> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    const held = await commentRow(unit.db, commentId);
    if (held === undefined || held.workspace_id !== workspaceId || held.question === null) throw notFound();
    const task = await heldTask(unit.db, sight, held.task_id);
    const asked = held.question as Question;
    const said = chosen(asked, choices, own);
    await requireMayAnswer(unit, sight, asked.agentId, task.project_id);
    const name = (await unit.db.query("SELECT name FROM agents WHERE id = $1", [asked.agentId])).rows[0]?.name ?? "";
    const mention = `[@${String(name).replace(/[[\]\\\r\n]+/g, " ").trim() || asked.agentId}](mention://agent/${asked.agentId})`;
    const posted = await postIn(unit, sight, personActor(userId), held.task_id, { text: `${mention} ${said.text}`, parentId: commentId, kind: "comment", suppress: [], key: null, fileIds: [] }, tell);
    const answer = { by: userId, choices: said.choices, at: Date.now(), commentId: posted.comment.id };
    const { rows } = await unit.db.query("UPDATE comments SET question = $2 WHERE id = $1 RETURNING *", [commentId, JSON.stringify({ ...asked, answer })]);
    await announceComment(unit, rows[0], "comment.changed");
    return posted;
  });
}

export async function answerMessage(feed: Feed, workspaceId: string, userId: string, chatId: string, messageId: string, choices: unknown, own: unknown, tell: Tell): Promise<object> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    const held = (await unit.db.query("SELECT m.question FROM messages m JOIN chats c ON c.id = m.chat_id WHERE m.id = $1 AND c.id = $2 AND c.workspace_id = $3 AND c.user_id = $4", [messageId, chatId, workspaceId, userId])).rows[0];
    if (held === undefined || held.question === null) throw notFound();
    const asked = held.question as Question;
    const said = chosen(asked, choices, own);
    await requireMayAnswer(unit, sight, asked.agentId, null);
    const sent = await sendIn(unit, sight, chatId, { text: said.text, files: [], said: JSON.stringify([said.text, []]), key: null }, tell);
    const answer = { by: userId, choices: said.choices, at: Date.now(), messageId: sent.message.id };
    await unit.db.query("UPDATE messages SET question = $2 WHERE id = $1", [messageId, JSON.stringify({ ...asked, answer })]);
    return sent;
  });
}
