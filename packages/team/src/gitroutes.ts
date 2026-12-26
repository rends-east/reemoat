import type { Context, Hono } from "hono";
import type { Actor } from "./actor.js";
import { connect, disconnect, listConnections, rotateHook, Tries, type Git } from "./gitconnections.js";
import { allPulls, linkPull, setAutoComplete, taskPulls, unlinkPull } from "./gitpulls.js";
import { addResource, changeResource, deleteResource, listResources } from "./gitrepos.js";
import { notFound } from "./refusal.js";

export interface GitRoutes<E extends import("hono").Env> {
  git: Git;
  me(c: Context<E>): string;
  actor(c: Context<E>): Actor;
  member(c: Context<E>): Promise<string>;
  body(c: Context<E>): Promise<Record<string, unknown>>;
}

export function gitRoutes<E extends import("hono").Env>(app: Hono<E>, { git, me, actor, member, body }: GitRoutes<E>): void {
  const W = "/team/v1/workspaces/:w";
  const tries = Tries.create(() => git.feed.now());
  const param = (c: Context<E>, key: string): string => {
    const value = c.req.param(key);
    if (value === undefined || !/^\w{1,100}$/.test(value)) throw notFound();
    return value;
  };

  app.get(`${W}/git/connections`, async (c) => c.json(await listConnections(git, await member(c), actor(c))));
  app.post(`${W}/git/connections`, async (c) => c.json(await connect(git, tries, await member(c), me(c), await body(c)), 201));
  app.post(`${W}/git/connections/:c/rotate-webhook`, async (c) => c.json(await rotateHook(git, await member(c), me(c), param(c, "c"))));
  app.delete(`${W}/git/connections/:c`, async (c) => {
    await disconnect(git, await member(c), me(c), param(c, "c"));
    return c.body(null, 204);
  });

  app.get(`${W}/tasks/:t/pull-requests`, async (c) => c.json(await taskPulls(git, await member(c), actor(c), param(c, "t"))));
  app.post(`${W}/tasks/:t/pull-requests`, async (c) => c.json(await linkPull(git, await member(c), actor(c), param(c, "t"), await body(c))));
  app.delete(`${W}/tasks/:t/pull-requests/:pr`, async (c) => c.json(await unlinkPull(git, await member(c), actor(c), param(c, "t"), param(c, "pr"))));
  app.put(`${W}/tasks/:t/pr-auto-complete`, async (c) => c.json(await setAutoComplete(git, await member(c), actor(c), param(c, "t"), (await body(c))["disabled"])));
  app.get(`${W}/pull-requests`, async (c) => c.json(await allPulls(git, await member(c), actor(c))));

  app.get(`${W}/projects/:p/resources`, async (c) => c.json(await listResources(git.pool, await member(c), actor(c), param(c, "p"))));
  app.post(`${W}/projects/:p/resources`, async (c) => c.json(await addResource(git.feed, await member(c), me(c), param(c, "p"), await body(c)), 201));
  app.put(`${W}/projects/:p/resources/:r`, async (c) => c.json(await changeResource(git.feed, await member(c), me(c), param(c, "p"), param(c, "r"), await body(c))));
  app.delete(`${W}/projects/:p/resources/:r`, async (c) => {
    await deleteResource(git.feed, await member(c), me(c), param(c, "p"), param(c, "r"));
    return c.body(null, 204);
  });
}
