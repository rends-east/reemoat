import { FILTER_DUES, INBOX_KINDS, isDay, VIEW_PRIORITIES } from "@reemoat/protocol";
import { boundedInt } from "../../../src/http.js";
import type { Context, Hono } from "hono";
import type pg from "pg";
import type { Feed } from "./feed.js";
import type { Person } from "./identity.js";
import { within } from "./keyscope.js";
import {
  actOnAll,
  actOnRow,
  activeRows,
  archivedRows,
  changePreferences,
  changeSubscription,
  count,
  listSubscribers,
  markTask,
  readPreferences,
  removeRow,
  snooze,
  snoozedRows,
  summary,
  unreadTasks,
  unsnooze,
  type BulkAction,
  type Filters,
  type RowAction,
} from "./inbox.js";
import { badRequest } from "./refusal.js";

export interface InboxRoutes<E extends import("hono").Env> {
  pool: pg.Pool;
  feed: Feed;
  me(c: Context<E>): string;
  member(c: Context<E>): Promise<string>;
  body(c: Context<E>): Promise<Record<string, unknown>>;
}

const FILTER_MAX = 100;

export function inboxRoutes<E extends import("hono").Env>(app: Hono<E>, { pool, feed, me, member, body: sent }: InboxRoutes<E>): void {
  const W = "/team/v1/workspaces/:w";
  const I = `${W}/inbox`;
  const T = `${W}/tasks/:t`;
  const task = (c: Context<E>): string => {
    const value = c.req.param("t") ?? "";
    if (!/^\w{1,100}$/.test(value)) throw badRequest("that is not a task");
    return value;
  };

  app.get("/team/v1/inbox/summary", async (c) => {
    const person = (c as unknown as Context<{ Variables: { person: Person } }>).get("person");
    return c.json({ workspaces: within(person.key, (await summary(pool, me(c))).workspaces) });
  });
  app.get(I, async (c) => c.json(await activeRows(pool, await member(c), me(c))));
  app.get(`${I}/snoozed`, async (c) => c.json(await snoozedRows(pool, await member(c), me(c))));
  app.get(`${I}/count`, async (c) => c.json(await count(pool, await member(c), me(c))));
  app.get(`${I}/archived`, async (c) => {
    const many = (key: string, known?: readonly string[]): string[] => {
      const values = [...new Set((c.req.queries(key) ?? []).flatMap((value) => value.split(",")).filter((value) => value !== ""))];
      if (values.length > FILTER_MAX) throw badRequest(`at most ${FILTER_MAX} values of ${key}`);
      if (values.some((value) => (known === undefined ? !/^[\w-]{1,100}$/.test(value) : !known.includes(value)))) throw badRequest(`there is no such ${key}`);
      return values;
    };
    const today = c.req.query("today") ?? new Date().toISOString().slice(0, 10);
    if (!isDay(today)) throw badRequest("today is a day, YYYY-MM-DD");
    const filters: Filters = {
      kind: many("kind", INBOX_KINDS),
      actor: many("actor"),
      since: boundedInt(c.req.query("since"), 0, Number.MAX_SAFE_INTEGER),
      unread: many("unread", ["1", "0"]),
      status: many("status"),
      priority: many("priority", VIEW_PRIORITIES),
      working: many("working", ["1", "0"]),
      projectId: many("projectId"),
      assignee: many("assignee"),
      labelId: many("labelId"),
      due: many("due", FILTER_DUES),
      today,
      not: many("not", ["kind", "actor", "since", "unread", "status", "priority", "working", "projectId", "assignee", "labelId", "due"]),
    };
    const limit = boundedInt(c.req.query("limit"), 50, 100) || 50;
    return c.json(await archivedRows(pool, await member(c), me(c), filters, limit, c.req.query("cursor") ?? null));
  });
  for (const action of ["read", "unread", "archive", "unarchive"] as RowAction[]) {
    app.post(`${I}/:t/${action}`, async (c) => c.json(await actOnRow(feed, await member(c), me(c), task(c), action)));
  }
  for (const action of ["read-all", "archive-all", "archive-read", "archive-completed"] as BulkAction[]) {
    app.post(`${I}/${action}`, async (c) => c.json(await actOnAll(feed, await member(c), me(c), action)));
  }
  app.post(`${I}/:t/snooze`, async (c) => c.json(await snooze(feed, await member(c), me(c), task(c), (await sent(c))["until"])));
  app.post(`${I}/:t/unsnooze`, async (c) => {
    const wanted = { read: c.req.query("read") === "1", discard: c.req.query("discard") === "1" };
    return c.json(await unsnooze(feed, await member(c), me(c), task(c), wanted));
  });
  app.delete(`${I}/:t`, async (c) => {
    await removeRow(feed, await member(c), me(c), task(c), c.req.query("archived") === "1");
    return c.body(null, 204);
  });

  for (const unread of [false, true]) {
    app.post(`${T}/${unread ? "unread" : "read"}`, async (c) => {
      await markTask(feed, await member(c), me(c), task(c), unread);
      return c.body(null, 204);
    });
  }
  app.get(`${W}/unread`, async (c) => c.json(await unreadTasks(pool, await member(c), me(c))));

  app.get(`${W}/preferences`, async (c) => c.json(await readPreferences(pool, await member(c), me(c))));
  app.patch(`${W}/preferences`, async (c) => c.json(await changePreferences(feed, await member(c), me(c), await sent(c))));

  app.get(`${T}/subscribers`, async (c) => c.json(await listSubscribers(pool, await member(c), me(c), task(c))));
  for (const [path, what] of [["subscribe", "subscribe"], ["unsubscribe", "unsubscribe"], ["unsubscribe/subtree", "subtree"], ["unsubscribe/undo", "undo"]] as const) {
    app.post(`${T}/${path}`, async (c) => {
      const whom = (await sent(c))["userId"];
      if (whom !== undefined && (typeof whom !== "string" || !/^[\w-]{1,100}$/.test(whom))) throw badRequest("userId must be a person");
      await changeSubscription(feed, await member(c), me(c), task(c), whom ?? null, what);
      return c.body(null, 204);
    });
  }
}
