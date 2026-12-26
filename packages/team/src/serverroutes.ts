import type { Context, Hono } from "hono";
import type { Actor } from "./actor.js";
import type { Gateway } from "./gateway.js";
import { badRequest, notFound } from "./refusal.js";
import { acceptServer, agentServers, changeServer, createServer, deleteServer, listServers, putServer, serverFields, takeServer, type Servers } from "./servers.js";

export interface ServerRoutes extends Servers {
  gateway: Gateway;
  actor: (c: Context<any>) => Actor;
  member: (c: Context<any>) => Promise<string>;
  body: (c: Context<any>) => Promise<Record<string, unknown>>;
}

const id = (value: unknown): string => {
  if (typeof value !== "string" || !/^\w{1,100}$/.test(value)) throw notFound();
  return value;
};

export function serverRoutes(app: Hono<any>, options: ServerRoutes): void {
  const { actor, member, body, gateway } = options;
  const all = "/team/v1/workspaces/:w/servers";
  const given = "/team/v1/workspaces/:w/agents/:a/servers";
  const server = (c: Context): string => id(c.req.param("v"));
  const agent = (c: Context): string => id(c.req.param("a"));

  app.get(all, async (c) => {
    const workspaceId = await member(c);
    const of = c.req.query("agentId");
    return c.json({ servers: await listServers(options, workspaceId, actor(c), of === undefined ? null : id(of)) });
  });
  app.post(all, async (c) => {
    const workspaceId = await member(c);
    return c.json(await createServer(options, workspaceId, actor(c), serverFields(await body(c))), 201);
  });
  app.patch(`${all}/:v`, async (c) => {
    const workspaceId = await member(c);
    return c.json(await changeServer(options, workspaceId, actor(c), server(c), serverFields(await body(c))));
  });
  app.delete(`${all}/:v`, async (c) => {
    await deleteServer(options, await member(c), actor(c), server(c));
    return c.body(null, 204);
  });

  app.get(given, async (c) => c.json({ links: await agentServers(options, await member(c), actor(c), agent(c)) }));
  app.put(`${given}/:v`, async (c) => {
    const workspaceId = await member(c);
    const wanted = await body(c);
    if (Object.keys(wanted).some((key) => key !== "enabled")) throw badRequest("only enabled is set for a server of these kinds");
    const enabled = wanted["enabled"];
    if (enabled !== undefined && typeof enabled !== "boolean") throw badRequest("enabled must be true or false");
    return c.json(await putServer(options, workspaceId, actor(c), agent(c), server(c), enabled));
  });
  app.put(`${given}/:v/accept`, async (c) => {
    const workspaceId = await member(c);
    const content = (await body(c))["content"];
    if (typeof content !== "number" || !Number.isSafeInteger(content)) throw badRequest("content must be the server's content number");
    return c.json(await acceptServer(options, workspaceId, actor(c), agent(c), server(c), content));
  });
  app.delete(`${given}/:v`, async (c) => {
    await takeServer(options, await member(c), actor(c), agent(c), server(c));
    return c.body(null, 204);
  });

  app.post("/team/v1/workspaces/:w/gateway/:v", async (c) => {
    await member(c);
    const answer = await gateway.call(actor(c), server(c), await body(c), c.req.raw.signal);
    return answer.body === null ? c.body(null, 202) : c.json(answer.body);
  });
}
