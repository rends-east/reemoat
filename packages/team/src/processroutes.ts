import type { Context, Hono } from "hono";
import type pg from "pg";
import type { Actor } from "./actor.js";
import type { Feed } from "./feed.js";
import { badRequest, notFound } from "./refusal.js";
import { briefProcess, changeProcess, chooseProcess, createProcess, deleteProcess, listProcesses, previewHandoff, readProcess, setStep } from "./processes.js";

export interface ProcessRoutes<E extends import("hono").Env> {
  pool: pg.Pool;
  feed: Feed;
  me(c: Context<E>): string;
  actor(c: Context<E>): Actor;
  member(c: Context<E>): Promise<string>;
  body(c: Context<E>): Promise<Record<string, unknown>>;
}

export function processRoutes<E extends import("hono").Env>(app: Hono<E>, { pool, feed, me, actor, member, body }: ProcessRoutes<E>): void {
  const W = "/team/v1/workspaces/:w";
  const id = (value: unknown): string => {
    if (typeof value !== "string" || !/^\w{1,100}$/.test(value)) throw notFound();
    return value;
  };
  const p = (c: Context<E>): string => id(c.req.param("p"));
  const flag = (value: unknown): boolean => {
    if (value !== undefined && typeof value !== "boolean") throw badRequest("dryRun must be true or false");
    return value === true;
  };

  app.get(`${W}/processes`, async (c) => c.json({ processes: await listProcesses(pool, await member(c), actor(c)) }));
  app.get(`${W}/processes/:p`, async (c) => c.json(await readProcess(pool, await member(c), actor(c), p(c))));
  app.post(`${W}/processes`, async (c) => c.json(await createProcess(feed, await member(c), me(c), await body(c)), 201));
  app.patch(`${W}/processes/:p`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    return c.json(await changeProcess(feed, workspaceId, me(c), p(c), wanted, flag(wanted["dryRun"])));
  });
  app.delete(`${W}/processes/:p`, async (c) => {
    await deleteProcess(feed, await member(c), me(c), p(c));
    return c.body(null, 204);
  });
  app.put(`${W}/processes/:p/steps/:status`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const copyFor = wanted["copyForProjectId"] === undefined ? null : id(wanted["copyForProjectId"]);
    const made = await setStep(feed, workspaceId, me(c), p(c), id(c.req.param("status")), wanted, copyFor);
    return c.json(made, copyFor === null ? 200 : 201);
  });
  app.post(`${W}/processes/:p/brief`, async (c) => c.json({ brief: await briefProcess(pool, await member(c), me(c), p(c), await body(c)) }));
  app.put(`${W}/projects/:p/process`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    const processId = wanted["processId"] === null ? null : id(wanted["processId"]);
    return c.json(await chooseProcess(feed, workspaceId, me(c), p(c), processId, wanted["statusMapping"], flag(wanted["dryRun"])));
  });
  app.get(`${W}/tasks/:t/handoff`, async (c) => {
    const status = c.req.query("status") ?? null;
    const projectId = c.req.query("projectId") ?? null;
    if (status === null && projectId === null) throw badRequest("say the status, the projectId or both");
    const wanted = { status: status === null ? null : id(status), projectId: projectId === null ? null : id(projectId) };
    return c.json(await previewHandoff(pool, await member(c), me(c), id(c.req.param("t")), wanted));
  });
}
