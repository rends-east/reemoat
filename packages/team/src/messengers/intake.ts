import { createHash } from "node:crypto";
import type pg from "pg";
import { personActor } from "../actor.js";
import { createTaskIn } from "../edits.js";
import type { Unit } from "../feed.js";
import { lockWorkspaces } from "../feed.js";
import { clean } from "../refusal.js";
import { requireSight } from "../sight.js";
import { redact, say, seldom, talkKey, type Context } from "./context.js";
import { standing } from "./hooks.js";
import type { Adapter, Address, Event, Incoming } from "./types.js";
import { flushTalk } from "./window.js";

/** What becomes of one thing a messenger brought: every check on who sent it is here, in one transaction with its record. */

const MINUTE = 60_000;
const PER_MINUTE = 20;
const WRONG_CODES = 5;
const WRONG_MS = 15 * MINUTE;
const RECENT = 10;
const RECENT_CHARS = 1_000;
const TEXT_MAX = 100_000;
/** Kept for the repeat, but not counted against whoever keeps talking in a group. */
const UNCOUNTED = "('not_addressed_in_group', 'groups_off')";

export const codeHash = (botId: string, code: string): string => createHash("sha256").update(`${botId}:${code}`).digest("hex");

export const HELP = [
  "/help: this list",
  "/new [text]: start a new chat",
  "/clear [text]: the agent forgets what was said before",
  "/issue <title>, with a description on the next lines: create a task for the agent",
  "/link CODE: link your account (in a private chat only)",
].join("\n");

export function command(text: string): { name: string; rest: string; title: string; description: string } | null {
  const lines = text.replace(/^(\s*\n)+/, "").split("\n");
  const match = /^\/(help|new|clear|issue|link)(?:[ \t]+(.*))?$/.exec((lines[0] ?? "").replace(/\r$/, "").replace(/\s+$/, ""));
  if (match === null) return null;
  const title = (match[2] ?? "").trim();
  const description = lines.slice(1).join("\n").trim();
  return { name: match[1] as string, title, description, rest: [title, description].filter((part) => part !== "").join("\n") };
}

const short = (value: string, max = 200): string => clean(value).slice(0, max);

function cleaned(sent: Incoming, scrub: (text: string) => string): Incoming {
  const text = (value: string): string => scrub(clean(value).slice(0, TEXT_MAX)).replaceAll("mention://", "mention:\u200b//");
  return {
    ...sent,
    id: short(sent.id, 400),
    conversation: short(sent.conversation),
    thread: sent.thread === null ? null : short(sent.thread),
    replyTo: sent.replyTo === null ? null : clean(sent.replyTo).slice(0, 4_000),
    account: short(sent.account),
    accountName: scrub(short(sent.accountName)).replace(/[\r\n\]\[]/g, " "),
    text: text(sent.text),
    files: sent.files.slice(0, 100).map((file) => ({ ...file, name: short(file.name) })),
    ...(sent.quote === undefined ? {} : { quote: { ...sent.quote, name: scrub(short(sent.quote.name)), text: text(sent.quote.text).slice(0, 10_000) } }),
  };
}

interface Where {
  bot: pg.QueryResultRow;
  adapter: Adapter;
  m: Incoming;
  seq: string;
  owner: string;
}

const address = (m: Incoming): Address => ({ conversation: m.conversation, thread: m.thread, replyTo: m.replyTo, group: m.group });
const privately = (m: Incoming): Address => ({ conversation: m.account, thread: null, replyTo: null, group: false });

const mark = (unit: Unit, seq: string, reason: string): Promise<unknown> => unit.db.query("UPDATE bot_incoming SET reason = $2 WHERE seq = $1", [seq, reason]);

/** Said once the record is in, never before. */
function reply(ctx: Context, unit: Unit, at: Where, text: string, to: Address = address(at.m)): void {
  unit.after(() => void say(ctx, at.bot, to, text));
}

