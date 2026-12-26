import type { Context, Hono } from "hono";
import type pg from "pg";
import { boundedInt } from "../../../src/http.js";
import type { Actor } from "./actor.js";
import type { Feed } from "./feed.js";
import { addPin, listPins, orderPins, pinType, removePin } from "./pins.js";
import { badRequest, notFound } from "./refusal.js";
import { changeView, createView, deleteView, listSubscribed, listViews, readView, readViewPreferences, viewTasks, writeViewPreferences } from "./views.js";

export interface ViewRoutes<E extends import("hono").Env> {
  pool: pg.Pool;
  feed: Feed;
  me(c: Context<E>): string;
  actor(c: Context<E>): Actor;
  member(c: Context<E>): Promise<string>;
  body(c: Context<E>): Promise<Record<string, unknown>>;
}

export function viewRoutes<E extends import("hono").Env>(app: Hono<E>, { pool, feed, me, actor, member, body }: ViewRoutes<E>): void {
  const W = "/team/v1/workspaces/:w";
  const id = (value: unknown): string => {
    if (typeof value !== "string" || !/^\w{1,100}$/.test(value)) throw notFound();
    return value;
  };
  const view = (c: Context<E>): string => id(c.req.param("v"));

  app.get(`${W}/views`, async (c) => c.json(await listViews(pool, await member(c), actor(c))));
  app.post(`${W}/views`, async (c) => c.json(await createView(feed, await member(c), me(c), await body(c)), 201));
  app.get(`${W}/views/:v`, async (c) => c.json(await readView(pool, await member(c), actor(c), view(c))));
  app.patch(`${W}/views/:v`, async (c) => c.json(await changeView(feed, await member(c), actor(c), view(c), await body(c))));
  app.delete(`${W}/views/:v`, async (c) => {
    await deleteView(feed, await member(c), actor(c), view(c));
    return c.body(null, 204);
  });
  app.get(`${W}/views/:v/tasks`, async (c) => {
    const wanted = { today: c.req.query("today") ?? null, tz: c.req.query("tz") ?? null, limit: boundedInt(c.req.query("limit"), 50, 100) || 50, cursor: c.req.query("cursor") ?? null };
    return c.json(await viewTasks(pool, await member(c), actor(c), view(c), wanted));
  });

  app.get(`${W}/view-preferences`, async (c) => c.json(await readViewPreferences(pool, await member(c), me(c))));
  app.put(`${W}/view-preferences`, async (c) => c.json(await writeViewPreferences(feed, await member(c), me(c), await body(c))));

  app.get(`${W}/pins`, async (c) => c.json(await listPins(pool, await member(c), actor(c))));
  app.post(`${W}/pins`, async (c) => {
    const wanted = await body(c);
    const target = wanted["id"];
    if (typeof target !== "string") throw badRequest("id must be a string");
    return c.json(await addPin(feed, await member(c), actor(c), pinType(wanted["type"]), id(target)), 201);
  });
  app.put(`${W}/pins/order`, async (c) => {
    await orderPins(feed, await member(c), actor(c), (await body(c))["pins"]);
    return c.body(null, 204);
  });
  app.delete(`${W}/pins/:type/:id`, async (c) => {
    await removePin(feed, await member(c), actor(c), pinType(c.req.param("type")), id(c.req.param("id")));
    return c.body(null, 204);
  });

  app.get(`${W}/subscribed`, async (c) => c.json(await listSubscribed(pool, await member(c), me(c))));
}
