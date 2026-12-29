import { randomInt } from "node:crypto";
import type pg from "pg";
import { transaction } from "../db.js";
import { enter, type Unit } from "../feed.js";
import { badRequest, newId, notFound, Refusal } from "../refusal.js";
import { guest, need, requireSight, type Sight } from "../sight.js";
import { within, type Context } from "./context.js";
import { codeHash } from "./intake.js";
import { ADAPTERS } from "./registry.js";
import { Fault, type Adapter, type Identity, type Signin, type SigninState } from "./types.js";

/** The connections as people manage them: bots, their codes and links, and the groups they are in. */

const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_MS = 10 * 60_000;
const SIGNIN_MS = 30 * 60_000;
const SIGNIN_WINDOW_MS = 10 * 60_000;
const PERSON_SIGNINS = 5;
const WORKSPACE_SIGNINS = 30;
const POLL_MS = 40_000;

const BOT = "SELECT b.*, h.owner_id, a.archived FROM bots b JOIN agents a ON a.id = b.agent_id JOIN machines h ON h.id = a.machine_id";

const administers = (sight: Sight): boolean => sight.role === "owner" || sight.role === "admin";
const connects = (sight: Sight, adapter: Adapter | undefined, ownerId: string): boolean => administers(sight) || (adapter?.agentOwnerConnects === true && !guest(sight) && ownerId === sight.userId);

const reading = <T>(ctx: Context, work: (db: pg.PoolClient) => Promise<T>): Promise<T> => transaction(ctx.pool, work, "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");

async function memberSight(db: pg.PoolClient, workspaceId: string, userId: string): Promise<Sight> {
  const sight = await requireSight(db, workspaceId, userId);
  need(sight, "owner", "admin", "member");
  return sight;
}

async function heldBot(db: pg.PoolClient, workspaceId: string, botId: string): Promise<pg.QueryResultRow> {
  const row = (await db.query(`${BOT} WHERE b.id = $1 AND b.workspace_id = $2`, [botId, workspaceId])).rows[0];
  if (row === undefined) throw notFound();
  return row;
}

const hint = (unit: Unit, bot: pg.QueryResultRow): Promise<void> => unit.emit(bot.workspace_id, "messenger.changed", { botId: bot.id, agentId: bot.agent_id }, { staff: true });

async function botView(db: pg.PoolClient, sight: Sight, row: pg.QueryResultRow): Promise<object> {
  const linked = await db.query("SELECT 1 FROM bot_links WHERE bot_id = $1 AND user_id = $2", [row.id, sight.userId]);
  const may = connects(sight, ADAPTERS.get(row.kind), row.owner_id);
  return {
    id: row.id,
    kind: row.kind,
    agentId: row.agent_id,
    name: row.name,
    handle: row.handle,
    status: row.status,
    groups: row.groups_by === row.owner_id,
    link: row.link,
    problem: row.problem,
    firstMessageAt: row.first_message_at === null ? null : Number(row.first_message_at),
    waitingFirstMessage: ADAPTERS.get(row.kind)?.caps.awaitsFirst === true && row.status === "active" && row.first_message_at === null,
    installedBy: row.installed_by,
    linked: linked.rowCount !== 0,
    may: { remove: may, groups: may || row.owner_id === sight.userId },
  };
}

export function listBots(ctx: Context, workspaceId: string, userId: string): Promise<object> {
  return reading(ctx, async (db) => {
    const sight = await memberSight(db, workspaceId, userId);
    const bots: object[] = [];
    for (const row of (await db.query(`${BOT} WHERE b.workspace_id = $1 ORDER BY b.created_at, b.id`, [workspaceId])).rows) bots.push(await botView(db, sight, row));
    const kinds = [...ADAPTERS.values()].map((one) => ({ kind: one.kind, connect: one.connect, keys: one.keys, filesOut: one.caps.filesOut }));
    return { configured: ctx.vault.keyed, kinds, bots };
  });
}

