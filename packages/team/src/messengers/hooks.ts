import type pg from "pg";
import { admits } from "../access.js";
import { mayStart } from "../dispatch.js";
import type { Unit } from "../feed.js";
import { sightOf } from "../sight.js";
import { ADAPTERS } from "./registry.js";

/** What the rest of the server asks of messengers, all of it inside its own transaction. */

export const SEEN_MS = 30 * 24 * 60 * 60_000;

export type Refused = "non_workspace_member" | "not_seen" | "invocation_not_allowed";

/** Whether a linked member may still have this bot's agent run for them; asked of every message and again at claim. */
export async function standing(db: pg.PoolClient, bot: { workspace_id: string; agent_id: string }, userId: string, now: number): Promise<Refused | null> {
  const member = (await db.query("SELECT role, seen_at FROM members WHERE workspace_id = $1 AND user_id = $2", [bot.workspace_id, userId])).rows[0];
  if (member === undefined || member.role === "guest") return "non_workspace_member";
  if (Number(member.seen_at) < now - SEEN_MS) return "not_seen";
  const agent = (await db.query("SELECT a.archived, a.access_mode, a.access_targets, h.owner_id, h.removed_at FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1", [bot.agent_id])).rows[0];
  if (agent === undefined) return "invocation_not_allowed";
  const owner = await sightOf(db, bot.workspace_id, agent.owner_id);
  if (owner === null || owner.role === "guest") return "invocation_not_allowed";
  // An archived agent or one with no machine starts nothing anyway; who may speak to it is still asked.
  if (agent.archived || agent.removed_at !== null) return admits({ ownerId: agent.owner_id, mode: agent.access_mode, targets: agent.access_targets }, userId) ? null : "invocation_not_allowed";
  return "reason" in (await mayStart(db, bot.workspace_id, bot.agent_id, userId, null)) ? "invocation_not_allowed" : null;
}

export type Ending = "answer" | "nothing" | "failed" | "stopped";

/** Puts how a turn ended in line for the messenger it was asked from. */
export async function channelEnded(unit: Unit, run: pg.QueryResultRow, replyId: string | null, how: Ending): Promise<void> {
  await unit.db.query(
    "INSERT INTO bot_outbox (bot_id, turn, message_id, conversation, thread, what, state, at) " +
      "SELECT t.bot_id, t.message_id, $2, t.conversation, t.thread, $3, 'queued', $4 FROM bot_turns t JOIN bots b ON b.id = t.bot_id WHERE t.message_id = $1 AND b.status = 'active'",
    [run.message_id, replyId, how, unit.now()],
  );
}

/** A run waiting for a machine may have been asked by somebody who has since lost the right to. */
export async function channelBarred(db: pg.PoolClient, run: pg.QueryResultRow, now: number): Promise<{ code: string; message: string } | null> {
  const turn = (await db.query("SELECT t.account, t.user_id, b.id, b.workspace_id, b.agent_id FROM bot_turns t JOIN bots b ON b.id = t.bot_id WHERE t.message_id = $1", [run.message_id])).rows[0];
  if (turn === undefined) return null;
  const link = await db.query("SELECT 1 FROM bot_links WHERE bot_id = $1 AND account = $2 AND user_id = $3", [turn.id, turn.account, turn.user_id]);
  if (link.rowCount !== 0 && (await standing(db, turn as unknown as { workspace_id: string; agent_id: string }, turn.user_id, now)) === null) return null;
  return { code: "invocation_not_allowed", message: "whoever asked this from a messenger may no longer" };
}

const label = (kind: string): string => ({ telegram: "Telegram", slack: "Slack", lark: "Lark", dingtalk: "DingTalk", wecom: "WeCom" })[kind] ?? kind;

/** What the agent is told of where a message came from; null for one written in reemoat. */
export async function channelPrompt(db: pg.PoolClient, messageId: string): Promise<string | null> {
  const turn = (await db.query("SELECT t.*, b.kind FROM bot_turns t JOIN bots b ON b.id = t.bot_id WHERE t.message_id = $1", [messageId])).rows[0];
  if (turn === undefined) return null;
  const where = turn.grp ? "a group" : "a private chat";
  // Slack and Telegram number a message within its conversation, so what is kept names both.
  const message = turn.kind === "slack" || turn.kind === "telegram" ? String(turn.ext_id).slice(String(turn.ext_id).indexOf(":") + 1) : String(turn.ext_id);
  return [
    `This message came through ${label(turn.kind)}, from ${where}${turn.thread === "" ? "" : ", in a thread"}: conversation ${turn.conversation}, message ${message}, sender ${turn.account}.`,
    turn.grp ? "Everyone there reads your answer." : "",
    ADAPTERS.get(turn.kind)?.caps.filesOut === true ? "A file sent with team_chat_file reaches them there." : "A file cannot be sent back there; it stays in reemoat.",
  ]
    .filter((part) => part !== "")
    .join(" ");
}

/** Who sent each message, through what, and whether the answer arrived. */
export async function channelShown(db: pg.PoolClient, rows: pg.QueryResultRow[]): Promise<Map<string, { sender?: { id: string; name: string }; via?: string; delivery?: "failed" | "unknown" }>> {
  const out = new Map<string, { sender?: { id: string; name: string }; via?: string; delivery?: "failed" | "unknown" }>();
  const senders = rows.map((row) => row.sender_id).filter((id) => id != null);
  const names = senders.length === 0 ? [] : (await db.query("SELECT id, name FROM people WHERE id = ANY($1)", [senders])).rows;
  for (const row of rows) {
    if (row.via != null) out.set(row.id, { via: row.via, sender: { id: row.sender_id, name: names.find((one) => one.id === row.sender_id)?.name ?? "" } });
  }
  const lost = await db.query("SELECT message_id, state FROM bot_outbox WHERE message_id = ANY($1) AND state IN ('failed', 'unknown')", [rows.map((row) => row.id)]);
  for (const row of lost.rows) out.set(row.message_id, { ...out.get(row.message_id), delivery: row.state });
  return out;
}

/** An archived or deleted chat is no longer where its talk goes. */
export async function unlinkChat(db: pg.PoolClient, chatId: string, deleted: boolean): Promise<void> {
  await db.query("UPDATE bot_talks SET chat_id = NULL WHERE chat_id = $1", [chatId]);
  if (!deleted) return;
  await db.query("DELETE FROM bot_outbox WHERE turn IN (SELECT message_id FROM bot_turns WHERE chat_id = $1)", [chatId]);
  await db.query("DELETE FROM bot_turns WHERE chat_id = $1", [chatId]);
}

/** Somebody removed or made a guest is linked nowhere in the workspace any more. */
export async function forgetPerson(db: pg.PoolClient, workspaceId: string, userId: string): Promise<void> {
  for (const table of ["bot_links", "bot_codes"]) await db.query(`DELETE FROM ${table} x USING bots b WHERE b.id = x.bot_id AND b.workspace_id = $1 AND x.user_id = $2`, [workspaceId, userId]);
  await db.query("UPDATE bot_incoming i SET state = 'done', reason = 'non_workspace_member', payload = NULL FROM bots b WHERE b.id = i.bot_id AND b.workspace_id = $1 AND i.user_id = $2 AND i.state = 'waiting'", [workspaceId, userId]);
}
