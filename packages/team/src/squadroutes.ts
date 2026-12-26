import type { Context, Hono } from "hono";
import type pg from "pg";
import type { Actor } from "./actor.js";
import type { Online } from "./agents.js";
import type { Feed } from "./feed.js";
import { notFound } from "./refusal.js";
import {
  addMember,
  changeMember,
  changeSquad,
  createSquad,
  decide,
  deleteSquad,
  listSquads,
  readSquad,
  removeSquadMember,
  squadBriefs,
  squadStatus,
} from "./squads.js";

export interface SquadRoutes<E extends import("hono").Env> {
  pool: pg.Pool;
  feed: Feed;
  online: Online;
  actor(c: Context<E>): Actor;
  member(c: Context<E>): Promise<string>;
  body(c: Context<E>): Promise<Record<string, unknown>>;
}

export function squadRoutes<E extends import("hono").Env>(app: Hono<E>, { pool, feed, online, actor, member, body }: SquadRoutes<E>): void {
  const W = "/team/v1/workspaces/:w";
  const id = (value: unknown): string => {
    if (typeof value !== "string" || !/^\w{1,100}$/.test(value)) throw notFound();
    return value;
  };
  const s = (c: Context<E>): string => id(c.req.param("s"));

  app.get(`${W}/squads`, async (c) => c.json(await listSquads(pool, await member(c), actor(c))));
  app.post(`${W}/squads`, async (c) => c.json(await createSquad(feed, await member(c), actor(c), await body(c)), 201));
  app.get(`${W}/squads/:s`, async (c) => c.json(await readSquad(pool, await member(c), actor(c), s(c))));
  app.patch(`${W}/squads/:s`, async (c) => c.json(await changeSquad(feed, await member(c), actor(c), s(c), await body(c))));
  app.delete(`${W}/squads/:s`, async (c) => {
    await deleteSquad(feed, await member(c), actor(c), s(c));
    return c.body(null, 204);
  });
  app.get(`${W}/squads/:s/status`, async (c) => c.json(await squadStatus(pool, await member(c), actor(c), s(c), online)));
  app.get(`${W}/squads/:s/briefs`, async (c) => c.json(await squadBriefs(pool, await member(c), actor(c), s(c))));
  app.post(`${W}/squads/:s/members`, async (c) => c.json(await addMember(feed, await member(c), actor(c), s(c), await body(c))));
  app.patch(`${W}/squads/:s/members`, async (c) => c.json(await changeMember(feed, await member(c), actor(c), s(c), await body(c))));
  app.delete(`${W}/squads/:s/members`, async (c) =>
    c.json(await removeSquadMember(feed, await member(c), actor(c), s(c), { type: c.req.query("type"), id: c.req.query("id") })),
  );
  app.post(`${W}/tasks/:t/squad-decision`, async (c) => {
    await decide(feed, await member(c), actor(c), id(c.req.param("t")), await body(c));
    return c.json({}, 201);
  });
}
