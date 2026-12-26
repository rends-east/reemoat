import type pg from "pg";
import { masked } from "../answer.js";
import { transaction } from "../db.js";
import { lockWorkspaces } from "../feed.js";
import { botOf, redact, talkKey, within, type Context } from "./context.js";
import { linkTasks, plainMentions, split } from "./format.js";
import { noticeText } from "./notices.js";
import { standing } from "./hooks.js";
import { Fault, type Address, type Adapter, type Bot, type Progress } from "./types.js";

/** What goes back: each piece is marked before it is sent, so that nothing is sent twice. */

const STALE_MS = 60 * 60_000;
const RETRY_MAX_MS = 60_000;
const EDIT_TRIES = 3;
const FILE_SEND_MS = 65_000;
const SEND_MS = 15_000;

const ENDINGS = new Set(["answer", "nothing", "failed", "stopped"]);
const WORKS: Record<string, string> = { read: "Reading", edit: "Editing", delete: "Deleting", move: "Moving", search: "Searching", execute: "Running a command", think: "Thinking", fetch: "Fetching" };

/** One call at a time in a talk. */
export function once(busy: Map<string, Promise<void>>, key: string, work: () => Promise<void>, failed: (error: unknown) => void): void {
  if (busy.has(key)) return;
  busy.set(
    key,
    work()
      .catch(failed)
      .finally(() => void busy.delete(key)),
  );
}

interface Sending {
  row: pg.QueryResultRow;
  bot: pg.QueryResultRow;
  turn: pg.QueryResultRow;
  adapter: Adapter;
  handle: Bot;
}

const addressOf = (turn: pg.QueryResultRow): Address => ({ conversation: turn.conversation, thread: turn.thread || null, replyTo: turn.reply_to, group: turn.grp });

/** Asked before every piece and every step shown. */
async function allowed(ctx: Context, botId: string, turn: pg.QueryResultRow): Promise<pg.QueryResultRow | null> {
  return transaction(ctx.pool, async (db) => {
    const bot = (await db.query("SELECT b.*, h.owner_id FROM bots b JOIN agents a ON a.id = b.agent_id JOIN machines h ON h.id = a.machine_id WHERE b.id = $1 AND b.status = 'active'", [botId])).rows[0];
    if (bot === undefined || (turn.grp && bot.groups_by !== bot.owner_id)) return null;
    const link = await db.query("SELECT 1 FROM bot_links WHERE bot_id = $1 AND account = $2 AND user_id = $3", [botId, turn.account, turn.user_id]);
    if (link.rowCount === 0 || (await standing(db, bot as unknown as { workspace_id: string; agent_id: string }, turn.user_id, ctx.feed.now())) !== null) return null;
    return bot;
  });
}

/** The answer's later pieces do not go without the earlier ones, and its chat says so. */
export async function undelivered(ctx: Context, row: pg.QueryResultRow, state: "failed" | "unknown"): Promise<void> {
  await ctx.pool.query("UPDATE bot_outbox SET state = $2, body = NULL WHERE id = $1", [row.id, state]);
  await ctx.pool.query("UPDATE bot_outbox SET state = 'failed', body = NULL WHERE COALESCE(answer, id) = $1 AND state = 'queued'", [row.answer ?? row.id]);
  if (row.message_id === null) return;
  await ctx.feed.write(async (unit) => {
    const chat = (await unit.db.query("SELECT c.* FROM chats c JOIN messages m ON m.chat_id = c.id WHERE m.id = $1", [row.message_id])).rows[0];
    if (chat === undefined) return;
    await lockWorkspaces(unit.db, [chat.workspace_id]);
    await unit.emitTo(chat.workspace_id, "chat.changed", { chatId: chat.id }, [chat.user_id], {});
  });
}

