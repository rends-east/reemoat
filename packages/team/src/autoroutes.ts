import type { Context, Hono } from "hono";
import type pg from "pg";
import { boundedInt } from "../../../src/http.js";
import type { Actor } from "./actor.js";
import { transaction } from "./db.js";
import {
  archiveAutopilot,
  batchAutopilots,
  changeAutopilot,
  changeTrigger,
  createAutopilot,
  createTrigger,
  cronPreview,
  deleteTrigger,
  listAutopilots,
  listDeliveries,
  listFirings,
  needMember,
  readAutopilot,
  readDelivery,
  readFiring,
  rotateKey,
  runByHand,
  setCollaborator,
  setSecret,
  type Page,
} from "./autopilots.js";
import type { Feed } from "./feed.js";
import type { Env as FireEnv } from "./firings.js";
import { replay } from "./hooks.js";
import { notFound } from "./refusal.js";
import { requireSight } from "./sight.js";
import type { Vault } from "./secrets.js";

export interface AutoRoutes<E extends import("hono").Env> {
  pool: pg.Pool;
  vault: Vault;
  feed: Feed;
  env: FireEnv;
  actor(c: Context<E>): Actor;
  member(c: Context<E>): Promise<string>;
  body(c: Context<E>): Promise<Record<string, unknown>>;
}

export function autopilotRoutes<E extends import("hono").Env>(app: Hono<E>, { pool, feed, vault, env, actor, member, body }: AutoRoutes<E>): void {
  const W = "/team/v1/workspaces/:w/autopilots";
  const id = (value: unknown): string => {
    if (typeof value !== "string" || !/^\w{1,100}$/.test(value)) throw notFound();
    return value;
  };
  const a = (c: Context<E>): string => id(c.req.param("a"));
  const page = (c: Context<E>): Page => ({ limit: boundedInt(c.req.query("limit"), 20, 100) || 20, offset: boundedInt(c.req.query("offset"), 0, 1_000_000) });
  const key = (c: Context<E>): string | null => c.req.header("idempotency-key") ?? null;

  app.get(W, async (c) => c.json(await listAutopilots(pool, await member(c), actor(c), feed.now())));
  app.post(W, async (c) => c.json(await createAutopilot(feed, await member(c), actor(c), await body(c)), 201));
  app.post(`${W}/batch`, async (c) => c.json(await batchAutopilots(feed, pool, await member(c), actor(c), await body(c))));
  app.get(`${W}/cron-preview`, async (c) => {
    const workspaceId = await member(c);
    await transaction(pool, async (db) => needMember(await requireSight(db, workspaceId, actor(c).userId)));
    return c.json(cronPreview(c.req.query("cron"), c.req.query("timezone"), feed.now()));
  });
  app.get(`${W}/:a`, async (c) => c.json(await readAutopilot(pool, await member(c), actor(c), a(c), feed.now())));
  app.patch(`${W}/:a`, async (c) => c.json(await changeAutopilot(feed, await member(c), actor(c), a(c), await body(c))));
  app.delete(`${W}/:a`, async (c) => {
    await archiveAutopilot(feed, await member(c), actor(c), a(c));
    return c.body(null, 204);
  });
  app.post(`${W}/:a/collaborators`, async (c) => {
    const workspaceId = await member(c);
    await setCollaborator(feed, workspaceId, actor(c), a(c), id((await body(c))["userId"]), true);
    return c.body(null, 204);
  });
  app.delete(`${W}/:a/collaborators/:u`, async (c) => {
    await setCollaborator(feed, await member(c), actor(c), a(c), id(c.req.param("u")), false);
    return c.body(null, 204);
  });

  const g = (c: Context<E>): string => id(c.req.param("g"));
  app.post(`${W}/:a/triggers`, async (c) => c.json(await createTrigger(feed, await member(c), actor(c), a(c), await body(c)), 201));
  app.patch(`${W}/:a/triggers/:g`, async (c) => c.json(await changeTrigger(feed, await member(c), actor(c), a(c), g(c), await body(c))));
  app.delete(`${W}/:a/triggers/:g`, async (c) => {
    await deleteTrigger(feed, await member(c), actor(c), a(c), g(c));
    return c.body(null, 204);
  });
  app.post(`${W}/:a/triggers/:g/rotate-key`, async (c) => c.json(await rotateKey(feed, await member(c), actor(c), a(c), g(c))));
  app.put(`${W}/:a/triggers/:g/secret`, async (c) => c.json(await setSecret(feed, vault, await member(c), actor(c), a(c), g(c), (await body(c))["secret"])));

  app.post(`${W}/:a/run`, async (c) => c.json(await runByHand(feed, await member(c), actor(c), a(c), key(c), env)));
  app.get(`${W}/:a/firings`, async (c) => c.json(await listFirings(pool, await member(c), actor(c), a(c), page(c))));
  app.get(`${W}/:a/firings/:f`, async (c) => c.json(await readFiring(pool, await member(c), actor(c), a(c), id(c.req.param("f")))));
  app.get(`${W}/:a/deliveries`, async (c) => c.json(await listDeliveries(pool, await member(c), actor(c), a(c), page(c))));
  app.get(`${W}/:a/deliveries/:d`, async (c) => c.json(await readDelivery(pool, await member(c), actor(c), a(c), id(c.req.param("d")))));
  app.post(`${W}/:a/deliveries/:d/replay`, async (c) => c.json(await replay(feed, await member(c), actor(c), a(c), id(c.req.param("d")), key(c), env), 202));
}
