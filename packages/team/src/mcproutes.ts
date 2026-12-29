import { createHash } from "node:crypto";
import type pg from "pg";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { bearerToken, boundedInt, readJsonObject } from "../../../src/http.js";
import { isRunToken, type Actor } from "./actor.js";
import type { Feed } from "./feed.js";
import { clientAddress } from "./front.js";
import type { Identity, Person } from "./identity.js";
import { answerMcp, type Caller } from "./mcp.js";
import {
  AUTH_METHODS,
  consent,
  consentScreen,
  endConnection,
  grantOf,
  isAccessToken,
  issueTokens,
  OAuthError,
  ownConnections,
  READ_SCOPE,
  readLog,
  register,
  revokeToken,
  workspaceConnections,
  WRITE_SCOPE,
  type Asked,
  type LogAsked,
} from "./mcpauth.js";
import { badRequest, notFound, Refusal, tooLarge } from "./refusal.js";
import { resolveWorkspace } from "./workspaces.js";

/** The HTTP face of what programs outside are offered. */

const BODY_BYTES = 1024 * 1024;
const OAUTH_BYTES = 64 * 1024;
const PER_MINUTE = 120;
const REGISTRATIONS_PER_HOUR = 20;
const HELD_MAX = 10_000;

export interface Outsiders {
  pool: pg.Pool;
  feed: Feed;
  identity: Identity;
  publicUrl: string | null;
  trustedProxyHops: number;
  onWarning: (message: string) => void;
}

const INSIDE = Symbol("inside");

export interface Inside {
  actor: Actor;
  person: Person;
}

/** Who the tool server's own request within this process acts as; null for everything from the network. */
export const insideOf = (env: unknown): Inside | null => ((env as Record<symbol, Inside> | undefined)?.[INSIDE] as Inside | undefined) ?? null;

/** `count` more within the window, or in how many seconds there will be room. */
class Window {
  private readonly held = new Map<string, number[]>();

  private constructor(
    private readonly max: number,
    private readonly ms: number,
  ) {}

  static create(max: number, ms: number): Window {
    return new Window(max, ms);
  }

  take(key: string, count: number, now: number): number | null {
    const recent = (this.held.get(key) ?? []).filter((at) => at > now - this.ms);
    if (this.held.size >= HELD_MAX && !this.held.has(key)) this.held.clear();
    this.held.set(key, recent);
    if (recent.length + count > this.max) {
      const freed = recent[Math.min(recent.length, recent.length + count - this.max) - 1];
      return Math.max(1, Math.ceil(((freed ?? now) + this.ms - now) / 1000));
    }
    for (let i = 0; i < count; i += 1) recent.push(now);
    return null;
  }
}

const configured = (asked: Outsiders): string => {
  if (asked.publicUrl === null) throw new Refusal(403, "mcp_not_configured", "this server has no public address set for programs outside");
  return asked.publicUrl;
};

