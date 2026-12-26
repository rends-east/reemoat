import type { Context, Hono } from "hono";
import type pg from "pg";
import type { Feed } from "./feed.js";
import { limitsOf, readLimits, setLimits } from "./limits.js";
import { listPlans } from "./plans.js";
import { notFound, Refusal } from "./refusal.js";
import { analytics, taskUsage } from "./usage.js";
import type { Actor } from "./actor.js";

export interface UsageRoutes {
  pool: pg.Pool;
  feed: Feed;
  actor(c: Context): Actor;
  member(c: Context): Promise<string>;
  body(c: Context): Promise<Record<string, unknown>>;
}

export function usageRoutes(app: Hono<any>, { pool, feed, actor, member, body }: UsageRoutes): void {
  const W = "/team/v1/workspaces/:w";
  // No agent's token opens these: none is in what an agent may call.
  const me = (c: Context): string => actor(c).userId;
  app.get(`${W}/tasks/:t/usage`, async (c) => {
    const taskId = c.req.param("t");
    if (!/^\w{1,100}$/.test(taskId)) throw notFound();
    return c.json(await taskUsage(pool, await member(c), me(c), taskId));
  });
  app.get(`${W}/analytics`, async (c) => {
    const [projectId, machineId] = [c.req.query("projectId"), c.req.query("machineId")];
    for (const id of [projectId, machineId]) if (id !== undefined && !/^\w{1,100}$/.test(id)) throw new Refusal(400, "bad_request", "that is not an id");
    return c.json(await analytics(pool, await member(c), me(c), { days: c.req.query("days"), tz: c.req.query("tz"), projectId, machineId }, feed.now()));
  });
  app.get(`${W}/plans`, async (c) => c.json({ plans: await listPlans(pool, await member(c), me(c)) }));
  app.get(`${W}/limits`, async (c) => c.json(await readLimits(pool, await member(c), me(c), feed.now())));
  app.put(`${W}/limits`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    return c.json(await setLimits(feed, workspaceId, me(c), () => limitsOf(wanted)));
  });
}