/** Turns "this turn ended so" into the pieces that say it, in its place in the line. */
async function expand(ctx: Context, s: Sending): Promise<void> {
  const { row, turn, adapter, handle, bot } = s;
  const caps = adapter.caps;
  const pieces: { what: string; body?: string; fileId?: string }[] = [];
  const shown = turn.progress !== null && turn.progress !== "";
  const sign = turn.sign !== null && turn.sign !== "-";
  if (row.what === "answer") {
    const reply = (await ctx.pool.query("SELECT text FROM messages WHERE id = $1", [row.message_id])).rows[0];
    if (reply === undefined) return void (await ctx.pool.query("DELETE FROM bot_outbox WHERE id = $1", [row.id]));
    const workspace = (await ctx.pool.query("SELECT slug, prefix FROM workspaces WHERE id = $1", [bot.workspace_id])).rows[0];
    const keys = [...String(reply.text).matchAll(new RegExp(`${workspace.prefix}-(\\d{1,9})`, "g"))].map((match) => Number(match[1])).slice(0, 200);
    const tasks = keys.length === 0 ? [] : (await ctx.pool.query("SELECT id, number FROM tasks WHERE workspace_id = $1 AND number = ANY($2)", [bot.workspace_id, keys])).rows;
    const at = ctx.publicUrl === null ? null : `${ctx.publicUrl.replace(/\/+$/, "")}/#/w/${workspace.slug}/work/task/`;
    const text = linkTasks(plainMentions(redact(masked(reply.text), adapter, handle.keys)), workspace.prefix, at, new Map(tasks.map((task) => [task.number, task.id])));
    const cut = text.trim() === "" ? [] : split(text, caps.limit, caps.unit);
    cut.forEach((body, i) => pieces.push({ what: "text", body: caps.numbered && cut.length > 1 ? `${body}\n(${i + 1}/${cut.length})` : body }));
    const files = (await ctx.pool.query("SELECT id, name, size FROM files WHERE message_id = $1 ORDER BY ord", [row.message_id])).rows;
    const stays: string[] = [];
    for (const file of files) {
      if (caps.filesOut && adapter.sendFile !== undefined && ctx.store !== null) pieces.push({ what: "file", fileId: file.id });
      else stays.push(file.name);
    }
    if (stays.length > 0) pieces.push({ what: "text", body: `Kept in reemoat: ${stays.join(", ")}` });
    if (cut.length === 0 && shown) pieces.unshift({ what: "remove" });
  } else if (row.what === "failed") {
    if (caps.saysFailed) pieces.push({ what: "text", body: "The run failed; see reemoat." });
    else if (shown) pieces.push({ what: "remove" });
  } else if (caps.closing && (sign || shown)) {
    pieces.push({ what: "text", body: row.what === "stopped" ? "Cancelled." : "There is nothing to answer." });
  } else if (shown) pieces.push({ what: row.what === "stopped" ? "settle" : "remove" });
  await transaction(ctx.pool, async (db) => {
    if ((await db.query("DELETE FROM bot_outbox WHERE id = $1 AND state = 'queued'", [row.id])).rowCount === 0) return;
    for (const [i, piece] of pieces.entries()) {
      await db.query(
        "INSERT INTO bot_outbox (answer, piece, bot_id, turn, message_id, conversation, thread, what, body, file_id, state, at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'queued', $11)",
        [row.id, i, row.bot_id, row.turn, row.message_id, row.conversation, row.thread, piece.what, piece.body ?? null, piece.fileId ?? null, row.at],
      );
    }
  });
}

async function textOf(ctx: Context, runOfMessage: string): Promise<string> {
  const { rows } = await ctx.pool.query("SELECT text FROM runs WHERE message_id = $1 ORDER BY ord DESC LIMIT 1", [runOfMessage]);
  return rows[0]?.text ?? "";
}

/** What a run has said and done so far. A step's target is for a private chat of an agent that shows details. */
async function view(ctx: Context, runId: string, startedAt: number, detail: boolean, shown: number): Promise<Progress> {
  const { rows } = await ctx.pool.query("SELECT kind, data FROM run_events WHERE run_id = $1 AND kind IN ('text', 'tool_call') ORDER BY seq DESC LIMIT 600", [runId]);
  let text = "";
  let message: unknown;
  const steps: string[] = [];
  for (const row of rows.reverse()) {
    if (row.kind === "tool_call") {
      const work = WORKS[row.data?.kind] ?? "Working";
      steps.push(detail && typeof row.data?.title === "string" ? `${work}: ${row.data.title.replace(/^mcp__\w+?__/, "").replace(/\s+/g, " ").slice(0, 80)}` : work);
    } else if (row.data?.role === "agent" && row.data.thought !== true && typeof row.data.text === "string") {
      if (text !== "" && row.data.messageId !== message) text += "\n\n";
      message = row.data.messageId;
      text += row.data.text;
    }
  }
  return { text: plainMentions(masked(text)), steps: steps.slice(-shown).map((step) => masked(step)), seconds: Math.max(0, Math.round((ctx.feed.now() - startedAt) / 1_000)) };
}