/** To the person alone; where that cannot reach them, a group is told to have them write. */
function tellAlone(ctx: Context, unit: Unit, at: Where, text: string): void {
  const { bot, m } = at;
  if (!seldom(ctx, `alone ${bot.id} ${m.account}`, MINUTE)) return;
  if (!m.group) return reply(ctx, unit, at, text);
  unit.after(
    () =>
      void say(ctx, bot, privately(m), text).then((told) => {
        if (!told && seldom(ctx, `group ${bot.id} ${m.conversation}`, 10 * MINUTE)) void say(ctx, bot, address(m), "Write to me in private.");
      }),
  );
}

/** A code seen by a whole group is no longer anybody's secret. */
async function burn(unit: Unit, botId: string, m: Incoming): Promise<void> {
  const words = [...new Set(`${m.text} ${m.quote?.text ?? ""}`.toUpperCase().match(/\b[A-Z0-9]{8}\b/g) ?? [])].slice(0, 100);
  if (words.length > 0) await unit.db.query("DELETE FROM bot_codes WHERE bot_id = $1 AND hash = ANY($2)", [botId, words.map((word) => codeHash(botId, word))]);
}

async function link(ctx: Context, unit: Unit, at: Where, code: string): Promise<void> {
  const { bot, m, seq } = at;
  const wrong = await unit.db.query("SELECT count(*)::int AS n FROM bot_incoming WHERE bot_id = $1 AND account = $2 AND at > $3 AND reason = 'bad_code'", [bot.id, m.account, unit.now() - WRONG_MS]);
  if (wrong.rows[0].n >= WRONG_CODES) return void (await mark(unit, seq, "too_many_codes"));
  const found = (await unit.db.query("SELECT user_id FROM bot_codes WHERE bot_id = $1 AND hash = $2 AND expires_at > $3", [bot.id, codeHash(bot.id, code.trim().toUpperCase()), unit.now()])).rows[0];
  const member = found === undefined ? undefined : (await unit.db.query("SELECT 1 FROM members WHERE workspace_id = $1 AND user_id = $2 AND role <> 'guest'", [bot.workspace_id, found.user_id])).rows[0];
  if (member === undefined) {
    await mark(unit, seq, "bad_code");
    return reply(ctx, unit, at, "That code does not work. Take a new one in reemoat.");
  }
  const held = (await unit.db.query("SELECT user_id FROM bot_links WHERE bot_id = $1 AND account = $2", [bot.id, m.account])).rows[0];
  if (held !== undefined && held.user_id !== found.user_id) {
    await mark(unit, seq, "already_linked");
    return reply(ctx, unit, at, "This account is already linked to somebody else.");
  }
  await unit.db.query(
    "INSERT INTO bot_links (id, bot_id, account, user_id, address, reply_to, account_name, at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (bot_id, account) DO UPDATE SET address = $5, reply_to = $6, account_name = $7",
    [`l_${codeHash(bot.id, `${m.account}:${seq}`).slice(0, 24)}`, bot.id, m.account, found.user_id, m.conversation, m.replyTo, m.accountName, unit.now()],
  );
  await unit.db.query("DELETE FROM bot_codes WHERE bot_id = $1 AND user_id = $2", [bot.id, found.user_id]);
  await unit.db.query("DELETE FROM bot_unlinks WHERE bot_id = $1 AND account = $2", [bot.id, m.account]);
  await unit.emitTo(bot.workspace_id, "messenger.linked", { botId: bot.id }, [found.user_id], {});
  reply(ctx, unit, at, "Linked. Write to me here.");
}

/** A Slack account linked at one bot of a workspace is the same person at the next. */
async function shared(unit: Unit, at: Where): Promise<pg.QueryResultRow | undefined> {
  const { bot, m, adapter } = at;
  if (!adapter.caps.sharedAccounts) return undefined;
  await unit.db.query(
    "INSERT INTO bot_links (id, bot_id, account, user_id, address, account_name, at) SELECT $1, $2, l.account, l.user_id, l.address, l.account_name, $5 FROM bot_links l JOIN bots b ON b.id = l.bot_id " +
      "WHERE b.workspace_id = $3 AND b.kind = $4 AND l.account = $6 AND NOT EXISTS (SELECT 1 FROM bot_unlinks x WHERE x.bot_id = $2 AND x.account = $6) ORDER BY l.at DESC LIMIT 1 ON CONFLICT DO NOTHING",
    [`l_${codeHash(bot.id, m.account).slice(0, 24)}`, bot.id, bot.workspace_id, bot.kind, unit.now(), m.account],
  );
  return (await unit.db.query("SELECT * FROM bot_links WHERE bot_id = $1 AND account = $2", [bot.id, m.account])).rows[0];
}

