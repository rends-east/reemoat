import type { Context, Hono } from "hono";
import type pg from "pg";
import type { Actor } from "./actor.js";
import type { Feed } from "./feed.js";
import { commandLaunch, listLaunches, readLaunchCommand, startLaunch, type LaunchLinks } from "./launches.js";
import { badRequest, notFound } from "./refusal.js";

export interface LaunchRoutes<E extends import("hono").Env> {
  pool: pg.Pool;
  feed: Feed;
  links: LaunchLinks;
  actor(c: Context<E>): Actor;
  member(c: Context<E>): Promise<string>;
  body(c: Context<E>): Promise<Record<string, unknown>>;
}

export function launchRoutes<E extends import("hono").Env>(app: Hono<E>, { pool, feed, links, actor, member, body }: LaunchRoutes<E>): void {
  const W = "/team/v1/workspaces/:w";
  const id = (value: unknown): string => {
    if (typeof value !== "string" || !/^\w{1,100}$/.test(value)) throw notFound();
    return value;
  };
  const task = (c: Context<E>): string => id(c.req.param("t"));
  const said = (value: unknown, what: string, max: number): string => {
    if (typeof value !== "string" || value.length > max) throw badRequest(`${what} must be a string of at most ${max} characters`);
    return value;
  };

  app.get(`${W}/tasks/:t/launches`, async (c) => c.json(await listLaunches(pool, await member(c), actor(c), task(c), links, feed.now())));
  app.post(`${W}/tasks/:t/launches/start`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const which = { runId: id(wanted["runId"]), repo: said(wanted["repo"], "repo", 200), name: said(wanted["name"], "name", 64) };
    return c.json(await startLaunch(feed, workspaceId, actor(c), task(c), which, links), 202);
  });
  for (const action of ["stop", "restart", "logs"] as const) {
    app.post(`${W}/tasks/:t/launches/:l/${action}`, async (c) => c.json(await commandLaunch(feed, await member(c), actor(c), task(c), id(c.req.param("l")), action, links), 202));
  }
  app.get(`${W}/launch-commands/:c`, async (c) => c.json(await readLaunchCommand(pool, await member(c), actor(c), id(c.req.param("c")), feed.now())));
}