async function deliver(ctx: Context, s: Sending): Promise<string | null> {
  const { row, turn, adapter, handle } = s;
  const to = addressOf(turn);
  const progress = turn.progress !== null && turn.progress !== "" ? (turn.progress as string) : null;
  if (row.what === "remove") {
    if (progress !== null) await within(adapter.remove?.(handle, to, progress) ?? Promise.resolve(), SEND_MS);
    return progress;
  }
  if (row.what === "settle") {
    if (progress === null) return null;
    const text = plainMentions(redact(masked(await textOf(ctx, turn.message_id)), adapter, handle.keys));
    if (text.trim() === "") await within(adapter.remove?.(handle, to, progress) ?? Promise.resolve(), SEND_MS);
    else await within(adapter.send(handle, to, { text: split(text, adapter.caps.limit, adapter.caps.unit)[0] as string, into: progress }), SEND_MS);
    return progress;
  }
  if (row.what === "file") {
    const file = (await ctx.pool.query("SELECT id, name, size, type FROM files WHERE id = $1", [row.file_id])).rows[0];
    const stream = file === undefined ? null : await ctx.store?.read(file.id);
    if (stream == null || adapter.sendFile === undefined) throw new Fault("refused");
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk as Buffer);
    return within(adapter.sendFile(handle, to, { name: file.name, type: file.type, bytes: Buffer.concat(chunks) }), FILE_SEND_MS);
  }
  const into = row.piece === 0 && row.answer !== null ? (progress ?? (adapter.caps.closing && turn.sign !== "-" ? turn.sign : null)) : null;
  // Quoted above the first piece alone.
  const asked = turn.grp && row.piece === 0
    ? (await ctx.pool.query("SELECT m.text, l.account_name FROM messages m LEFT JOIN bot_links l ON l.bot_id = $2 AND l.account = $3 WHERE m.id = $1", [turn.message_id, turn.bot_id, turn.account])).rows[0]
    : undefined;
  return within(adapter.send(handle, to, { text: row.body, into, ...(asked === undefined ? {} : { asked: { name: asked.account_name ?? "", text: asked.text } }) }), SEND_MS);
}

/** A notice has no turn: it goes to one linked person in private, if they are still linked and still see it. */
async function tellNotice(ctx: Context, row: pg.QueryResultRow): Promise<void> {
  const bot = (await ctx.pool.query("SELECT * FROM bots WHERE id = $1 AND status = 'active'", [row.bot_id])).rows[0];
  const opened = bot === undefined ? null : botOf(ctx, bot);
  const found = opened === null || ctx.feed.now() - Number(row.at) > STALE_MS ? null : await noticeText(ctx, row.body, opened.adapter, opened.bot.keys);
  const link = found === null ? 0 : (await ctx.pool.query("SELECT 1 FROM bot_links WHERE bot_id = $1 AND address = $2 AND user_id = $3", [row.bot_id, row.conversation, found.userId])).rowCount;
  if (opened === null || found === null || link === 0) return void (await ctx.pool.query("DELETE FROM bot_outbox WHERE id = $1", [row.id]));
  if ((await ctx.pool.query("UPDATE bot_outbox SET state = 'sending', tries = tries + 1 WHERE id = $1 AND state = 'queued'", [row.id])).rowCount === 0) return;
  try {
    await within(opened.adapter.send(opened.bot, { conversation: row.conversation, thread: null, replyTo: null, group: false }, { text: found.text }), SEND_MS);
    await ctx.pool.query("UPDATE bot_outbox SET state = 'sent', body = NULL WHERE id = $1", [row.id]);
  } catch (error) {
    const fault = error instanceof Fault ? error : null;
    if (fault?.code === "rate_limited" && row.tries < opened.adapter.caps.retryLimited) {
      return void (await ctx.pool.query("UPDATE bot_outbox SET state = 'queued', not_before = $2 WHERE id = $1", [row.id, ctx.feed.now() + Math.min(fault.retryAfterMs, RETRY_MAX_MS)]));
    }
    // The notice stays in the inbox; there is nothing more to say of it.
    ctx.onWarning(`messenger ${bot.kind} ${bot.id}: not sent: ${fault?.code ?? "unknown"}`);
    await undelivered(ctx, row, fault?.code === "refused" ? "failed" : "unknown");
    if (fault?.code === "refused") await another(ctx, row, found!.userId);
  }
}