/** Whether there is a task to make; the person is told why not. */
async function mayIssue(ctx: Context, unit: Unit, at: Where, title: string): Promise<boolean> {
  if (title === "") {
    reply(ctx, unit, at, "Write it as: /issue <title>, with a description on the next lines.");
    return false;
  }
  const agent = (await unit.db.query("SELECT archived FROM agents WHERE id = $1", [at.bot.agent_id])).rows[0];
  if (agent.archived) {
    reply(ctx, unit, at, "This agent is archived; no task was created.");
    return false;
  }
  return true;
}

/** `/issue`, once its files are in: a task in the sender's name, for the bot's agent. */
export async function createIssue(ctx: Context, unit: Unit, bot: pg.QueryResultRow, userId: string, wanted: { title: string; description: string; fileIds: string[] }): Promise<string> {
  await unit.db.query("SAVEPOINT issue");
  try {
    const sight = await requireSight(unit.db, bot.workspace_id, userId);
    const task = await createTaskIn(unit, sight, personActor(userId), { title: wanted.title.slice(0, 500), description: wanted.description, status: "todo", agentId: bot.agent_id, projectId: null, fileIds: wanted.fileIds }, true, ctx.tell);
    const slug = (await unit.db.query("SELECT slug FROM workspaces WHERE id = $1", [bot.workspace_id])).rows[0].slug;
    return `Created ${task.key}: ${task.title}${ctx.publicUrl === null ? "" : `\n${ctx.publicUrl.replace(/\/+$/, "")}/#/w/${slug}/work/task/${task.id}`}`;
  } catch {
    // Whatever refused it, the person is told only that there is no task.
    await unit.db.query("ROLLBACK TO SAVEPOINT issue");
    return "The task could not be created.";
  }
}

async function wait(unit: Unit, at: Where, userId: string, more: Record<string, unknown>, text: string): Promise<void> {
  const { m, seq } = at;
  const payload = {
    text,
    replyTo: m.replyTo,
    group: m.group,
    accountName: m.accountName,
    ...(m.quote === undefined ? {} : { quote: m.quote }),
    files: m.files.map((file) => ({ ...file, state: "pending" })),
    ...(m.group && at.adapter.caps.recent === "fetched" ? { past: null } : {}),
    ...(m.title === undefined ? {} : { title: m.title }),
    ...more,
  };
  await unit.db.query("UPDATE bot_incoming SET state = 'waiting', user_id = $2, payload = $3 WHERE seq = $1", [seq, userId, JSON.stringify(payload)]);
}

async function talkOf(unit: Unit, at: Where): Promise<pg.QueryResultRow> {
  const { bot, m, seq } = at;
  const { rows } = await unit.db.query(
    "INSERT INTO bot_talks (id, bot_id, conversation, thread, grp, title, last_at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (bot_id, conversation, thread) DO UPDATE SET grp = $5 RETURNING *",
    [`y_${codeHash(bot.id, `talk:${seq}`).slice(0, 24)}`, bot.id, m.conversation, m.thread ?? "", m.group, m.title ?? "", unit.now()],
  );
  return rows[0];
}