/** Whether `userId` may put a bot of this kind on the agent now. */
async function mayConnect(db: pg.PoolClient, sight: Sight, adapter: Adapter, agentId: string): Promise<void> {
  const agent = (await db.query("SELECT a.archived, h.owner_id FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1 AND a.workspace_id = $2 AND NOT a.builder", [agentId, sight.workspaceId])).rows[0];
  if (agent === undefined) throw notFound();
  if (!connects(sight, adapter, agent.owner_id)) throw new Refusal(403, "forbidden", "you may not connect a messenger to this agent");
  if (agent.archived) throw new Refusal(409, "agent_archived", "that agent is archived");
}

const unreachable = (): Refusal => new Refusal(503, "messenger_unreachable", "the messenger could not be reached");

async function identified(ctx: Context, adapter: Adapter, keys: Record<string, string>): Promise<Identity> {
  try {
    return await within(adapter.identify(keys, ctx.hooks[adapter.kind]?.api ?? null), 25_000);
  } catch (error) {
    const code = error instanceof Fault ? error.code : null;
    if (code === "keys_rejected") throw new Refusal(400, "keys_rejected", "the messenger rejected these keys");
    if (code === "webhook_set") throw new Refusal(400, "webhook_set", "this bot has a webhook set; remove it first");
    throw unreachable();
  }
}

const botExists = (): Refusal => new Refusal(409, "bot_exists", "this agent has a bot of that kind: say replace to put another in its place");

async function store(ctx: Context, workspaceId: string, userId: string, agentId: string, adapter: Adapter, keys: Record<string, string>, who: Identity, account?: SigninState["account"], replace = false): Promise<{ bot: object; made: boolean }> {
  try {
    return await ctx.feed.write(async (unit) => {
      const sight = await enter(unit, workspaceId, userId);
      need(sight, "owner", "admin", "member");
      await mayConnect(unit.db, sight, adapter, agentId);
      const taken = (await unit.db.query(`${BOT} WHERE b.kind = $1 AND b.bot_key = $2 FOR UPDATE OF b`, [adapter.kind, who.botKey])).rows[0];
      if (taken !== undefined && taken.agent_id !== agentId) {
        if (taken.status === "active") {
          if (taken.workspace_id !== workspaceId) throw new Refusal(409, "bot_taken_elsewhere", "this bot is connected elsewhere on this server");
          throw new Refusal(409, taken.archived ? "bot_taken_archived" : "bot_taken_here", taken.archived ? "an archived agent holds this bot; disconnect it first" : "another agent holds this bot");
        }
        await unit.db.query("DELETE FROM bots WHERE id = $1", [taken.id]);
      }
      const mine = (await unit.db.query("SELECT * FROM bots WHERE agent_id = $1 AND kind = $2", [agentId, adapter.kind])).rows[0];
      if (mine?.status === "active" && !replace) throw botExists();
      const id = (mine?.id as string | undefined) ?? newId("b");
      const sealed = ctx.vault.seal(workspaceId, id, "bot", { ...keys, ...who.more });
      if (mine === undefined) {
        await unit.db.query("INSERT INTO bots (id, workspace_id, kind, bot_key, agent_id, name, handle, secrets, status, installed_by, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active', $9, $10)", [
          id,
          workspaceId,
          adapter.kind,
          who.botKey,
          agentId,
          who.name,
          who.handle,
          sealed,
          userId,
          unit.now(),
        ]);
      } else {
        const other = mine.bot_key !== who.botKey;
        if (other) {
          const gone = ["bot_talks", "bot_turns", "bot_outbox", "bot_incoming", "bot_codes", ...(adapter.caps.keepsLinksOnNewBot ? [] : ["bot_links", "bot_unlinks"])];
          for (const table of gone) await unit.db.query(`DELETE FROM ${table} WHERE bot_id = $1`, [id]);
        }
        await unit.db.query(
          "UPDATE bots SET bot_key = $2, name = $3, handle = $4, secrets = $5, status = 'active', problem = NULL, link = 'connecting', first_message_at = NULL, cursor = CASE WHEN $6 THEN NULL ELSE cursor END, installed_by = $7, generation = generation + 1 WHERE id = $1",
          [id, who.botKey, who.name, who.handle, sealed, other, userId],
        );
      }
      if (account !== undefined) {
        await unit.db.query(
          "INSERT INTO bot_links (id, bot_id, account, user_id, address, account_name, at) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (bot_id, account) DO UPDATE SET user_id = $4, address = $5",
          [newId("l"), id, account.account, userId, account.address, account.name, unit.now()],
        );
        await unit.db.query("DELETE FROM bot_unlinks WHERE bot_id = $1 AND account = $2", [id, account.account]);
      }
      const bot = await heldBot(unit.db, workspaceId, id);
      await hint(unit, bot);
      unit.after(ctx.poke);
      return { bot: await botView(unit.db, sight, bot), made: mine === undefined };
    });
  } catch (error) {
    // Two at once: the index lets one through.
    if ((error as { code?: unknown }).code === "23505") throw new Refusal(409, "bot_taken_here", "another agent holds this bot");
    throw error;
  }
}