/** What a program calls before anybody has signed in, and the tool server itself, which checks its own credential. */
export function openMcpRoutes(app: Hono<any>, asked: Outsiders): void {
  const messages = Window.create(PER_MINUTE, 60_000);
  const registrations = Window.create(REGISTRATIONS_PER_HOUR, 60 * 60_000);
  const now = (): number => asked.feed.now();

  const described = (slug: string | null): Record<string, unknown> => {
    const base = configured(asked);
    return {
      resource: slug === null ? `${base}/mcp` : `${base}/w/${slug}/mcp`,
      authorization_servers: [base],
      scopes_supported: [READ_SCOPE, WRITE_SCOPE],
      bearer_methods_supported: ["header"],
    };
  };
  app.get("/.well-known/oauth-protected-resource", (c) => c.json(described(null)));
  app.get("/.well-known/oauth-protected-resource/mcp", (c) => c.json(described(null)));
  app.get("/.well-known/oauth-protected-resource/w/:slug/mcp", (c) => c.json(described(c.req.param("slug") ?? "")));
  for (const path of ["/.well-known/oauth-authorization-server", "/.well-known/openid-configuration"]) {
    app.get(path, (c) => {
      const base = configured(asked);
      return c.json({
        issuer: base,
        authorization_endpoint: `${base}/oauth/authorize`,
        token_endpoint: `${base}/team/v1/oauth/token`,
        registration_endpoint: `${base}/team/v1/oauth/register`,
        revocation_endpoint: `${base}/team/v1/oauth/revoke`,
        scopes_supported: [READ_SCOPE, WRITE_SCOPE],
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: AUTH_METHODS,
        revocation_endpoint_auth_methods_supported: AUTH_METHODS,
      });
    });
  }

  const oauth = async <T>(c: Context<any>, work: () => Promise<T>): Promise<T | Response> => {
    c.header("cache-control", "no-store");
    try {
      configured(asked);
      return await work();
    } catch (error) {
      if (!(error instanceof OAuthError)) throw error;
      return c.json({ error: error.error, error_description: error.message }, error.status);
    }
  };
  const small = bodyLimit({ maxSize: OAUTH_BYTES, onError: tooLarge });
  /** The fields of a form, which is how tokens are asked for, or of JSON. */
  const form = async (c: Context<any>): Promise<Record<string, string>> => {
    const raw = await c.req.text();
    let read: [string, unknown][];
    if ((c.req.header("content-type") ?? "").includes("json")) {
      try {
        read = Object.entries(JSON.parse(raw) as Record<string, unknown>);
      } catch {
        throw new OAuthError("invalid_request", "that body is not readable");
      }
    } else read = [...new URLSearchParams(raw)];
    return Object.fromEntries(read.filter((one): one is [string, string] => typeof one[1] === "string"));
  };

  app.post("/team/v1/oauth/register", small, async (c) => {
    const socket = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming?.socket;
    const address = clientAddress(c.req.header("x-forwarded-for"), asked.trustedProxyHops, socket?.remoteAddress);
    return oauth(c, async () => {
      const wait = registrations.take(address, 1, now());
      if (wait !== null) {
        c.header("retry-after", String(wait));
        throw new OAuthError("rate_limited", "too many registrations from this address", 429);
      }
      const wanted = await readJsonObject(c);
      if (wanted === null) throw new OAuthError("invalid_client_metadata", "expected a JSON object");
      return c.json(await register(asked.pool, wanted, now()), 201);
    });
  });
  app.post("/team/v1/oauth/token", small, (c) => oauth(c, async () => c.json(await issueTokens(asked.pool, asked.identity, await form(c), c.req.header("authorization"), now()))));
  app.post("/team/v1/oauth/revoke", small, (c) =>
    oauth(c, async () => {
      await revokeToken(asked.pool, await form(c), c.req.header("authorization"), now());
      return c.json({});
    }),
  );

  const caller = async (credential: string): Promise<Caller> => {
    if (isRunToken(credential)) throw new Refusal(403, "run_forbidden", "an agent may not do this");
    if (isAccessToken(credential)) {
      const grant = await grantOf(asked.pool, asked.identity, credential, now());
      const row = (await asked.pool.query("SELECT name, email, email_verified FROM people WHERE id = $1", [grant.userId])).rows[0];
      const person = { id: grant.userId, name: row?.name ?? "", email: row?.email ?? null, emailVerified: row?.email_verified === true };
      return { person, client: grant.client, write: grant.write, workspaceId: grant.workspaceId, key: `grant:${grant.id}` };
    }
    const person = await asked.identity.person(credential);
    // A session is the page's own; a program is given a key or a consent.
    if (person.via !== "api_key") throw new Refusal(401, "invalid_token", "use a personal key or connect through the browser");
    const held = person.key;
    const write = held === undefined || held.scopes.includes("full") || held.scopes.includes("mcp:write");
    return { person, client: "personal key", write, workspaceId: held?.workspaceId ?? null, bound: held?.workspaceId != null, key: `key:${createHash("sha256").update(credential).digest("base64")}` };
  };

  const served = async (c: Context<any>, slug: string | null): Promise<Response> => {
    const base = configured(asked);
    if (c.req.method !== "POST") {
      c.header("allow", "POST");
      return c.body(null, 405);
    }
    const credential = bearerToken(c.req.header("authorization"));
    const challenge = (): void => c.header("www-authenticate", `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource${slug === null ? "/mcp" : `/w/${slug}/mcp`}"`);
    let who: Caller;
    try {
      if (credential === null || credential === undefined || credential === "") throw new Refusal(401, "missing_api_key", "missing API key");
      who = await caller(credential);
    } catch (error) {
      if (error instanceof Refusal && error.status === 401) challenge();
      throw error;
    }
    let pinned = who.workspaceId;
    if (slug !== null) {
      const named = await resolveWorkspace(asked.pool, slug, who.person.id);
      if (pinned !== null && pinned !== named) throw new Refusal(403, who.bound === true ? "key_workspace" : "wrong_workspace", "this connection is for another workspace");
      pinned = named;
    }
    const inside: Inside = { person: who.person, actor: { userId: who.person.id, run: null, via: { client: who.client } } };
    const inner = (path: string, init: RequestInit): Response | Promise<Response> => app.request(`http://inside/team/v1${path}`, init, { [INSIDE]: inside });
    return answerMcp(await c.req.text(), { ...who, workspaceId: pinned }, {
      inner,
      pool: asked.pool,
      now,
      admit: (count) => messages.take(who.key, count, now()),
      onWarning: asked.onWarning,
    });
  };
  const large = bodyLimit({ maxSize: BODY_BYTES, onError: tooLarge });
  app.all("/mcp", large, (c) => served(c, null));
  app.all("/w/:slug/mcp", large, (c) => served(c, c.req.param("slug") ?? ""));
}