async function judge(ctx: Context, unit: Unit, at: Where): Promise<void> {
  const { bot, adapter, m, seq, owner } = at;
  const groups = bot.groups_by === owner;
  if (m.group) {
    await burn(unit, bot.id, m);
    if (!groups) return void (await mark(unit, seq, "groups_off"));
    const held = await unit.db.query("SELECT 1 FROM bot_links WHERE bot_id = $1 AND account = $2", [bot.id, m.account]);
    if (held.rowCount !== 0 && adapter.caps.recent === "seen") {
      const key = talkKey(bot.id, m.conversation, m.thread);
      const seen = ctx.recent.get(key) ?? [];
      const words = [m.text, ...m.files.map((file) => `[${file.kind}]`)].join(" ").trim().slice(0, RECENT_CHARS);
      if (words !== "") {
        unit.after(() => {
          if (ctx.recent.size > 2_000) ctx.recent.clear();
          ctx.recent.set(key, [...seen, { id: m.id, account: m.account, name: m.accountName, text: words, own: false, at: ctx.feed.now(), seq }].slice(-RECENT - 5));
        });
      }
    }
    if (!m.addressed) return void (await mark(unit, seq, "not_addressed_in_group"));
  }
  const many = await unit.db.query(`SELECT count(*)::int AS n FROM bot_incoming WHERE bot_id = $1 AND account = $2 AND at > $3 AND (reason IS NULL OR reason NOT IN ${UNCOUNTED})`, [bot.id, m.account, unit.now() - MINUTE]);
  const found = command(m.text);
  let held = (await unit.db.query("SELECT * FROM bot_links WHERE bot_id = $1 AND account = $2", [bot.id, m.account])).rows[0];
  if (many.rows[0].n > PER_MINUTE) {
    await mark(unit, seq, "flood");
    if (held !== undefined && seldom(ctx, `flood ${bot.id} ${m.account}`, 10 * MINUTE)) reply(ctx, unit, at, "Too many messages; some were not taken. Try again in a minute.");
    return;
  }
  if (found?.name === "link") {
    if (!m.group) return link(ctx, unit, at, found.title);
    await mark(unit, seq, "link_in_group");
    if (seldom(ctx, `group ${bot.id} ${m.conversation}`, 10 * MINUTE)) reply(ctx, unit, at, "Write to me in private.");
    return;
  }
  held ??= await shared(unit, at);
  if (held === undefined) {
    await mark(unit, seq, "unbound_user");
    const where = ctx.publicUrl === null ? "in reemoat" : `at ${ctx.publicUrl}`;
    return tellAlone(ctx, unit, at, `I do not know you yet. Take a code ${where} (Settings, Messengers) and send me here, in private: /link CODE`);
  }
  const refused = await standing(unit.db, bot as unknown as { workspace_id: string; agent_id: string }, held.user_id, unit.now());
  if (refused !== null) {
    await mark(unit, seq, refused === "invocation_not_allowed" ? refused : "non_workspace_member");
    if (refused === "not_seen") return tellAlone(ctx, unit, at, "Open reemoat once, then write again.");
    if (refused === "invocation_not_allowed" && adapter.caps.saysRefused) tellAlone(ctx, unit, at, "You may not start this agent.");
    return;
  }
  const userId = held.user_id as string;
  await unit.db.query("UPDATE bot_links SET account_name = $3, address = CASE WHEN $4 THEN address ELSE $5 END, reply_to = CASE WHEN $4 THEN reply_to ELSE $6 END WHERE bot_id = $1 AND account = $2", [
    bot.id,
    m.account,
    m.accountName,
    m.group,
    m.conversation,
    m.replyTo,
  ]);
  let text = m.text;
  if (m.unsupported !== undefined) {
    if (adapter.caps.saysUnsupported && text === "" && m.files.length === 0) return reply(ctx, unit, at, "I cannot read that kind of message.");
    text = [text, `[${m.unsupported} not received: not supported]`].filter((part) => part !== "").join("\n");
  }
  if (found === null) return wait(unit, at, userId, {}, text);
  if (found.name === "help") return reply(ctx, unit, at, HELP);
  if (m.slash === true && m.group && found.name !== "issue") return reply(ctx, unit, at, `Mention me in the thread with /${found.name}.`);
  if (found.name === "issue") {
    if (!(await mayIssue(ctx, unit, at, found.title))) return;
    return wait(unit, at, userId, { now: true, issue: { title: found.title, description: found.description } }, "");
  }
  // What was said before the command goes before it.
  await flushTalk(ctx, unit, bot, m.conversation, m.thread ?? "", seq);
  const talk = await talkOf(unit, at);
  if (found.name === "new") {
    await unit.db.query("UPDATE bot_talks SET chat_id = NULL, since = $2 WHERE id = $1", [talk.id, unit.now()]);
    unit.after(() => void ctx.recent.delete(talkKey(bot.id, m.conversation, m.thread)));
    // A reply to the bot's own words is only how a group is spoken to.
    const bare = m.quote !== undefined && m.group && m.quote.own && !m.quote.picked;
    if (found.rest === "" && m.files.length === 0 && (m.quote === undefined || bare)) return reply(ctx, unit, at, "A new chat is started: your next message goes into it.");
    return wait(unit, at, userId, { now: true, fresh: true, ...(bare ? { quote: undefined } : {}) }, found.rest);
  }
  if (talk.chat_id !== null) await unit.db.query("UPDATE chats SET context_from = nextval('messages_ord_seq'), context_at = $2 WHERE id = $1", [talk.chat_id, unit.now()]);
  await unit.db.query("UPDATE bot_talks SET since = $2 WHERE id = $1", [talk.id, unit.now()]);
  unit.after(() => void ctx.recent.delete(talkKey(bot.id, m.conversation, m.thread)));
  if (found.rest === "" && m.files.length === 0) return reply(ctx, unit, at, "The next message starts afresh.");
  return wait(unit, at, userId, {}, found.rest);
}