async function requireConnect(ctx: Context, workspaceId: string, userId: string, adapter: Adapter, agentId: string): Promise<void> {
  await reading(ctx, async (db) => mayConnect(db, await memberSight(db, workspaceId, userId), adapter, agentId));
  if (!ctx.vault.keyed) throw new Refusal(409, "secrets_not_configured", "this server has no key to keep secrets under");
}

export async function connectBot(ctx: Context, workspaceId: string, userId: string, agentId: string, kind: string, sent: unknown, replace = false): Promise<{ bot: object; made: boolean }> {
  const adapter = ADAPTERS.get(kind);
  if (adapter === undefined || adapter.connect === "qr") throw badRequest("that messenger is not connected with keys");
  const given = typeof sent === "object" && sent !== null ? (sent as Record<string, unknown>) : {};
  const keys: Record<string, string> = {};
  for (const name of adapter.keys) {
    const value = given[name];
    if (adapter.optional?.includes(name) === true && (value === undefined || value === "")) continue;
    if (typeof value !== "string" || value.trim() === "" || value.length > 4_000) throw badRequest(`keys.${name} is required`);
    keys[name] = value.trim();
  }
  await requireConnect(ctx, workspaceId, userId, adapter, agentId);
  // Said before the messenger is asked anything.
  if (!replace) {
    const living = await reading(ctx, (db) => db.query("SELECT 1 FROM bots WHERE agent_id = $1 AND kind = $2 AND workspace_id = $3 AND status = 'active'", [agentId, adapter.kind, workspaceId]));
    if (living.rowCount !== 0) throw botExists();
  }
  return store(ctx, workspaceId, userId, agentId, adapter, keys, await identified(ctx, adapter, keys), undefined, replace);
}

export async function setGroups(ctx: Context, workspaceId: string, userId: string, botId: string, on: boolean): Promise<object> {
  return ctx.feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin", "member");
    const bot = await heldBot(unit.db, workspaceId, botId);
    const owns = bot.owner_id === userId;
    if (on ? !owns : !owns && !connects(sight, ADAPTERS.get(bot.kind), bot.owner_id)) throw new Refusal(403, "forbidden", "only the owner of the agent's machine turns groups on");
    await unit.db.query("UPDATE bots SET groups_by = $2 WHERE id = $1", [botId, on ? userId : null]);
    await hint(unit, bot);
    return botView(unit.db, sight, await heldBot(unit.db, workspaceId, botId));
  });
}

export async function revokeBot(ctx: Context, workspaceId: string, userId: string, botId: string): Promise<void> {
  await ctx.feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin", "member");
    const bot = await heldBot(unit.db, workspaceId, botId);
    if (!connects(sight, ADAPTERS.get(bot.kind), bot.owner_id)) throw new Refusal(403, "forbidden", "you may not disconnect this bot");
    if (bot.status === "revoked") return;
    await unit.db.query("UPDATE bots SET status = 'revoked', secrets = NULL, cursor = NULL, problem = NULL, link = 'connecting', generation = generation + 1 WHERE id = $1", [botId]);
    await unit.db.query("DELETE FROM bot_codes WHERE bot_id = $1", [botId]);
    await unit.db.query("UPDATE bot_links SET reply_to = NULL WHERE bot_id = $1", [botId]);
    await unit.db.query("UPDATE bot_outbox SET state = 'failed', body = NULL WHERE bot_id = $1 AND state = 'queued'", [botId]);
    await unit.db.query("UPDATE bot_incoming SET state = 'done', reason = 'revoked_installation', payload = NULL WHERE bot_id = $1 AND state = 'waiting'", [botId]);
    await hint(unit, bot);
    unit.after(ctx.poke);
  });
}