/** A notice one bot certainly did not deliver goes by the bot its person linked last; that one's failure ends it. */
async function another(ctx: Context, row: pg.QueryResultRow, userId: string): Promise<void> {
  const last = (
    await ctx.pool.query(
      "SELECT b.id, l.address FROM bot_links l JOIN bots b ON b.id = l.bot_id JOIN bots failed ON failed.id = $1 " +
        "WHERE l.user_id = $2 AND b.workspace_id = failed.workspace_id AND b.kind = failed.kind AND b.status = 'active' ORDER BY l.at DESC, l.id LIMIT 1",
      [row.bot_id, userId],
    )
  ).rows[0];
  if (last === undefined || last.id === row.bot_id) return;
  await ctx.pool.query("INSERT INTO bot_outbox (bot_id, conversation, thread, what, body, state, at) VALUES ($1, $2, '', 'notice', $3, 'queued', $4)", [last.id, last.address, row.body, row.at]);
}

async function send(ctx: Context, row: pg.QueryResultRow): Promise<void> {
  if (row.what === "notice") return tellNotice(ctx, row);
  const turn = (await ctx.pool.query("SELECT * FROM bot_turns WHERE message_id = $1", [row.turn])).rows[0];
  if (turn === undefined) return void (await ctx.pool.query("DELETE FROM bot_outbox WHERE id = $1", [row.id]));
  if (ctx.feed.now() - Number(row.at) > STALE_MS) return undelivered(ctx, row, "failed");
  const bot = await allowed(ctx, row.bot_id, turn);
  // Only an answer is missed; a note that there is none is simply not sent.
  if (bot === null) return ENDINGS.has(row.what) && row.what !== "answer" ? void (await ctx.pool.query("DELETE FROM bot_outbox WHERE id = $1", [row.id])) : undelivered(ctx, row, "failed");
  const opened = botOf(ctx, bot);
  if (opened === null) return undelivered(ctx, row, "failed");
  const s: Sending = { row, bot, turn, adapter: opened.adapter, handle: opened.bot };
  if (ENDINGS.has(row.what)) return expand(ctx, s);
  if ((await ctx.pool.query("UPDATE bot_outbox SET state = 'sending', tries = tries + 1 WHERE id = $1 AND state = 'queued'", [row.id])).rowCount === 0) return;
  try {
    const ref = await deliver(ctx, s);
    await ctx.pool.query("UPDATE bot_outbox SET state = 'sent', body = NULL WHERE id = $1", [row.id]);
    // The bot's own words are part of what was just said in a group.
    if (turn.grp && row.what === "text" && opened.adapter.caps.recent === "seen") {
      const key = talkKey(bot.id, turn.conversation, turn.thread);
      const seen = ctx.recent.get(key) ?? [];
      ctx.recent.set(key, [...seen, { id: ref ?? "", account: bot.bot_key, name: bot.name, text: String(row.body).slice(0, 1_000), own: true, at: ctx.feed.now() }].slice(-15));
    }
  } catch (error) {
    const fault = error instanceof Fault ? error : null;
    const tries = row.tries + 1;
    const caps = opened.adapter.caps;
    const again = (ms: number): Promise<unknown> => ctx.pool.query("UPDATE bot_outbox SET state = 'queued', not_before = $2 WHERE id = $1", [row.id, ctx.feed.now() + ms]);
    const rewrite = caps.rewrites && (row.what === "settle" || row.what === "remove" || (row.piece === 0 && turn.progress));
    if (fault?.code === "rate_limited" && tries <= caps.retryLimited) return void (await again(Math.min(fault.retryAfterMs, RETRY_MAX_MS)));
    const lost = fault === null || fault.code === "unknown" || fault.code === "unreachable" || fault.code === "garbage";
    if (lost && rewrite && tries < EDIT_TRIES) return void (await again(1_000));
    ctx.onWarning(`messenger ${bot.kind} ${bot.id}: not sent: ${fault?.code ?? "unknown"}`);
    if (row.what === "settle" || row.what === "remove") return void (await ctx.pool.query("UPDATE bot_outbox SET state = 'sent' WHERE id = $1", [row.id]));
    if (row.what !== "file") return undelivered(ctx, row, lost ? "unknown" : "failed");
    // One file that would not go says so and holds back nothing else.
    const file = (await ctx.pool.query("SELECT name FROM files WHERE id = $1", [row.file_id])).rows[0];
    await ctx.pool.query("UPDATE bot_outbox SET state = $2 WHERE id = $1", [row.id, lost ? "unknown" : "failed"]);
    await ctx.pool.query(
      "INSERT INTO bot_outbox (answer, piece, bot_id, turn, message_id, conversation, thread, what, body, state, at) VALUES ($1, $2, $3, $4, $5, $6, $7, 'text', $8, 'queued', $9)",
      [row.answer, row.piece + 1_000, row.bot_id, row.turn, row.message_id, row.conversation, row.thread, `${file?.name ?? "A file"} was not sent; it is kept in reemoat.`, row.at],
    );
  }
}