export interface PageRoutes extends Outsiders {
  me(c: Context<any>): string;
  member(c: Context<any>): Promise<string>;
  body(c: Context<any>): Promise<Record<string, unknown>>;
}

/** What the page asks: the consent screen, the connections and the log. */
export function mcpRoutes(app: Hono<any>, asked: PageRoutes): void {
  const { pool, me, member, body } = asked;
  const now = (): number => asked.feed.now();
  const W = "/team/v1/workspaces/:w";

  /** Saying yes takes the person themselves: not a key of theirs. */
  const session = (c: Context<any>): string => {
    const person = c.get("person") as Person | undefined;
    if (person?.via !== "session") throw new Refusal(403, "session_required", "sign in on the page to connect a program");
    return person.id;
  };
  app.get("/team/v1/oauth/authorize", async (c) => {
    const userId = session(c);
    const q = (key: string): string | undefined => c.req.query(key);
    const wanted: Asked = {
      clientId: q("client_id"),
      redirectUri: q("redirect_uri"),
      responseType: q("response_type"),
      challenge: q("code_challenge"),
      method: q("code_challenge_method"),
      scope: q("scope"),
      state: q("state"),
      resource: q("resource"),
    };
    return c.json(await consentScreen(pool, configured(asked), userId, wanted));
  });
  app.post("/team/v1/oauth/authorize", async (c) => {
    const userId = session(c);
    const read = await body(c);
    const wanted: Asked = {
      clientId: read["client_id"],
      redirectUri: read["redirect_uri"],
      responseType: read["response_type"],
      challenge: read["code_challenge"],
      method: read["code_challenge_method"],
      scope: read["scope"],
      state: read["state"],
      resource: read["resource"],
    };
    const ref = read["workspace"];
    if (typeof ref !== "string" || !/^[\w-]{1,100}$/.test(ref)) throw badRequest("workspace is required");
    const workspaceId = await resolveWorkspace(pool, ref, userId);
    return c.json(await consent(pool, configured(asked), userId, wanted, workspaceId, read["access"], now()));
  });

  const logAsked = (c: Context<any>): LogAsked => {
    const outcome = c.req.query("outcome") ?? null;
    if (outcome !== null && !["ok", "error", "denied", "failed"].includes(outcome)) throw badRequest("outcome is ok, error, denied or failed");
    const action = c.req.query("action") ?? null;
    if (action !== null && action !== "read" && action !== "write") throw badRequest("action is read or write");
    return {
      before: boundedInt(c.req.query("before"), 0, Number.MAX_SAFE_INTEGER) || null,
      limit: boundedInt(c.req.query("limit"), 50, 100) || 50,
      outcome,
      write: action === null ? null : action === "write",
      client: c.req.query("client") ?? null,
    };
  };
  const grant = (c: Context<any>): string => {
    const value = c.req.param("g") ?? "";
    if (!/^\w{1,100}$/.test(value)) throw notFound();
    return value;
  };
  app.get("/team/v1/connections", async (c) => c.json({ address: asked.publicUrl === null ? null : `${asked.publicUrl}/mcp`, connections: await ownConnections(pool, me(c)) }));
  app.get("/team/v1/connections/log", async (c) => c.json(await readLog(pool, me(c), null, logAsked(c), now())));
  app.delete("/team/v1/connections/:g", async (c) => {
    await endConnection(pool, me(c), grant(c), null, now());
    return c.body(null, 204);
  });
  app.get(`${W}/connections`, async (c) => c.json({ connections: await workspaceConnections(pool, await member(c), me(c)) }));
  app.get(`${W}/connections/log`, async (c) => c.json(await readLog(pool, me(c), await member(c), logAsked(c), now())));
  app.delete(`${W}/connections/:g`, async (c) => {
    await endConnection(pool, me(c), grant(c), await member(c), now());
    return c.body(null, 204);
  });
}
