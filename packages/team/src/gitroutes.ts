import type { Context, Hono } from "hono";
import type { Actor } from "./actor.js";
import { bindChoice, finishSetup, installationRepos, listInstallations, removeInstallation, startConnect } from "./gitapp.js";
import { addAllowed, listAllowed, removeAllowed } from "./gitallow.js";
import type { RunKeys } from "./gitkeys.js";
import { connect, connectionRepos, disconnect, listConnections, listRepositories, rotateHook, Tries, type Git } from "./gitconnections.js";
import { allPulls, linkPull, setAutoComplete, taskPulls, unlinkPull } from "./gitpulls.js";
import { addResource, changeResource, deleteResource, listResources } from "./gitrepos.js";
import { finishApp, readApp, removeApp, startApp } from "./gitsetup.js";
import { badRequest, notFound, Refusal } from "./refusal.js";

export interface GitRoutes<E extends import("hono").Env> {
  git: Git;
  keys: RunKeys;
  publicUrl: string | null;
  /** Whether a person who is an admin of this server asks. */
  admin(c: Context<E>): boolean;
  me(c: Context<E>): string;
  actor(c: Context<E>): Actor;
  member(c: Context<E>): Promise<string>;
  body(c: Context<E>): Promise<Record<string, unknown>>;
}

export function gitRoutes<E extends import("hono").Env>(app: Hono<E>, { git, keys, publicUrl, admin, me, actor, member, body }: GitRoutes<E>): void {
  const W = "/team/v1/workspaces/:w";
  const tries = Tries.create(() => git.feed.now());
  const param = (c: Context<E>, key: string): string => {
    const value = c.req.param(key);
    if (value === undefined || !/^\w{1,100}$/.test(value)) throw notFound();
    return value;
  };

  app.get(`${W}/git/repositories`, async (c) => c.json(await listRepositories(git, await member(c), actor(c))));
  const paged = (value: string | undefined, otherwise: number, max: number): number => {
    const read = value === undefined ? otherwise : /^\d{1,6}$/.test(value) ? Number(value) : 0;
    if (read < 1 || read > max) throw badRequest("page and perPage are whole numbers, perPage at most 100");
    return read;
  };
  app.get(`${W}/git/connections/:c/repositories`, async (c) =>
    c.json(await connectionRepos(git, await member(c), me(c), param(c, "c"), paged(c.req.query("page"), 1, 100_000), paged(c.req.query("perPage"), 100, 100))),
  );
  app.get(`${W}/git/connections`, async (c) => c.json(await listConnections(git, await member(c), actor(c))));
  app.post(`${W}/git/connections`, async (c) => c.json(await connect(git, tries, await member(c), me(c), await body(c)), 201));
  app.post(`${W}/git/connections/:c/rotate-webhook`, async (c) => c.json(await rotateHook(git, await member(c), me(c), param(c, "c"))));
  app.delete(`${W}/git/connections/:c`, async (c) => {
    await disconnect(git, await member(c), me(c), param(c, "c"));
    return c.body(null, 204);
  });

  /** A person's own: the state or proof names the workspace. */
  const person = (c: Context<E>): string => {
    if (actor(c).run !== null) throw new Refusal(403, "forbidden", "only a person does this");
    return me(c);
  };
  const A = "/team/v1/git/github/app";
  const serverAdmin = (c: Context<E>): string => {
    if (!admin(c)) throw new Refusal(403, "forbidden", "only an admin of this server does this");
    return me(c);
  };
  const ALLOW = "/team/v1/git/allow";
  app.get(ALLOW, async (c) => {
    serverAdmin(c);
    return c.json(await listAllowed(git));
  });
  app.post(ALLOW, async (c) => {
    const userId = serverAdmin(c);
    return c.json(await addAllowed(git, userId, (await body(c))["entry"]), 201);
  });
  app.delete(`${ALLOW}/:entry`, async (c) => {
    serverAdmin(c);
    await removeAllowed(git, c.req.param("entry"));
    return c.body(null, 204);
  });
  app.get(A, async (c) => {
    serverAdmin(c);
    return c.json(await readApp(git, publicUrl));
  });
  app.post(`${A}/start`, async (c) => {
    const userId = serverAdmin(c);
    return c.json(await startApp(git, publicUrl, userId, await body(c)));
  });
  app.post(`${A}/finish`, async (c) => {
    const userId = serverAdmin(c);
    return c.json(await finishApp(git, userId, await body(c)));
  });
  app.delete(A, async (c) => {
    serverAdmin(c);
    await removeApp(git);
    return c.body(null, 204);
  });
  app.post(`${W}/git/github/connect`, async (c) => c.json(await startConnect(git, await member(c), me(c), (await body(c))["mode"])));
  app.post("/team/v1/git/github/setup", async (c) => c.json(await finishSetup(git, person(c), await body(c))));
  app.post("/team/v1/git/github/setup/bind", async (c) => c.json(await bindChoice(git, person(c), await body(c))));
  app.get(`${W}/git/installations`, async (c) => c.json(await listInstallations(git, await member(c), actor(c), admin(c))));
  app.post(`${W}/runs/:r/github`, async (c) => c.json(await keys.grants(await member(c), param(c, "r"), actor(c))));
  app.get(`${W}/git/installations/:i/repositories`, async (c) =>
    c.json(await installationRepos(git, await member(c), me(c), param(c, "i"), c.req.query("page"), c.req.query("perPage"))),
  );
  app.delete(`${W}/git/installations/:i`, async (c) => {
    await removeInstallation(git, await member(c), me(c), param(c, "i"));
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
