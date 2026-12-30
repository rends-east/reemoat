import { changed, headRun, held, messageOf, startable, stopRun, waitingOne, writable, type Message, typedOf } from "./chats.js";
import { saidComment } from "./commentnow.js";
import { lockWorkspaces, type Feed, type Unit } from "./feed.js";
import { discard } from "./files.js";
import type { Tell } from "./members.js";
import { mentionedSkills } from "./mentions.js";
import { badRequest, notFound, Refusal } from "./refusal.js";
import { announceRun, queueRun, runOf, type Run } from "./runs.js";
import type { Store } from "./store.js";
import { own } from "./asmember.js";

/** How long a message passed into a running turn waits for the machine's word before it goes as a turn of its own. */
export const NOW_MS = 60_000;

async function openChat(unit: Unit, workspaceId: string, userId: string, chat: Record<string, any>): Promise<void> {
  if (chat["status"] === "archived") throw new Refusal(409, "chat_archived", "that chat is archived");
  writable(chat);
  await startable(unit.db, workspaceId, chat["agent_id"], userId, chat["builder"] === true);
}

const PLACE = "COALESCE(m.turn, m.ord)";

const waiting = async (unit: Unit, chatId: string, head: string | null): Promise<{ id: string; at: number }[]> =>
  (await unit.db.query(`SELECT m.id, ${PLACE} AS at FROM messages m WHERE m.chat_id = $1 AND m.place IS NULL AND m.kind = 'message' AND m.id IS DISTINCT FROM $2 ORDER BY ${PLACE}, m.ord`, [chatId, head])).rows.map((row) => ({
    id: row.id as string,
    at: Number(row.at),
  }));

/** First among the waiting, and still behind the head. */
async function toFront(unit: Unit, chatId: string, messageId: string): Promise<void> {
  const head = await headRun(unit.db, chatId);
  const first = (await waiting(unit, chatId, head?.message_id ?? null)).find((one) => one.id !== messageId);
  if (first === undefined) return;
  const lead = head === undefined ? undefined : (await unit.db.query(`SELECT ${PLACE} AS at FROM messages m WHERE m.id = $1`, [head.message_id])).rows[0];
  // Kept above the head's number, so that a retry of its message still goes first.
  const turn = lead !== undefined && Number(lead.at) < first.at ? (Number(lead.at) + first.at) / 2 : first.at - 1;
  await unit.db.query("UPDATE messages SET turn = $2 WHERE id = $1", [messageId, turn]);
}

export async function raiseWaiting(feed: Feed, workspaceId: string, userId: string, chatId: string, messageId: string): Promise<{ running: string | null }> {
  return own(feed, workspaceId, userId, async (unit, sight) => {
    const chat = await held(unit.db, sight, chatId);
    await openChat(unit, workspaceId, userId, chat);
    await waitingOne(unit, chat, messageId);
    await toFront(unit, chatId, messageId);
    await changed(unit, chat);
    return { running: ((await headRun(unit.db, chatId))?.id as string | undefined) ?? null };
  });
}

/** Those named swap their places among themselves; the rest stay. */
export async function reorderWaiting(feed: Feed, workspaceId: string, userId: string, chatId: string, ids: string[]): Promise<void> {
  if (ids.length < 2 || new Set(ids).size !== ids.length) throw badRequest("messageIds is at least two different ids");
  await own(feed, workspaceId, userId, async (unit, sight) => {
    const chat = await held(unit.db, sight, chatId);
    await openChat(unit, workspaceId, userId, chat);
    const all = await waiting(unit, chatId, (await headRun(unit.db, chatId))?.message_id ?? null);
    const named = all.filter((one) => ids.includes(one.id));
    if (named.length !== ids.length) throw new Refusal(409, "not_waiting", "one of those messages is not waiting");
    for (const [i, id] of ids.entries()) await unit.db.query("UPDATE messages SET turn = $2 WHERE id = $1", [id, named[i]!.at]);
    await changed(unit, chat);
  });
}

export async function clearQueue(feed: Feed, store: Store | null, workspaceId: string, userId: string, chatId: string): Promise<void> {
  await own(feed, workspaceId, userId, async (unit, sight) => {
    const chat = await held(unit.db, sight, chatId);
    const head = await headRun(unit.db, chatId);
    let gone = false;
    for (const one of await waiting(unit, chatId, head?.message_id ?? null)) {
      const { rows } = await unit.db.query("UPDATE runs SET status = 'cancelled', finished_at = $2 WHERE message_id = $1 AND status = 'queued' RETURNING *", [one.id, Date.now()]);
      if (rows[0] === undefined) continue;
      await discard(unit, store, "message_id = $1", [one.id]);
      await unit.db.query("DELETE FROM messages WHERE id = $1", [one.id]);
      await announceRun(unit, workspaceId, runOf(rows[0]));
      gone = true;
    }
    if (gone) await changed(unit, chat);
  });
}

