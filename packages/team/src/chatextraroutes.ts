import type { Context, Hono } from "hono";
import type pg from "pg";
import { boundedInt } from "../../../src/http.js";
import type { Actor } from "./actor.js";
import { pinAgent, pinMessage, pinnedAgents, pinnedMessages, searchChats } from "./chatpins.js";
import { clearQueue, raiseWaiting, reorderWaiting, retryAnswer, sayNow } from "./chatqueue.js";
import { cancelChatWakeup, changeChatWakeup, createChatWakeup, fireChatWakeup, listChatWakeups, restoreChatWakeup, retryChatWakeup, silentChatWakeup } from "./chatwakeups.js";
import type { Feed } from "./feed.js";
import { compactLeadChat, openLeadChat, readLeadChat } from "./leadchat.js";
import type { Tell } from "./members.js";
import { badRequest, notFound } from "./refusal.js";
import { changeQuickAction, createQuickAction, listQuickActions, removeQuickAction, runInChat, runOnTask } from "./quickactions.js";
import type { Store } from "./store.js";

export interface ChatExtraRoutes<E extends import("hono").Env> {
  pool: pg.Pool;
  feed: Feed;
  store: Store | null;
  tell: Tell;
  me(c: Context<E>): string;
  actor(c: Context<E>): Actor;
  member(c: Context<E>): Promise<string>;
  body(c: Context<E>): Promise<Record<string, unknown>>;
}

/** Registered before the routes of one chat, so that `search` and `wakeups` are not read as a chat's id. */
export function chatExtraRoutes<E extends import("hono").Env>(app: Hono<E>, { pool, feed, store, tell, me, actor, member, body }: ChatExtraRoutes<E>): void {
  const W = "/team/v1/workspaces/:w";
  const C = `${W}/chats`;
  const id = (c: Context<E>, key: string): string => {
    const value = c.req.param(key) ?? "";
    if (!/^\w{1,100}$/.test(value)) throw notFound();
    return value;
  };

  app.get(`${C}/search`, async (c) =>
    c.json(await searchChats(pool, await member(c), me(c), c.req.query("q") ?? "", boundedInt(c.req.query("limit"), 20, 50) || 20, boundedInt(c.req.query("offset"), 0, 1_000_000))),
  );
  app.get(`${C}/wakeups`, async (c) => c.json(await listChatWakeups(pool, await member(c), actor(c), null, feed.now())));

  app.delete(`${C}/:c/queue`, async (c) => {
    await clearQueue(feed, store, await member(c), me(c), id(c, "c"));
    return c.body(null, 204);
  });
  app.post(`${C}/:c/queue/reorder`, async (c) => {
    const workspaceId = await member(c);
    const ids = (await body(c))["messageIds"];
    if (!Array.isArray(ids) || ids.length > 1_000 || !ids.every((one) => typeof one === "string" && /^\w{1,100}$/.test(one))) throw badRequest("messageIds must be a list of ids");
    await reorderWaiting(feed, workspaceId, me(c), id(c, "c"), ids as string[]);
    return c.body(null, 204);
  });
  app.post(`${C}/:c/queue/:m/front`, async (c) => c.json(await raiseWaiting(feed, await member(c), me(c), id(c, "c"), id(c, "m"))));
  app.post(`${C}/:c/queue/:m/now`, async (c) => c.json(await sayNow(feed, await member(c), me(c), id(c, "c"), id(c, "m"), tell)));
  app.post(`${C}/:c/messages/:m/retry`, async (c) => c.json(await retryAnswer(feed, await member(c), me(c), id(c, "c"), id(c, "m"), tell), 201));

  app.get(`${C}/:c/pins`, async (c) => c.json(await pinnedMessages(pool, await member(c), me(c), id(c, "c"))));
  app.put(`${C}/:c/messages/:m/pin`, async (c) => c.json(await pinMessage(feed, await member(c), me(c), id(c, "c"), id(c, "m"), true)));
  app.delete(`${C}/:c/messages/:m/pin`, async (c) => c.json(await pinMessage(feed, await member(c), me(c), id(c, "c"), id(c, "m"), false)));
  app.get(`${W}/pinned-agents`, async (c) => c.json(await pinnedAgents(pool, await member(c), me(c))));
  app.put(`${W}/pinned-agents/:a`, async (c) => c.json(await pinAgent(feed, await member(c), me(c), id(c, "a"), true)));
  app.delete(`${W}/pinned-agents/:a`, async (c) => c.json(await pinAgent(feed, await member(c), me(c), id(c, "a"), false)));

  const K = `${C}/:c/wakeups`;
  app.get(K, async (c) => c.json(await listChatWakeups(pool, await member(c), actor(c), id(c, "c"), feed.now())));
  app.post(K, async (c) => {
    const workspaceId = await member(c);
    return c.json(await createChatWakeup(feed, workspaceId, actor(c), id(c, "c"), await body(c)), 201);
  });
  app.post(`${K}/silent`, async (c) => {
    const workspaceId = await member(c);
    await silentChatWakeup(feed, workspaceId, actor(c), id(c, "c"), await body(c));
    return c.body(null, 204);
  });
  app.patch(`${K}/:k`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await changeChatWakeup(feed, workspaceId, actor(c), id(c, "c"), id(c, "k"), await body(c)));
  });
  app.post(`${K}/:k/cancel`, async (c) => c.json(await cancelChatWakeup(feed, await member(c), actor(c), id(c, "c"), id(c, "k"))));
  app.post(`${K}/:k/restore`, async (c) => c.json(await restoreChatWakeup(feed, await member(c), actor(c), id(c, "c"), id(c, "k"))));
  app.post(`${K}/:k/fire`, async (c) => c.json(await fireChatWakeup(feed, await member(c), actor(c), id(c, "c"), id(c, "k"), tell)));
  app.post(`${K}/:k/retry`, async (c) => c.json(await retryChatWakeup(feed, await member(c), actor(c), id(c, "c"), id(c, "k"), tell), 201));

  const P = `${W}/projects/:p/chat`;
  app.get(P, async (c) => c.json(await readLeadChat(pool, await member(c), me(c), id(c, "p"))));
  app.post(P, async (c) => c.json(await openLeadChat(feed, await member(c), me(c), id(c, "p")), 201));
  app.post(`${P}/compact`, async (c) => c.json(await compactLeadChat(feed, await member(c), me(c), id(c, "p"))));

  const Q = `${W}/quick-actions`;
  app.get(Q, async (c) => c.json(await listQuickActions(pool, await member(c), me(c))));
  app.post(Q, async (c) => {
    const workspaceId = await member(c);
    return c.json(await createQuickAction(feed, workspaceId, me(c), await body(c)), 201);
  });
  app.patch(`${Q}/:q`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await changeQuickAction(feed, workspaceId, me(c), id(c, "q"), await body(c)));
  });
  app.delete(`${Q}/:q`, async (c) => {
    await removeQuickAction(feed, await member(c), me(c), id(c, "q"));
    return c.body(null, 204);
  });
  app.post(`${C}/:c/quick-actions/:q/run`, async (c) => c.json(await runInChat(feed, await member(c), me(c), id(c, "c"), id(c, "q"), tell), 201));
  app.post(`${W}/tasks/:t/quick-actions/:q/run`, async (c) => c.json(await runOnTask(feed, await member(c), me(c), id(c, "t"), id(c, "q"), tell), 201));
}
