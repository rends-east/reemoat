import type { Context, Hono } from "hono";
import { boundedInt } from "../../../src/http.js";
import type { Apps } from "./accounts.js";
import type { Actor } from "./actor.js";
import { rejectRequest, requestConnection, taskRequests } from "./connects.js";
import type { Feed } from "./feed.js";
import type { Tell } from "./members.js";
import { notFound } from "./refusal.js";

export interface AppRoutes {
  pool: import("pg").Pool;
  apps: Apps;
  feed: Feed;
  tell: Tell;
  actor: (c: Context<any>) => Actor;
  member: (c: Context<any>) => Promise<string>;
  body: (c: Context<any>) => Promise<Record<string, unknown>>;
}

const id = (value: unknown): string => {
  if (typeof value !== "string" || !/^\w{1,100}$/.test(value)) throw notFound();
  return value;
};

/** Above the person middleware: the provider sends a browser here with no sign-in of ours. */
export function oauthCallback(hono: Hono<any>, apps: Apps): void {
  hono.get("/team/v1/oauth/callback", (c) => {
    c.header("cache-control", "no-store");
    c.header("referrer-policy", "no-referrer");
    return c.redirect(apps.callback({ state: c.req.query("state"), code: c.req.query("code"), error: c.req.query("error") }), 302);
  });
}

export function appRoutes(hono: Hono<any>, options: AppRoutes): void {
  const { apps, feed, tell, actor, member, body } = options;
  const W = "/team/v1/workspaces/:w";
  const account = (c: Context): string => id(c.req.param("c"));

  hono.get(`${W}/accounts`, async (c) => c.json({ accounts: await apps.list(await member(c), actor(c)) }));
  hono.post(`${W}/servers/:v/signins`, async (c) => {
    const workspaceId = await member(c);
    const { scope, requestId } = await body(c);
    return c.json(await apps.begin(workspaceId, actor(c), id(c.req.param("v")), scope, requestId));
  });
  hono.post(`${W}/signins/:i/finish`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await apps.finish(workspaceId, actor(c), id(c.req.param("i")), await body(c), tell));
  });
  hono.delete(`${W}/accounts/:c`, async (c) => {
    await apps.disconnect(await member(c), actor(c), account(c));
    return c.body(null, 204);
  });
  hono.patch(`${W}/accounts/:c`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await apps.change(workspaceId, actor(c), account(c), (await body(c))["rules"]));
  });
  hono.on(["PUT", "DELETE"], `${W}/accounts/:c/agents/:a`, async (c) => {
    await apps.allow(await member(c), actor(c), account(c), id(c.req.param("a")), c.req.method === "PUT", tell);
    return c.body(null, 204);
  });
  hono.get(`${W}/accounts/:c/calls`, async (c) => {
    const limit = boundedInt(c.req.query("limit"), 0, 200);
    return c.json({ calls: await apps.calls(await member(c), actor(c), account(c), limit, boundedInt(c.req.query("offset"), 0, 1_000_000)) });
  });
  hono.get(`${W}/tasks/:t/app-calls`, async (c) => c.json({ calls: await apps.taskCalls(await member(c), actor(c), id(c.req.param("t"))) }));

  hono.get(`${W}/tasks/:t/app-requests`, async (c) => c.json(await taskRequests(options.pool, await member(c), actor(c).userId, id(c.req.param("t")))));

  hono.post(`${W}/connect-requests`, async (c) => {
    const workspaceId = await member(c);
    apps.requireKey();
    return c.json(await requestConnection(feed, workspaceId, actor(c), await body(c)), 201);
  });
  hono.post(`${W}/connect-requests/:q/reject`, async (c) => {
    const workspaceId = await member(c);
    apps.requireKey();
    return c.json(await rejectRequest(feed, workspaceId, actor(c).userId, id(c.req.param("q")), (await body(c))["reason"], tell));
  });
}
