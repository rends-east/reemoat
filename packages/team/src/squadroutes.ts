import type { Context, Hono } from "hono";
import type pg from "pg";
import type { Actor } from "./actor.js";
import type { Online } from "./agents.js";
import type { Tell } from "./members.js";
import type { Outside } from "./outside.js";
import type { Store } from "./store.js";
import { accessOf } from "./agentroutes.js";
import { bringIn, exportPreview, exportSquad, PACKAGE_BYTES, type Brought } from "./squadimport.js";
import type { Feed } from "./feed.js";
import { AVATAR_BYTES, imageAnswer } from "./images.js";
import { badRequest, clean, notFound, Refusal } from "./refusal.js";
import {
  addMember,
  changeMember,
  changeSquad,
  createSquad,
  decide,
  deleteSquad,
  listSquads,
  readSquad,
  readSquadAvatar,
  setSquadAvatar,
  removeSquadMember,
  squadBriefs,
  squadStatus,
} from "./squads.js";

export interface SquadRoutes<E extends import("hono").Env> {
  pool: pg.Pool;
  feed: Feed;
  online: Online;
  store: Store | null;
  outside: Outside;
  tell: Tell;
  actor(c: Context<E>): Actor;
  member(c: Context<E>): Promise<string>;
  body(c: Context<E>): Promise<Record<string, unknown>>;
}

const IMPORT = /^\/team\/v1\/workspaces\/[^/]+\/squads\/import$/;

/** A package and what a form adds around it; null for the rest of the server's. */
export const squadBodyBytes = (method: string, path: string): number | null => (method === "POST" && IMPORT.test(path) ? PACKAGE_BYTES + 64 * 1024 : null);

/** `access` where it cannot be an object: a form's field or the address. */
function written(value: unknown): unknown {
  if (typeof value !== "string" || value === "") return undefined;
  try {
    return JSON.parse(value);
  } catch {
    throw badRequest("access is JSON");
  }
}

/** What was sent to be brought in, in any of the three ways it comes. */
async function sent<E extends import("hono").Env>(c: Context<E>, body: (c: Context<E>) => Promise<Record<string, unknown>>): Promise<{ from: Brought; agentId: unknown; note: unknown; access: unknown }> {
  const type = c.req.header("content-type") ?? "";
  if (/^multipart\/form-data\b/.test(type)) {
    const form = await c.req.formData().catch(() => null);
    const file = form?.get("file");
    if (form == null || file == null || typeof file === "string") throw badRequest("send the package as `file`");
    return { from: { zip: Buffer.from(await file.arrayBuffer()) }, agentId: form.get("agentId"), note: form.get("note") ?? undefined, access: written(form.get("access")) };
  }
  if (/^application\/(x-)?zip(-compressed)?\b/.test(type) || /^application\/octet-stream\b/.test(type)) {
    return { from: { zip: Buffer.from(await c.req.arrayBuffer()) }, agentId: c.req.query("agentId"), note: c.req.query("note"), access: written(c.req.query("access")) };
  }
  const said = await body(c);
  const text = (key: string): string => {
    if (typeof said[key] !== "string") throw badRequest(`${key} must be a string`);
    return clean(said[key] as string).slice(0, 2_000);
  };
  const from: Brought = said["url"] !== undefined ? { url: text("url") } : { squadId: text("squadId"), workspaceId: text("workspaceId"), members: said["members"], skills: said["skills"] };
  return { from, agentId: said["agentId"], note: said["note"], access: said["access"] };
}

export function squadRoutes<E extends import("hono").Env>(app: Hono<E>, { pool, feed, online, store, outside, tell, actor, member, body }: SquadRoutes<E>): void {
  const W = "/team/v1/workspaces/:w";
  const id = (value: unknown): string => {
    if (typeof value !== "string" || !/^\w{1,100}$/.test(value)) throw notFound();
    return value;
  };
  const s = (c: Context<E>): string => id(c.req.param("s"));

  app.get(`${W}/squads`, async (c) => c.json(await listSquads(pool, await member(c), actor(c))));
  app.post(`${W}/squads`, async (c) => c.json(await createSquad(feed, await member(c), actor(c), await body(c)), 201));
  app.post(`${W}/squads/import`, async (c) => {
    const workspaceId = await member(c);
    const { from, agentId, note, access } = await sent(c, body);
    return c.json(await bringIn({ pool, feed, store, outside, tell }, workspaceId, actor(c), from, agentId, note, access === undefined ? undefined : accessOf(access)), 201);
  });
  app.get(`${W}/squads/:s/export-preview`, async (c) => c.json(await exportPreview(pool, await member(c), actor(c).userId, s(c))));
  app.post(`${W}/squads/:s/export`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const { name, zip } = await exportSquad(pool, workspaceId, actor(c).userId, s(c), { members: wanted["members"], skills: wanted["skills"] });
    const file = `${name.replace(/[\\/\p{Cc}]+/gu, " ").trim() || "squad"}.squad`;
    const encoded = encodeURIComponent(file).replace(/['()*]/g, (mark) => `%${mark.charCodeAt(0).toString(16).toUpperCase()}`);
    return c.body(new Uint8Array(zip), 200, { "content-type": "application/zip", "content-disposition": `attachment; filename="squad.squad"; filename*=UTF-8''${encoded}`, "x-content-type-options": "nosniff" });
  });
  app.get(`${W}/squads/:s`, async (c) => c.json(await readSquad(pool, await member(c), actor(c), s(c))));
  app.patch(`${W}/squads/:s`, async (c) => c.json(await changeSquad(feed, await member(c), actor(c), s(c), await body(c))));
  app.delete(`${W}/squads/:s`, async (c) => {
    await deleteSquad(feed, await member(c), actor(c), s(c));
    return c.body(null, 204);
  });
  app.put(`${W}/squads/:s/avatar`, async (c) => {
    const workspaceId = await member(c);
    const bytes = Buffer.from(await c.req.arrayBuffer());
    if (bytes.length > AVATAR_BYTES) throw new Refusal(413, "payload_too_large", "an avatar is at most 256 KiB");
    await setSquadAvatar(feed, workspaceId, actor(c), s(c), bytes);
    return c.body(null, 204);
  });
  app.delete(`${W}/squads/:s/avatar`, async (c) => {
    await setSquadAvatar(feed, await member(c), actor(c), s(c), null);
    return c.body(null, 204);
  });
  app.get(`${W}/squads/:s/avatar`, async (c) => imageAnswer(c, await readSquadAvatar(pool, await member(c), actor(c), s(c))));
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
