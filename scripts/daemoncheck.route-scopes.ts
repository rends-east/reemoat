import { serve } from "@hono/node-server";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import WebSocket from "ws";
import type { Scope } from "../src/auth.js";
import { MemoryEventStore } from "../src/events.js";
import { SessionRegistry } from "../src/registry.js";
import { LocalRuntime } from "../src/runtime/local.js";
import { createApp } from "../src/server.js";
import { check } from "./daemoncheck.env.js";
import { now, rowFor, storeOf, tokenWith, users, verifier } from "./daemoncheck.fixtures.js";

process.stdout.write("\nevery route of the daemon, and the one scope that opens it\n");

/** Written by hand, never derived: a scope changed in server.ts has to be changed here too, on purpose (Q5.113). */
const ROUTES: Record<Scope, readonly string[]> = {
  "session:read": [
    "GET /agents",
    "GET /systems",
    "GET /systems/sign-in/:id",
    "GET /agents/capabilities",
    "GET /custom-agents",
    "GET /settings",
    "GET /agent-strip",
    "GET /agent-auth",
    "GET /agent-auth/login/:loginId",
    "GET /agent-install",
    "GET /agent-install/runs/:installId",
    "GET /fs/roots",
    "GET /fs/list",
    "GET /tasks",
    "GET /tasks/:id/comments",
    "GET /tasks/:id/files/:fileId",
    "GET /board",
    "GET /board/agent",
    "GET /sessions",
    "GET /sessions/:id",
    "GET /sessions/:id/elicitations/:elicitationId",
    "GET /sessions/:id/events",
    "GET /sessions/:id/commands",
    "GET /sessions/:id/changes",
    "GET /sessions/:id/changes/diff",
    "GET /sessions/:id/files",
    "GET /sessions/:id/uploads/:uploadId",
    "GET /sessions/:id/workspace",
    "GET /worktrees",
    "GET /plugins",
    "GET /plugins/:pluginId/views/:viewId",
    "GET /sessions/:id/stream",
  ],
  "session:write": [
    "PUT /systems/:system",
    "DELETE /systems/:system",
    "POST /systems/:system/sign-in",
    "POST /systems/sign-in/:id/redirect",
    "DELETE /systems/sign-in/:id",
    "POST /custom-agents",
    "PATCH /custom-agents/:id",
    "DELETE /custom-agents/:id",
    "PATCH /settings",
    "PUT /agent-strip",
    "PUT /agent-auth/:agent",
    "DELETE /agent-auth/:agent",
    "POST /agent-auth/:agent/logout",
    "POST /agent-auth/:agent/recheck",
    "POST /agent-auth/:agent/login",
    "POST /agent-auth/login/:loginId/input",
    "DELETE /agent-auth/login/:loginId",
    "POST /fs/mkdir",
    "POST /fs/import",
    "POST /sessions",
    "POST /tasks",
    "PATCH /tasks/:id",
    "DELETE /tasks/:id",
    "POST /tasks/:id/start",
    "POST /tasks/:id/move",
    "POST /tasks/:id/comments",
    "POST /tasks/uploads",
    "PUT /board",
    "POST /board/agent",
    "DELETE /board/agent",
    "PUT /tasks/:id/sessions/:sessionId",
    "DELETE /tasks/:id/sessions/:sessionId",
    "DELETE /sessions/:id",
    "POST /sessions/:id/resume",
    "POST /sessions/:id/prompt",
    "POST /sessions/:id/cancel",
    "POST /sessions/:id/async-tasks/:taskId/stop",
    "POST /sessions/:id/uploads",
    "POST /sessions/:id/config",
    "POST /sessions/:id/meta",
    "POST /sessions/:id/permissions/:permissionId",
    "POST /sessions/:id/elicitations/:elicitationId",
    "GET /sessions/:id/mentions",
    "POST /plugins/:pluginId/actions/:actionId",
  ],
  "machine:admin": [
    "GET /self-update",
    "POST /self-update",
    "PUT /local-only",
    "POST /agent-install/:agent",
    "DELETE /agent-install/runs/:installId",
    "PUT /peers/links",
    "DELETE /sessions/:id/workspace",
    "POST /plugins",
    "POST /plugins/source",
    "DELETE /plugins/:pluginId",
    "POST /plugins/:pluginId/state",
    "GET /runs/available",
    "POST /sessions/:id/runs",
    "GET /sessions/:id/runs",
    "DELETE /runs/:runId",
    "GET /runs/:runId/attach",
  ],
  "session:message": [
    "GET /peer/agents",
    "POST /peer/messages",
    "POST /peer/notices",
    "GET /peer/tasks",
    "GET /peer/projects",
    "GET /peer/board",
    "POST /peer/board",
  ],
  "task:handoff": [
    "POST /peer/tasks/:id/handoff",
    "GET /peer/tasks/:id/code",
    "POST /peer/judge",
  ],
};
const OPEN = ["GET /health"];
const SOCKETS = ["GET /runs/:runId/attach", "GET /sessions/:id/stream"];
const SCOPES = Object.keys(ROUTES) as Scope[];

