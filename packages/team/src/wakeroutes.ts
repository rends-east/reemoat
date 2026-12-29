import type { Context, Hono } from "hono";
import type pg from "pg";
import { boundedInt } from "../../../src/http.js";
import type { Actor } from "./actor.js";
import type { Feed } from "./feed.js";
import type { Tell } from "./members.js";
import { notFound } from "./refusal.js";
import {
  changeInstruction,
  checkIn,
  deleteWakeup,
  disableWakeup,
  enableWakeup,
  listWakeups,
  pressWakeup,
  restoreWakeup,
  saveWakeup,
  setChildDone,
  taskWakeups,
  wakeupRuns,
} from "./wakeups.js";

export interface WakeRoutes<E extends import("hono").Env> {
  pool: pg.Pool;
  feed: Feed;
  tell: Tell;
  actor(c: Context<E>): Actor;
  member(c: Context<E>): Promise<string>;
  body(c: Context<E>): Promise<Record<string, unknown>>;
}

export function wakeupRoutes<E extends import("hono").Env>(app: Hono<E>, { pool, feed, tell, actor, member, body }: WakeRoutes<E>): void {
  const W = "/team/v1/workspaces/:w";
  const id = (value: unknown): string => {
    if (typeof value !== "string" || !/^\w{1,100}$/.test(value)) throw notFound();
    return value;
  };
  const k = (c: Context<E>): string => id(c.req.param("k"));
  const asked = (value: string | undefined): string | null => (value === undefined || value === "" ? null : value);

  app.get(`${W}/tasks/:t/wakeups`, async (c) => c.json(await taskWakeups(pool, await member(c), actor(c), id(c.req.param("t")))));
  app.post(`${W}/tasks/:t/wakeups`, async (c) => c.json(await saveWakeup(feed, await member(c), actor(c), { taskId: id(c.req.param("t")) }, await body(c), tell), 201));
  app.put(`${W}/tasks/:t/child-done`, async (c) => c.json(await setChildDone(feed, await member(c), actor(c), id(c.req.param("t")), await body(c))));
  app.get(`${W}/wakeups`, async (c) => {
    const workspaceId = await member(c);
    const agentId = asked(c.req.query("agentId"));
    return c.json(
      await listWakeups(pool, workspaceId, actor(c), {
        state: asked(c.req.query("state")) ?? "all",
        kind: asked(c.req.query("kind")),
        source: asked(c.req.query("source")),
        agentId: agentId === null ? null : id(agentId),
        q: c.req.query("q") ?? "",
        limit: boundedInt(c.req.query("limit"), 50, 100) || 50,
        offset: boundedInt(c.req.query("offset"), 0, 1_000_000),
      }, feed.now()),
    );
  });
  app.put(`${W}/wakeups/:k`, async (c) => c.json(await saveWakeup(feed, await member(c), actor(c), { replace: k(c) }, await body(c), tell)));
  app.patch(`${W}/wakeups/:k/instruction`, async (c) => {
    await changeInstruction(feed, await member(c), actor(c), k(c), await body(c), tell);
    return c.body(null, 204);
  });
  app.post(`${W}/wakeups/:k/disable`, async (c) => c.json(await disableWakeup(feed, await member(c), actor(c), k(c), tell)));
  app.post(`${W}/wakeups/:k/restore`, async (c) => c.json(await restoreWakeup(feed, await member(c), actor(c), k(c))));
  app.post(`${W}/wakeups/:k/enable`, async (c) => c.json(await enableWakeup(feed, await member(c), actor(c), k(c), await body(c))));
  app.post(`${W}/wakeups/:k/trigger`, async (c) => {
    await pressWakeup(feed, await member(c), actor(c), k(c), tell);
    return c.body(null, 204);
  });
  app.post(`${W}/wakeups/:k/checkin`, async (c) => {
    await checkIn(feed, await member(c), actor(c), k(c), await body(c));
    return c.body(null, 204);
  });
  app.delete(`${W}/wakeups/:k`, async (c) => {
    await deleteWakeup(feed, await member(c), actor(c), k(c), tell);
    return c.body(null, 204);
  });
  app.get(`${W}/wakeups/:k/runs`, async (c) => c.json(await wakeupRuns(pool, await member(c), actor(c), k(c))));
}