const failure =
  (ctx: Context, botId: string) =>
  (error: unknown): void =>
    ctx.onWarning(`messengers: ${botId}: ${String((error as { code?: unknown }).code ?? "failed")}`);

export async function drain(ctx: Context, botId: string, busy: Map<string, Promise<void>>): Promise<void> {
  const { rows } = await ctx.pool.query(
    "SELECT DISTINCT ON (conversation, thread) * FROM bot_outbox WHERE bot_id = $1 AND state = 'queued' ORDER BY conversation, thread, COALESCE(answer, id), piece",
    [botId],
  );
  for (const row of rows) {
    if (Number(row.not_before) > ctx.feed.now()) continue;
    once(busy, talkKey(botId, row.conversation, row.thread), () => send(ctx, row), failure(ctx, botId));
  }
}

const LIVE = "('queued', 'claimed', 'waiting_folder', 'running')";

/** Shows what is going on: a growing message where the messenger has one, else a mark on and off. */
export async function show(ctx: Context, bot: pg.QueryResultRow, busy: Map<string, Promise<void>>): Promise<void> {
  const opened = botOf(ctx, bot);
  if (opened === null) return;
  const { adapter, bot: handle } = opened;
  if (adapter.caps.progress && adapter.progress !== undefined) {
    const { rows } = await ctx.pool.query(
      "SELECT t.*, r.id AS run_id, r.started_at, a.tool_details, h.owner_id FROM bot_turns t JOIN runs r ON r.message_id = t.message_id AND r.status = 'running' AND NOT r.cancelling " +
        "JOIN agents a ON a.id = r.agent_id JOIN machines h ON h.id = r.machine_id WHERE t.bot_id = $1 AND t.progress IS DISTINCT FROM ''",
      [bot.id],
    );
    for (const turn of rows) {
      const said = `progress ${turn.message_id}`;
      if (ctx.feed.now() - (ctx.said.get(said) ?? -Infinity) < (turn.grp ? 3_000 : 1_000)) continue;
      once(
        busy,
        talkKey(bot.id, turn.conversation, turn.thread),
        async () => {
          if ((await allowed(ctx, bot.id, turn)) === null) return;
          if (adapter.caps.stepsForOwner && (turn.grp || turn.user_id !== turn.owner_id)) return;
          const now = await view(ctx, turn.run_id, Number(turn.started_at), !turn.grp && turn.tool_details === "everyone", adapter.caps.steps);
          if (now.text === "" && now.steps.length === 0) return;
          now.text = redact(now.text, adapter, handle.keys);
          ctx.said.set(said, ctx.feed.now());
          // Marked before the first is sent: a server killed here makes no second one.
          if (turn.progress === null && (await ctx.pool.query("UPDATE bot_turns SET progress = '' WHERE message_id = $1 AND progress IS NULL", [turn.message_id])).rowCount === 0) return;
          try {
            // A messenger with a waiting message of its own shows the steps in that one.
            const open = adapter.caps.closing && turn.sign !== "-" && turn.sign !== "+" ? turn.sign : null;
            const ref = await within(adapter.progress!(handle, addressOf(turn), now, turn.progress ?? open), SEND_MS);
            if (turn.progress === null) await ctx.pool.query("UPDATE bot_turns SET progress = $2 WHERE message_id = $1", [turn.message_id, ref]);
          } catch (error) {
            const refused = error instanceof Fault && (error.code === "rate_limited" || error.code === "refused");
            if (error instanceof Fault && error.retryAfterMs > 0) ctx.said.set(said, ctx.feed.now() + error.retryAfterMs);
            if (refused && turn.progress === null) await ctx.pool.query("UPDATE bot_turns SET progress = NULL WHERE message_id = $1", [turn.message_id]);
          }
        },
        failure(ctx, bot.id),
      );
    }
  }
  if (adapter.sign === undefined) return;
  const live = `EXISTS (SELECT 1 FROM runs r WHERE r.message_id = t.message_id AND r.status IN ${LIVE})`;
  const { rows } = await ctx.pool.query(
    `SELECT t.*, ${live} AS live FROM bot_turns t WHERE t.bot_id = $1 AND ((t.sign IS NULL AND ${live}) OR (t.sign IS NOT NULL AND t.sign <> '-' AND (NOT ${live} AND NOT EXISTS (SELECT 1 FROM bot_outbox o WHERE o.turn = t.message_id AND o.state IN ('queued', 'sending')) OR ${adapter.caps.signEveryMs === undefined ? "false" : live})))`,
    [bot.id],
  );
  for (const turn of rows) {
    const said = `sign ${turn.message_id}`;
    if (turn.sign !== null && turn.live && ctx.feed.now() - (ctx.said.get(said) ?? -Infinity) < (adapter.caps.signEveryMs as number)) continue;
    once(
      busy,
      `sign ${turn.message_id}`,
      async () => {
        ctx.said.set(said, ctx.feed.now());
        const on = turn.live as boolean;
        const run = on ? undefined : (await ctx.pool.query("SELECT status FROM runs WHERE message_id = $1 ORDER BY ord DESC LIMIT 1", [turn.message_id])).rows[0];
        await ctx.pool.query("UPDATE bot_turns SET sign = $2 WHERE message_id = $1", [turn.message_id, on ? (turn.sign ?? "+") : "-"]);
        // A mark that fails changes nothing about the run.
        const ref = await within(adapter.sign!(handle, addressOf(turn), on, turn.sign === "+" ? null : turn.sign, run?.status === "succeeded"), SEND_MS).catch(() => null);
        if (on && ref !== null) await ctx.pool.query("UPDATE bot_turns SET sign = $2 WHERE message_id = $1 AND sign <> '-'", [turn.message_id, ref]);
      },
      failure(ctx, bot.id),
    );
  }
}

/** Taking over: what was under way when somebody stopped is never sent again, and old marks come off. */
export async function recover(ctx: Context): Promise<void> {
  const { rows } = await ctx.pool.query("SELECT * FROM bot_outbox WHERE state = 'sending'");
  for (const row of rows) await undelivered(ctx, row, "unknown");
  const marked = await ctx.pool.query("SELECT t.*, b.kind FROM bot_turns t JOIN bots b ON b.id = t.bot_id WHERE t.sign IS NOT NULL AND t.sign <> '-' AND b.status = 'active'");
  for (const turn of marked.rows) {
    const bot = (await ctx.pool.query("SELECT * FROM bots WHERE id = $1", [turn.bot_id])).rows[0];
    const opened = botOf(ctx, bot);
    if (opened?.adapter.sign === undefined || opened.adapter.caps.closing) continue;
    await ctx.pool.query("UPDATE bot_turns SET sign = '-' WHERE message_id = $1", [turn.message_id]);
    void within(opened.adapter.sign(opened.bot, addressOf(turn), false, turn.sign === "+" ? null : turn.sign, false), SEND_MS).catch(() => {});
  }
}