async function moved(ctx: Context, botId: string, from: string, to: string): Promise<void> {
  await ctx.feed.write(async (unit) => {
    await unit.db.query("DELETE FROM bot_talks WHERE bot_id = $1 AND conversation = $3 AND thread IN (SELECT thread FROM bot_talks WHERE bot_id = $1 AND conversation = $2)", [botId, from, to]);
    for (const table of ["bot_talks", "bot_turns", "bot_outbox", "bot_incoming"]) await unit.db.query(`UPDATE ${table} SET conversation = $3 WHERE bot_id = $1 AND conversation = $2`, [botId, from, to]);
  });
}

/** Records one event and everything it leads to. Its return is what may be acknowledged. */
export async function intake(ctx: Context, row: pg.QueryResultRow, adapter: Adapter, keys: Record<string, string>, event: Event): Promise<void> {
  if ("moved" in event) return moved(ctx, row.id, short(event.moved.from), short(event.moved.to));
  if (event.fromBot || event.account === row.bot_key) return;
  const m = cleaned(event, (text) => redact(text, adapter, keys));
  if (m.account === "" || m.conversation === "") return;
  if (m.id === "") m.id = codeHash(row.id, JSON.stringify([m.account, m.text, m.files.map((file) => file.ref), Math.floor(ctx.feed.now() / MINUTE)]));
  await ctx.feed.write(async (unit) => {
    await lockWorkspaces(unit.db, [row.workspace_id]);
    const bot = (await unit.db.query("SELECT b.*, h.owner_id FROM bots b JOIN agents a ON a.id = b.agent_id JOIN machines h ON h.id = a.machine_id WHERE b.id = $1 AND b.status = 'active' AND b.generation = $2", [row.id, row.generation])).rows[0];
    if (bot === undefined) return;
    if (bot.first_message_at === null) {
      await unit.db.query("UPDATE bots SET first_message_at = $2 WHERE id = $1", [bot.id, unit.now()]);
      await unit.emit(bot.workspace_id, "messenger.changed", { botId: bot.id, agentId: bot.agent_id }, { staff: true });
    }
    const made = await unit.db.query(
      "INSERT INTO bot_incoming (bot_id, ext_id, account, conversation, thread, at, state) VALUES ($1, $2, $3, $4, $5, $6, 'done') ON CONFLICT (bot_id, ext_id) DO NOTHING RETURNING seq",
      [bot.id, m.id, m.account, m.conversation, m.thread ?? "", unit.now()],
    );
    if (made.rows[0] === undefined) return;
    await judge(ctx, unit, { bot, adapter, m, seq: made.rows[0].seq, owner: bot.owner_id });
  });
  ctx.poke();
}
