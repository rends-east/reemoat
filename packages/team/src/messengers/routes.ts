import type { Context as Hono_, Env, Hono } from "hono";
import { actorSight, type Actor } from "../actor.js";
import { transaction } from "../db.js";
import { badRequest, clean, notFound, Refusal } from "../refusal.js";
import { connectBot, forgetConversation, listBots, listConversations, listLinks, revokeBot, setGroups, Signins, takeCode, unlink } from "./bots.js";
import { botOf, redact, within, type Context } from "./context.js";
import type { Past } from "./types.js";

export interface MessengerRoutes<E extends Env> {
  ctx: Context;
  me(c: Hono_<E>): string;
  actor(c: Hono_<E>): Actor;
  member(c: Hono_<E>): Promise<string>;
  body(c: Hono_<E>): Promise<Record<string, unknown>>;
}

const HISTORY = 20;
const HISTORY_MAX = 50;

function text(value: unknown, what: string): string {
  if (typeof value !== "string") throw badRequest(`${what} must be a string`);
  return clean(value);
}

/** The talk's past as the messenger keeps it: the run's own chat, linked members and the bot, since it last started afresh. */
async function channelHistory(ctx: Context, workspaceId: string, actor: Actor, chatId: string, limit: number): Promise<{ messages: object[]; note?: string }> {
  if (actor.run?.chatId !== chatId) throw new Refusal(403, "run_forbidden", "only a chat's own agent reads this");
  const { chat, talk, bot, linked } = await transaction(ctx.pool, async (db) => {
    await actorSight(db, workspaceId, actor);
    const chat = (await db.query("SELECT * FROM chats WHERE id = $1 AND workspace_id = $2", [chatId, workspaceId])).rows[0];
    if (chat === undefined) throw notFound();
    const talk = (await db.query("SELECT * FROM bot_talks WHERE chat_id = $1", [chatId])).rows[0];
    const bot = talk === undefined ? undefined : (await db.query("SELECT * FROM bots WHERE id = $1 AND status = 'active'", [talk.bot_id])).rows[0];
    const linked = new Set((await db.query("SELECT account FROM bot_links WHERE bot_id = $1", [bot?.id ?? ""])).rows.map((row) => row.account as string));
    return { chat, talk, bot, linked };
  });
  const opened = bot === undefined ? null : botOf(ctx, bot);
  if (opened?.adapter.history === undefined) return { messages: [], note: "there is no history here that the bot can read" };
  let past: Past[];
  try {
    past = await within(opened.adapter.history(opened.bot, { conversation: talk.conversation, thread: talk.thread || null }, limit), 10_000);
  } catch {
    // The adapter's error is a code alone.
    return { messages: [], note: "the messenger did not give its history" };
  }
  const since = Math.max(Number(chat.created_at), Number(chat.context_at ?? 0));
  const shown = past.filter((one) => one.at >= since && (one.own || linked.has(one.account))).slice(-limit);
  return { messages: shown.map((one) => ({ name: one.name, text: redact(one.text, opened.adapter, opened.bot.keys), own: one.own, at: one.at })) };
}

export function messengerRoutes<E extends Env>(app: Hono<E>, asked: MessengerRoutes<E>): void {
  const { ctx, me, actor, member, body } = asked;
  const W = "/team/v1/workspaces/:w";
  const M = `${W}/messengers`;
  const signins = new Signins();
  const part = (c: Hono_<E>, key: string): string => {
    const value = c.req.param(key) ?? "";
    if (!/^\w{1,100}$/.test(value)) throw notFound();
    return value;
  };

  app.get(M, async (c) => c.json(await listBots(ctx, await member(c), me(c))));
  app.post(M, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const { bot, made } = await connectBot(ctx, workspaceId, me(c), text(wanted["agentId"], "agentId"), text(wanted["kind"], "kind"), wanted["keys"]);
    return c.json(bot, made ? 201 : 200);
  });
  app.post(`${M}/signins`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const region = wanted["region"] === undefined ? null : text(wanted["region"], "region").slice(0, 20);
    return c.json(await signins.begin(ctx, workspaceId, me(c), text(wanted["agentId"], "agentId"), text(wanted["kind"], "kind"), region), 201);
  });
  app.get(`${M}/signins/:s`, async (c) => c.json(await signins.read(ctx, await member(c), me(c), part(c, "s"))));
  app.post(`${M}/signins/:s/verify`, async (c) => {
    const workspaceId = await member(c);
    const code = text((await body(c))["code"], "code");
    if (!/^\d{1,12}$/.test(code)) throw badRequest("code is up to 12 digits");
    await signins.verify(ctx, workspaceId, me(c), part(c, "s"), code);
    return c.body(null, 204);
  });
  app.delete(`${M}/signins/:s`, async (c) => {
    signins.cancel(ctx, await member(c), me(c), part(c, "s"));
    return c.body(null, 204);
  });
  app.get(`${M}/links`, async (c) => c.json(await listLinks(ctx, await member(c), me(c))));
  app.delete(`${M}/links/:l`, async (c) => {
    await unlink(ctx, await member(c), me(c), part(c, "l"));
    return c.body(null, 204);
  });
  app.patch(`${M}/:b`, async (c) => {
    const workspaceId = await member(c);
    const groups = (await body(c))["groups"];
    if (typeof groups !== "boolean") throw badRequest("groups must be true or false");
    return c.json(await setGroups(ctx, workspaceId, me(c), part(c, "b"), groups));
  });
  app.delete(`${M}/:b`, async (c) => {
    await revokeBot(ctx, await member(c), me(c), part(c, "b"));
    return c.body(null, 204);
  });
  app.post(`${M}/:b/code`, async (c) => c.json(await takeCode(ctx, await member(c), me(c), part(c, "b"))));
  app.get(`${M}/:b/conversations`, async (c) => c.json(await listConversations(ctx, await member(c), me(c), part(c, "b"))));
  app.delete(`${M}/:b/conversations/:t`, async (c) => {
    await forgetConversation(ctx, await member(c), me(c), part(c, "b"), part(c, "t"));
    return c.body(null, 204);
  });
  app.get(`${W}/chats/:c/channel-history`, async (c) => {
    const limit = Math.min(HISTORY_MAX, Math.max(1, Number(c.req.query("limit")) || HISTORY));
    return c.json(await channelHistory(ctx, await member(c), actor(c), part(c, "c"), limit));
  });
}