export async function takeCode(ctx: Context, workspaceId: string, userId: string, botId: string): Promise<{ code: string; expiresAt: number }> {
  return ctx.feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner", "admin", "member");
    const bot = await heldBot(unit.db, workspaceId, botId);
    if (bot.status !== "active") throw new Refusal(409, "not_active", "that bot is not connected");
    const code = Array.from({ length: 8 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("");
    const expiresAt = unit.now() + CODE_MS;
    await unit.db.query("INSERT INTO bot_codes (bot_id, user_id, hash, expires_at) VALUES ($1, $2, $3, $4) ON CONFLICT (bot_id, user_id) DO UPDATE SET hash = $3, expires_at = $4", [botId, userId, codeHash(botId, code), expiresAt]);
    return { code, expiresAt };
  });
}

export function listLinks(ctx: Context, workspaceId: string, userId: string): Promise<object> {
  return reading(ctx, async (db) => {
    await memberSight(db, workspaceId, userId);
    const { rows } = await db.query("SELECT l.* FROM bot_links l JOIN bots b ON b.id = l.bot_id WHERE b.workspace_id = $1 AND l.user_id = $2 ORDER BY l.at, l.id", [workspaceId, userId]);
    return { links: rows.map((row) => ({ id: row.id, botId: row.bot_id, accountName: row.account_name, at: Number(row.at) })) };
  });
}

export async function unlink(ctx: Context, workspaceId: string, userId: string, linkId: string): Promise<void> {
  await ctx.feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin", "member");
    const link = (await unit.db.query("SELECT l.user_id, l.bot_id, b.kind, h.owner_id FROM bot_links l JOIN bots b ON b.id = l.bot_id JOIN agents a ON a.id = b.agent_id JOIN machines h ON h.id = a.machine_id WHERE l.id = $1 AND b.workspace_id = $2", [linkId, workspaceId])).rows[0];
    if (link === undefined || (link.user_id !== userId && !connects(sight, ADAPTERS.get(link.kind), link.owner_id))) throw notFound();
    await unit.db.query("INSERT INTO bot_unlinks (bot_id, account, at) SELECT bot_id, account, $2 FROM bot_links WHERE id = $1 ON CONFLICT DO NOTHING", [linkId, unit.now()]);
    await unit.db.query("DELETE FROM bot_links WHERE id = $1", [linkId]);
    await unit.emitTo(workspaceId, "messenger.linked", { botId: link.bot_id }, [link.user_id], {});
  });
}

export function listConversations(ctx: Context, workspaceId: string, userId: string, botId: string): Promise<object> {
  return reading(ctx, async (db) => {
    const sight = await memberSight(db, workspaceId, userId);
    const bot = await heldBot(db, workspaceId, botId);
    if (!connects(sight, ADAPTERS.get(bot.kind), bot.owner_id)) throw new Refusal(403, "forbidden", "you may not see this bot's conversations");
    const { rows } = await db.query("SELECT * FROM bot_talks WHERE bot_id = $1 AND grp AND count > 0 ORDER BY last_at DESC, id", [botId]);
    return { conversations: rows.map((row) => ({ id: row.id, title: row.title, group: true, count: row.count, lastAt: Number(row.last_at) })) };
  });
}

export async function forgetConversation(ctx: Context, workspaceId: string, userId: string, botId: string, talkId: string): Promise<void> {
  await ctx.feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner", "admin");
    await heldBot(unit.db, workspaceId, botId);
    await unit.db.query("DELETE FROM bot_talks WHERE id = $1 AND bot_id = $2", [talkId, botId]);
  });
}

