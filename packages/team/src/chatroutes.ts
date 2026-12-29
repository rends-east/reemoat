import { boundedInt } from "../../../src/http.js";
import type { Context, Hono } from "hono";
import type pg from "pg";
import type { Actor } from "./actor.js";
import {
  changeChat,
  createChat,
  deleteChat,
  editWaiting,
  listChats,
  listDrafts,
  listMessages,
  markRead,
  queueOf,
  readChat,
  removeDraft,
  removeWaiting,
  sendMessage,
  stopChat,
  type ChatChange,
  type Sent,
} from "./chats.js";
import { sayNow } from "./chatqueue.js";
import type { Feed } from "./feed.js";
import type { Tell } from "./members.js";
import { badRequest, clean, Refusal } from "./refusal.js";
import type { Store } from "./store.js";

export interface ChatRoutes<E extends import("hono").Env> {
  pool: pg.Pool;
  feed: Feed;
  store: Store | null;
  tell: Tell;
  me(c: Context<E>): string;
  actor(c: Context<E>): Actor;
  member(c: Context<E>): Promise<string>;
  body(c: Context<E>): Promise<Record<string, unknown>>;
}

const TITLE_MAX = 200;

function text(value: unknown, what: string): string {
  if (typeof value !== "string") throw badRequest(`${what} must be a string`);
  return value;
}

function title(value: unknown): string {
  const read = clean(text(value, "title")).trim();
  if (read.length > TITLE_MAX) throw badRequest(`title is at most ${TITLE_MAX} characters`);
  return read;
}

function sentOf(wanted: Record<string, unknown>): Sent {
  const files = wanted["fileIds"] ?? [];
  if (!Array.isArray(files) || !files.every((one) => typeof one === "string" && /^\w{1,100}$/.test(one))) throw badRequest("fileIds must be a list of ids");
  const key = wanted["key"] === undefined || wanted["key"] === null ? null : clean(text(wanted["key"], "key"));
  if (key !== null && (key.length === 0 || key.length > 255)) throw badRequest("key is 1 to 255 characters");
  const quoteId = wanted["quoteId"] === undefined || wanted["quoteId"] === null ? null : text(wanted["quoteId"], "quoteId");
  return { text: text(wanted["text"] ?? "", "text"), fileIds: files as string[], key, quoteId };
}

export function chatRoutes<E extends import("hono").Env>(app: Hono<E>, asked: ChatRoutes<E>): void {
  const { pool, feed, store, tell, me, actor, member, body } = asked;
  const C = "/team/v1/workspaces/:w/chats";
  const part = (c: Context<E>, key: string): string => {
    const value = c.req.param(key) ?? "";
    if (!/^\w{1,100}$/.test(value)) throw badRequest("that is not an id");
    return value;
  };

  app.get(`${C}/drafts`, async (c) => c.json(await listDrafts(pool, await member(c), me(c))));
  app.delete(`${C}/drafts/:d`, async (c) => {
    await removeDraft(feed, store, await member(c), me(c), part(c, "d"));
    return c.body(null, 204);
  });
  app.get(C, async (c) => c.json(await listChats(pool, await member(c), me(c), c.req.query("status") === "all")));
  app.post(C, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const projectId = wanted["projectId"] === undefined || wanted["projectId"] === null ? null : text(wanted["projectId"], "projectId");
    const sent = sentOf(wanted);
    // Without words or files it is the empty chat.
    const first = sent.text === "" && sent.fileIds.length === 0 ? null : { sent, tell };
    return c.json(await createChat(feed, workspaceId, me(c), text(wanted["agentId"], "agentId"), title(wanted["title"] ?? ""), projectId, first), 201);
  });
  app.get(`${C}/:c`, async (c) => c.json(await readChat(pool, await member(c), me(c), part(c, "c"))));
  app.patch(`${C}/:c`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const change: ChatChange = {};
    if (wanted["pinned"] !== undefined) {
      if (typeof wanted["pinned"] !== "boolean") throw badRequest("pinned must be true or false");
      change.pinned = wanted["pinned"];
    }
    if (wanted["projectId"] !== undefined) change.projectId = wanted["projectId"] === null ? null : text(wanted["projectId"], "projectId");
    if (wanted["title"] !== undefined) change.title = title(wanted["title"]);
    if (wanted["status"] !== undefined) {
      if (wanted["status"] !== "active" && wanted["status"] !== "archived") throw badRequest("status is active or archived");
      change.status = wanted["status"];
    }
    return c.json(await changeChat(feed, workspaceId, me(c), part(c, "c"), change));
  });
  app.delete(`${C}/:c`, async (c) => {
    await deleteChat(feed, store, await member(c), me(c), part(c, "c"), tell);
    return c.body(null, 204);
  });
  app.get(`${C}/:c/messages`, async (c) => {
    const before = boundedInt(c.req.query("before"), 0, Number.MAX_SAFE_INTEGER) || null;
    const limit = boundedInt(c.req.query("limit"), 50, 100) || 50;
    return c.json(await listMessages(pool, await member(c), actor(c), part(c, "c"), before, limit));
  });
  app.post(`${C}/:c/messages`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    if (wanted["now"] !== undefined && typeof wanted["now"] !== "boolean") throw badRequest("now must be true or false");
    const sent = sentOf(wanted);
    const made = await sendMessage(feed, workspaceId, me(c), part(c, "c"), sent, tell);
    if (wanted["now"] !== true || !made.waiting) return c.json(made, 201);
    const chatId = part(c, "c");
    // Taken before it could be passed on, it is simply the turn under way.
    const passed = await sayNow(feed, workspaceId, me(c), chatId, made.message.id, tell).then((done) => done.passed, (error: unknown) => {
      if (error instanceof Refusal && error.code === "not_waiting") return false;
      throw error;
    });
    return c.json({ ...made, passed }, 201);
  });
  app.get(`${C}/:c/queue`, async (c) => c.json(await queueOf(pool, await member(c), me(c), part(c, "c"))));
  app.patch(`${C}/:c/queue/:m`, async (c) => {
    const workspaceId = await member(c);
    const wanted = text((await body(c))["text"], "text");
    return c.json(await editWaiting(feed, workspaceId, me(c), part(c, "c"), part(c, "m"), wanted));
  });
  app.delete(`${C}/:c/queue/:m`, async (c) => {
    await removeWaiting(feed, store, await member(c), me(c), part(c, "c"), part(c, "m"), c.req.query("keep") === "1");
    return c.body(null, 204);
  });
  app.post(`${C}/:c/stop`, async (c) => c.json(await stopChat(feed, await member(c), me(c), part(c, "c"), tell)));
  app.post(`${C}/:c/read`, async (c) => {
    await markRead(feed, await member(c), me(c), part(c, "c"));
    return c.body(null, 204);
  });
}