/** Nothing installed: an allowed call must not start an agent program that happens to be on this machine. */
class NothingInstalled extends LocalRuntime {
  override async availability(): Promise<[]> {
    return [];
  }
}

const registry = new SessionRegistry(new MemoryEventStore(), storeOf([rowFor("s_scope", join(users, "u_alice", "proj"))]), undefined, new NothingInstalled());
registry.restore({ reapOrphans: false });
const { app, injectWebSocket } = createApp({ registry, verifier, instanceId: "i_scopes", startedAt: now, roots: [users] });

const all = SCOPES.flatMap((scope) => ROUTES[scope].map((route) => ({ route, scope })));
const listed = [...OPEN, ...all.map((one) => one.route)];
const served = [...new Set(app.routes.filter((one) => one.method !== "ALL").map((one) => `${one.method} ${one.path}`))];
check("no route is served without a row here", served.filter((one) => !listed.includes(one)), []);
check("no row names a route that is gone", listed.filter((one) => !served.includes(one)), []);
check("and none has two rows", listed.filter((one, at) => listed.indexOf(one) !== at), []);

/** Every id is one nobody holds, so a call that is let in finds nothing to act on. */
async function ask(route: string, token: string | null, inQuery = false): Promise<{ status: number; code: string | null; required: string | null }> {
  const [method = "", shape = ""] = route.split(" ");
  const path = shape.replace(/:\w+/g, "none");
  const body = method === "GET" || method === "DELETE" ? undefined : "{}";
  const response = await app.fetch(
    new Request(`http://d${path}${inQuery && token !== null ? `?token=${token}` : ""}`, {
      method,
      headers: {
        ...(token === null || inQuery ? {} : { authorization: `Bearer ${token}` }),
        ...(inQuery ? { connection: "upgrade", upgrade: "websocket" } : {}),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body }),
    }),
  );
  const text = await response.text();
  const error = text.startsWith("{") ? (JSON.parse(text) as { error?: { code?: string; detail?: { required?: string } } }).error : undefined;
  return { status: response.status, code: error?.code ?? null, required: error?.detail?.required ?? null };
}
const without = (scope: Scope): string => tokenWith("u_without", SCOPES.filter((one) => one !== scope));
const only = (scope: Scope): string => tokenWith("u_only", [scope]);

const anonymous: string[] = [];
const letIn: string[] = [];
const keptOut: string[] = [];
const broken: string[] = [];
for (const { route, scope } of all) {
  for (const inQuery of SOCKETS.includes(route) ? [false, true] : [false]) {
    const name = `${route}${inQuery ? " by ?token=" : ""}`;
    const nobody = await ask(route, null, inQuery);
    if (nobody.status !== 401) anonymous.push(`${name}: ${nobody.status}`);
    const refused = await ask(route, without(scope), inQuery);
    if (refused.status !== 403 || refused.code !== "insufficient_scope" || refused.required !== scope) {
      letIn.push(`${name}: ${refused.status} ${refused.code} to a token without ${scope}`);
    }
    const allowed = await ask(route, only(scope), inQuery);
    if (allowed.status === 401 || allowed.code === "insufficient_scope") keptOut.push(`${name}: ${allowed.status} ${allowed.code}, wants ${allowed.required}`);
    if (allowed.status === 500) broken.push(name);
  }
}
check("no route answers a caller with no token", anonymous, []);
check("no route lets in a token holding every scope but its own, whatever else is wrong with the call", letIn, []);
check("and every one lets in a token holding its scope alone", keptOut, []);
check("none of them breaking on an id nobody holds", broken, []);
check("liveness alone needs no token", await Promise.all(OPEN.map(async (route) => (await ask(route, null)).status)), [200]);

{
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
  injectWebSocket(server as unknown as Server);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  const opens = (token: string): Promise<string> =>
    new Promise((resolve) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}/sessions/s_scope/stream?token=${token}`);
      socket.on("message", () => {
        resolve("frame");
        socket.close();
      });
      socket.on("error", () => resolve("refused"));
    });
  check(
    "a transcript's own socket is held by the same gate",
    [await opens(without("session:read")), await opens(only("session:read"))],
    ["refused", "frame"],
  );
  await new Promise<void>((resolve) => server.close(() => resolve()));
}
await registry.shutdown();