/** Into the turn under way where its machine and agent take it; else that turn is stopped and this one is next. */
export async function sayNow(feed: Feed, workspaceId: string, userId: string, chatId: string, messageId: string, tell: Tell): Promise<{ passed: boolean }> {
  return own(feed, workspaceId, userId, async (unit, sight) => {
    const chat = await held(unit.db, sight, chatId);
    await openChat(unit, workspaceId, userId, chat);
    const { message, run } = await waitingOne(unit, chat, messageId);
    await toFront(unit, chatId, messageId);
    await changed(unit, chat);
    const head = await headRun(unit.db, chatId);
    if (head === undefined || head.id === run.id || head.status === "queued") return { passed: false };
    const says = (await unit.db.query("SELECT says FROM machines WHERE id = $1", [head.machine_id])).rows[0]?.says === true;
    const may =
      says && tell.say !== undefined && head.status === "running" && !head.cancelling && head.agent_id === run.agent_id && head.lead_project === null && chat["bot_kind"] === null && mentionedSkills(message.text).length === 0;
    if (!may) {
      await stopRun(unit, head, tell.cancel);
      return { passed: false };
    }
    await unit.db.query("UPDATE messages SET now_run = $2, now_at = $3 WHERE id = $1", [messageId, head.id, unit.now()]);
    const files = (await unit.db.query("SELECT id, name, size FROM files WHERE message_id = $1 ORDER BY ord", [messageId])).rows;
    const listed = files.length === 0 ? "" : ["Files with this message (team_file_get fetches one by its id):", ...files.map((file) => `- ${file.name} (${file.size} bytes, id ${file.id})`)].join("\n");
    const text = [typedOf(message), listed].filter((part) => part !== "").join("\n\n");
    unit.after(() => tell.say?.(head.machine_id, { type: "say", id: messageId, run: head.id, attempt: head.attempt, text }));
    return { passed: true };
  });
}

/** The machine's word on a message passed into a turn. */
export async function said(feed: Feed, machineId: string, messageId: string, runId: string, outcome: "delivered" | "refused" | "unsupported", tell: Tell): Promise<void> {
  if (!/^\w+$/.test(messageId) || !/^\w+$/.test(runId)) return;
  await feed.write(async (unit) => {
    const head = (await unit.db.query("SELECT * FROM runs WHERE id = $1 AND machine_id = $2", [runId, machineId])).rows[0];
    if (head === undefined) return;
    await lockWorkspaces(unit.db, [head.workspace_id]);
    const message = (await unit.db.query("SELECT * FROM messages WHERE id = $1 AND now_run = $2 AND place IS NULL", [messageId, runId])).rows[0];
    if (message === undefined) return void (await saidComment(unit, head, messageId, outcome, tell));
    const chat = (await unit.db.query("SELECT * FROM chats WHERE id = $1", [message.chat_id])).rows[0];
    if (outcome === "delivered") {
      await unit.db.query("UPDATE messages SET into_run = $2, now_run = NULL, turn = NULL, place = nextval('message_place') WHERE id = $1", [messageId, runId]);
      const { rows } = await unit.db.query("UPDATE runs SET status = 'cancelled', finished_at = $2 WHERE message_id = $1 AND status = 'queued' RETURNING *", [messageId, Date.now()]);
      for (const row of rows) await announceRun(unit, row.workspace_id, runOf(row));
    } else {
      await unit.db.query("UPDATE messages SET now_run = NULL WHERE id = $1", [messageId]);
      const now = (await unit.db.query("SELECT * FROM runs WHERE id = $1", [runId])).rows[0];
      if (outcome === "unsupported" && now.status === "running") await stopRun(unit, now, tell.cancel);
      unit.after(() => tell.notify(machineId));
    }
    await changed(unit, chat);
  });
}

/** A link that was lost took the answers with it: what was being passed goes as turns of their own. */
export async function unsaid(feed: Feed, machineId: string): Promise<void> {
  await feed.write(async (unit) => {
    await unit.db.query("UPDATE messages SET now_run = NULL WHERE now_run IN (SELECT id FROM runs WHERE machine_id = $1)", [machineId]);
    await unit.db.query("DELETE FROM comment_says WHERE run_id IN (SELECT id FROM runs WHERE machine_id = $1)", [machineId]);
  });
}

/** The turn behind a failed answer, run again for the same message. */
export async function retryIn(unit: Unit, chat: Record<string, any>, userId: string, failed: Record<string, any>, tell: Tell): Promise<Run> {
  const workspaceId = chat["workspace_id"] as string;
  await openChat(unit, workspaceId, userId, chat);
  const last = (await unit.db.query("SELECT id, status, stopped FROM runs WHERE message_id = $1 ORDER BY ord DESC LIMIT 1", [failed["message_id"]])).rows[0];
  if (last.id !== failed["id"] || last.stopped || !["failed", "cancelled"].includes(last.status)) throw new Refusal(409, "not_retryable", "only the newest failed turn of a message is run again");
  const agent = await startable(unit.db, workspaceId, chat["agent_id"], userId, chat["builder"] === true);
  const run = await queueRun(unit, workspaceId, null, agent, userId, tell.notify, {
    chatId: chat["id"],
    messageId: failed["message_id"],
    cause: failed["cause"],
    retryOf: failed["id"],
    resumeFrom: failed["id"],
    ...(failed["wakeup_id"] === null ? {} : { wakeupId: failed["wakeup_id"] }),
  });
  await announceRun(unit, workspaceId, run);
  await changed(unit, chat);
  return run;
}

export async function retryAnswer(feed: Feed, workspaceId: string, userId: string, chatId: string, messageId: string, tell: Tell): Promise<{ message: Message; run: Run }> {
  return own(feed, workspaceId, userId, async (unit, sight) => {
    const chat = await held(unit.db, sight, chatId);
    const found = (await unit.db.query("SELECT r.* FROM messages m JOIN runs r ON r.id = m.run_id WHERE m.id = $1 AND m.chat_id = $2 AND m.kind = 'error'", [messageId, chatId])).rows[0];
    if (found === undefined) throw notFound();
    const run = await retryIn(unit, chat, userId, found, tell);
    return { message: await messageOf(unit.db, found.message_id), run };
  });
}
