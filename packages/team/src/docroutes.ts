import { boundedInt } from "../../../src/http.js";
import type { Context, Hono } from "hono";
import type pg from "pg";
import type { Actor } from "./actor.js";
import { deleteDocComment, docRuns, listDiscussion, postDocComment, resolveDiscussion } from "./discussions.js";
import { createDoc, createFolder, deleteDoc, deleteFolder, editDoc, listDocs, listVersions, moveDoc, moveFolder, readDoc, readVersion, renameFolder, reorder, updateDoc } from "./docs.js";
import { searchDocs } from "./docsearch.js";
import { docView } from "./docsight.js";
import { transaction } from "./db.js";
import type { Feed } from "./feed.js";
import type { Tell } from "./members.js";
import { notFound } from "./refusal.js";

export interface DocRoutes<E extends import("hono").Env> {
  pool: pg.Pool;
  feed: Feed;
  tell: Tell;
  actor(c: Context<E>): Actor;
  /** Whether a person asks with a key of theirs rather than a session. */
  keyed(c: Context<E>): boolean;
  member(c: Context<E>): Promise<string>;
  body(c: Context<E>): Promise<Record<string, unknown>>;
}

const SEARCH_LIMIT = 50;

/** The writes that carry a document's text, which may be larger than other bodies. */
export const isDocWrite = (method: string, path: string): boolean =>
  (method === "POST" && /^\/team\/v1\/workspaces\/[^/]+\/docs(\/\w+\/edits)?$/.test(path)) || (method === "PATCH" && /^\/team\/v1\/workspaces\/[^/]+\/docs\/\w+$/.test(path));

export function docRoutes<E extends import("hono").Env>(app: Hono<E>, asked: DocRoutes<E>): void {
  const { pool, feed, tell, actor, body } = asked;
  const W = "/team/v1/workspaces/:w";
  const D = `${W}/docs`;
  const F = `${W}/doc-folders`;
  const part = (c: Context<E>, key: string): string => {
    const value = c.req.param(key) ?? "";
    if (!/^\w{1,100}$/.test(value)) throw notFound();
    return value;
  };
  /** A guest is turned away before anything is looked up or the body read. */
  const member = async (c: Context<E>): Promise<string> => {
    const workspaceId = await asked.member(c);
    await transaction(pool, (db) => docView(db, workspaceId, actor(c)));
    return workspaceId;
  };

  app.get(D, async (c) => c.json(await listDocs(pool, await member(c), actor(c), c.req.query("scope"))));
  app.post(D, async (c) => {
    const workspaceId = await member(c);
    return c.json(await createDoc(feed, workspaceId, actor(c), await body(c)), 201);
  });
  app.get(`${D}/search`, async (c) => {
    const wanted = {
      q: c.req.query("q"),
      scope: c.req.query("scope"),
      limit: boundedInt(c.req.query("limit"), 20, SEARCH_LIMIT) || 20,
      offset: boundedInt(c.req.query("offset"), 0, 1_000_000),
    };
    return c.json(await searchDocs(pool, await member(c), actor(c), wanted));
  });
  app.post(`${D}/reorder`, async (c) => {
    const workspaceId = await member(c);
    await reorder(feed, workspaceId, actor(c), await body(c));
    return c.body(null, 204);
  });
  app.get(`${D}/:d`, async (c) => c.json(await readDoc(pool, await member(c), actor(c), part(c, "d"))));
  app.patch(`${D}/:d`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await updateDoc(feed, workspaceId, actor(c), part(c, "d"), await body(c)));
  });
  app.delete(`${D}/:d`, async (c) => {
    await deleteDoc(feed, await member(c), actor(c), part(c, "d"), tell, asked.keyed(c));
    return c.body(null, 204);
  });
  app.post(`${D}/:d/edits`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await editDoc(feed, workspaceId, actor(c), part(c, "d"), await body(c)));
  });
  app.post(`${D}/:d/move`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await moveDoc(feed, workspaceId, actor(c), part(c, "d"), await body(c), tell));
  });
  app.get(`${D}/:d/versions`, async (c) => c.json(await listVersions(pool, await member(c), actor(c), part(c, "d"))));
  app.get(`${D}/:d/versions/:n`, async (c) => c.json(await readVersion(pool, await member(c), actor(c), part(c, "d"), c.req.param("n") ?? "")));
  app.get(`${D}/:d/runs`, async (c) => c.json(await docRuns(pool, await member(c), actor(c), part(c, "d"))));
  app.get(`${D}/:d/comments`, async (c) => c.json(await listDiscussion(pool, await member(c), actor(c), part(c, "d"))));
  app.post(`${D}/:d/comments`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await postDocComment(feed, workspaceId, actor(c), part(c, "d"), await body(c), tell), 201);
  });
  app.delete(`${D}/:d/comments/:c`, async (c) => {
    await deleteDocComment(feed, await member(c), actor(c), part(c, "d"), part(c, "c"), tell);
    return c.body(null, 204);
  });
  for (const [path, resolved] of [["resolve", true], ["reopen", false]] as const) {
    app.post(`${D}/:d/comments/:c/${path}`, async (c) => c.json(await resolveDiscussion(feed, await member(c), actor(c), part(c, "d"), part(c, "c"), resolved)));
  }

  app.post(F, async (c) => {
    const workspaceId = await member(c);
    return c.json(await createFolder(feed, workspaceId, actor(c), await body(c)), 201);
  });
  app.patch(`${F}/:f`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await renameFolder(feed, workspaceId, actor(c), part(c, "f"), await body(c)));
  });
  app.delete(`${F}/:f`, async (c) => {
    await deleteFolder(feed, await member(c), actor(c), part(c, "f"), asked.keyed(c));
    return c.body(null, 204);
  });
  app.post(`${F}/:f/move`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await moveFolder(feed, workspaceId, actor(c), part(c, "f"), await body(c), tell));
  });
}