interface Session {
  id: string;
  workspaceId: string;
  userId: string;
  agentId: string;
  adapter: Adapter;
  signin: Signin;
  began: number;
  state: { status: SigninState["status"]; botId?: string; error?: string };
  polling: Promise<void> | null;
  stop: AbortController;
}

/** Sign-ins by a scanned code, kept in memory alone. */
export class Signins {
  private readonly sessions = new Map<string, Session>();
  private readonly began: { userId: string; workspaceId: string; at: number }[] = [];

  async begin(ctx: Context, workspaceId: string, userId: string, agentId: string, kind: string, region: string | null): Promise<object> {
    const adapter = ADAPTERS.get(kind);
    if (adapter?.signin === undefined) throw badRequest("that messenger has no sign-in by code");
    await requireConnect(ctx, workspaceId, userId, adapter, agentId);
    const active = await ctx.pool.query("SELECT 1 FROM bots WHERE agent_id = $1 AND kind = $2 AND status = 'active'", [agentId, kind]);
    if (active.rowCount !== 0) throw new Refusal(409, "other_bot_connected", "disconnect the bot this agent has first");
    const now = ctx.feed.now();
    while (this.began.length > 0 && now - this.began[0]!.at > SIGNIN_WINDOW_MS) this.began.shift();
    if (this.began.filter((one) => one.userId === userId).length >= PERSON_SIGNINS || this.began.filter((one) => one.workspaceId === workspaceId).length >= WORKSPACE_SIGNINS) {
      throw new Refusal(429, "too_many", "too many sign-ins; try again later");
    }
    this.began.push({ userId, workspaceId, at: now });
    const signin = await within(adapter.signin(region, ctx.hooks[kind]?.api ?? null), 25_000).catch(() => {
      throw new Refusal(502, "messenger_unreachable", "the messenger could not be reached");
    });
    for (const [id, one] of this.sessions) {
      if (one.userId !== userId && now - one.began < SIGNIN_MS) continue;
      one.stop.abort();
      this.sessions.delete(id);
    }
    const id = newId("s");
    this.sessions.set(id, { id, workspaceId, userId, agentId, adapter, signin, began: now, state: { status: "waiting" }, polling: null, stop: new AbortController() });
    return { signinId: id, qr: signin.qr, expiresAt: signin.expiresAt };
  }

  private held(ctx: Context, workspaceId: string, userId: string, id: string): Session {
    const session = this.sessions.get(id);
    if (session === undefined || session.workspaceId !== workspaceId || session.userId !== userId || ctx.feed.now() - session.began > SIGNIN_MS) throw notFound();
    return session;
  }

  async read(ctx: Context, workspaceId: string, userId: string, id: string): Promise<object> {
    const session = this.held(ctx, workspaceId, userId, id);
    if (session.state.status !== "done" && session.state.status !== "error") {
      session.polling ??= this.poll(ctx, session).finally(() => (session.polling = null));
      await session.polling;
    }
    return session.state;
  }

  private async poll(ctx: Context, session: Session): Promise<void> {
    let found: SigninState;
    try {
      found = await within(session.signin.poll(AbortSignal.any([session.stop.signal, AbortSignal.timeout(POLL_MS)])), POLL_MS + 1_000);
    } catch {
      // Asked again at the next read.
      return;
    }
    if (found.status !== "done" || found.keys === undefined) {
      session.state = { status: found.status, ...(found.error === undefined ? {} : { error: found.error }) };
      return;
    }
    try {
      // Rights are asked again: the scan may come long after the start.
      const made = await store(ctx, session.workspaceId, session.userId, session.agentId, session.adapter, found.keys, await identified(ctx, session.adapter, found.keys), found.account);
      session.state = { status: "done", botId: (made.bot as { id: string }).id };
    } catch (error) {
      session.state = { status: "error", error: error instanceof Refusal ? error.code : "failed" };
    }
  }

  cancel(ctx: Context, workspaceId: string, userId: string, id: string): void {
    this.held(ctx, workspaceId, userId, id).stop.abort();
    this.sessions.delete(id);
  }
}


