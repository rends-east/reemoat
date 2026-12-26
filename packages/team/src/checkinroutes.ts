import type { Context, Hono } from "hono";
import type { Actor } from "./actor.js";
import { changeCheckin, readCheckin, runCheckinNow, silentCheckin } from "./checkins.js";
import type { Feed } from "./feed.js";
import type { Env } from "./firings.js";
import { notFound } from "./refusal.js";

export interface CheckinRoutes<E extends import("hono").Env> {
  feed: Feed;
  env: Env;
  me(c: Context<E>): string;
  actor(c: Context<E>): Actor;
  member(c: Context<E>): Promise<string>;
  body(c: Context<E>): Promise<Record<string, unknown>>;
}

export function checkinRoutes<E extends import("hono").Env>(app: Hono<E>, { feed, env, me, actor, member, body }: CheckinRoutes<E>): void {
  const at = "/team/v1/workspaces/:w/projects/:p/checkin";
  const p = (c: Context<E>): string => {
    const value = c.req.param("p") ?? "";
    if (!/^\w{1,100}$/.test(value)) throw notFound();
    return value;
  };
  app.get(at, async (c) => c.json(await readCheckin(feed, await member(c), me(c), p(c))));
  app.put(at, async (c) => {
    const workspaceId = await member(c);
    return c.json(await changeCheckin(feed, workspaceId, me(c), p(c), await body(c)));
  });
  app.post(`${at}/run`, async (c) => c.json(await runCheckinNow(feed, await member(c), me(c), p(c), env)));
  app.post(`${at}/silent`, async (c) => {
    const workspaceId = await member(c);
    await silentCheckin(feed, workspaceId, actor(c), p(c), await body(c));
    return c.body(null, 204);
  });
}
