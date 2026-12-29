import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { BlockList, isIP } from "node:net";
import type pg from "pg";
import { transaction } from "./db.js";
import type { Identity } from "./identity.js";
import { badRequest, clean, newId, notFound, Refusal } from "./refusal.js";
import { guest, sightOf } from "./sight.js";

/** Who a program outside is and what a person let it do: registration, consent, tokens, the connections and the log. */

const ACCESS = "rma_";
const REFRESH = "rmr_";
const CODE = "rmc_";
const SECRET = "rmcs_";

export const ACCESS_MS = 60 * 60_000;
const REFRESH_MS = 30 * 24 * 60 * 60_000;
const CODE_MS = 60_000;
/** Two refreshes of one token this close, by the same program, are a race and not a theft. */
const RACE_MS = 10_000;
const UNUSED_CLIENT_MS = 90 * 24 * 60 * 60_000;
export const LOG_MS = 30 * 24 * 60 * 60_000;
const USED_GRAIN_MS = 60_000;
const NAME_MAX = 100;
const URIS_MAX = 10;
const URI_MAX = 2_000;
export const READ_SCOPE = "mcp:read";
export const WRITE_SCOPE = "mcp:write";
export const AUTH_METHODS = ["none", "client_secret_post", "client_secret_basic"];

/** A refusal in the form such programs read: `{error, error_description}`. */
export class OAuthError extends Error {
  constructor(
    readonly error: string,
    description: string,
    readonly status: 400 | 401 | 429 = 400,
  ) {
    super(description);
  }
}

const hashed = (value: string): string => createHash("sha256").update(value).digest("hex");
const random = (prefix: string): string => prefix + randomBytes(32).toString("base64url");
export const isOutsideCredential = (credential: string): boolean => [ACCESS, REFRESH, CODE].some((prefix) => credential.startsWith(prefix));
export const isAccessToken = (credential: string): boolean => credential.startsWith(ACCESS);

const BANNED = new Set(["javascript:", "data:", "file:", "blob:", "vbscript:", "about:", "filesystem:", "jar:", "chrome:", "view-source:", "ws:", "wss:", "ftp:"]);
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const PRIVATE = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16]] as const) {
  PRIVATE.addSubnet(net, bits, "ipv4");
}
for (const [net, bits] of [["::", 127], ["fc00::", 7], ["fe80::", 10], ["::ffff:0:0", 96]] as const) PRIVATE.addSubnet(net, bits, "ipv6");

function returnAddress(value: unknown): string {
  const bad = (why: string): OAuthError => new OAuthError("invalid_redirect_uri", why);
  if (typeof value !== "string" || value.length > URI_MAX || !/^[\x21-\x7e]+$/.test(value)) throw bad("a return address is a URL");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw bad("a return address is a URL");
  }
  if (value.includes("#") || url.username !== "" || url.password !== "") throw bad("a return address has no fragment and no user");
  if (BANNED.has(url.protocol)) throw bad("that kind of return address is not taken");
  if (url.protocol === "http:" && !LOOPBACK.has(url.hostname)) throw bad("http is for this computer alone");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const family = isIP(host);
  if (family !== 0 && !LOOPBACK.has(url.hostname) && PRIVATE.check(host, family === 4 ? "ipv4" : "ipv6")) throw bad("a private address is not taken");
  return value;
}

/** Exactly as registered, but a program on this computer picks its port anew each time. */
function registered(uris: string[], wanted: string): boolean {
  if (uris.includes(wanted)) return true;
  const portless = (uri: string): string | null => {
    const url = new URL(uri);
    if (url.protocol !== "http:" || !LOOPBACK.has(url.hostname)) return null;
    url.port = "";
    return url.href;
  };
  let same: string | null;
  try {
    same = portless(wanted);
  } catch {
    return false;
  }
  return same !== null && uris.some((one) => portless(one) === same);
}

export async function register(pool: pg.Pool, wanted: Record<string, unknown>, now: number): Promise<Record<string, unknown>> {
  const uris = wanted["redirect_uris"];
  if (!Array.isArray(uris) || uris.length < 1 || uris.length > URIS_MAX) throw new OAuthError("invalid_redirect_uri", `redirect_uris is 1 to ${URIS_MAX} addresses`);
  const addresses = uris.map(returnAddress);
  const method = wanted["token_endpoint_auth_method"] ?? "none";
  if (typeof method !== "string" || !AUTH_METHODS.includes(method)) throw new OAuthError("invalid_client_metadata", `token_endpoint_auth_method is one of ${AUTH_METHODS.join(", ")}`);
  const said = wanted["client_name"] ?? "";
  if (typeof said !== "string") throw new OAuthError("invalid_client_metadata", "client_name is a string");
  const first = new URL(addresses[0] as string);
  const name = [...clean(said).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ").trim()].slice(0, NAME_MAX).join("") || [...(first.host || first.protocol)].slice(0, NAME_MAX).join("");
  const id = newId("rmcl");
  const secret = method === "none" ? null : random(SECRET);
  await sweepOutside(pool, now);
  await pool.query("INSERT INTO mcp_clients (id, name, redirect_uris, auth_method, secret_hash, created_at) VALUES ($1, $2, $3, $4, $5, $6)", [
    id,
    name,
    JSON.stringify(addresses),
    method,
    secret === null ? null : hashed(secret),
    now,
  ]);
  return {
    client_id: id,
    client_id_issued_at: Math.floor(now / 1000),
    ...(secret === null ? {} : { client_secret: secret, client_secret_expires_at: 0 }),
    client_name: name,
    redirect_uris: addresses,
    token_endpoint_auth_method: method,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
  };
}

export interface Asked {
  clientId: unknown;
  redirectUri: unknown;
  responseType: unknown;
  challenge: unknown;
  method: unknown;
  scope: unknown;
  state: unknown;
  resource: unknown;
}

interface Checked {
  client: { id: string; name: string };
  redirectUri: string;
  challenge: string;
  state: string | null;
  resource: string | null;
  /** The workspace the program came for, by its address. */
  slug: string | null;
  asked: "ro" | "rw";
}

/** The workspace's address a resource names, null for the one address; refused where it is not ours. */
export function resourceSlug(publicUrl: string, resource: string): string | null {
  const read = resource.replace(/\/+$/, "");
  if (read === `${publicUrl}/mcp`) return null;
  const slug = read.startsWith(`${publicUrl}/w/`) ? /^([\w-]{1,100})\/mcp$/.exec(read.slice(publicUrl.length + 3))?.[1] : undefined;
  if (slug === undefined) throw new Refusal(400, "invalid_target", "that resource is not this server");
  return slug;
}

export async function checkAsked(pool: pg.Pool, publicUrl: string, asked: Asked): Promise<Checked> {
  if (typeof asked.clientId !== "string") throw badRequest("client_id is required");
  const client = (await pool.query("SELECT id, name, redirect_uris FROM mcp_clients WHERE id = $1", [clean(asked.clientId)])).rows[0];
  if (client === undefined) throw new Refusal(404, "unknown_client", "no such program is registered");
  if (typeof asked.redirectUri !== "string" || !registered(client.redirect_uris, asked.redirectUri)) throw new Refusal(400, "invalid_redirect_uri", "that is not a return address the program registered");
  if (asked.responseType !== "code") throw new Refusal(400, "invalid_request", "response_type must be code");
  if (asked.method !== "S256" || typeof asked.challenge !== "string" || !/^[\w-]{43,128}$/.test(asked.challenge)) throw new Refusal(400, "invalid_request", "PKCE with S256 is required");
  const state = asked.state ?? null;
  if (state !== null && (typeof state !== "string" || state.length > URI_MAX)) throw badRequest("state is a short string");
  const resource = asked.resource === undefined || asked.resource === null || asked.resource === "" ? null : asked.resource;
  if (resource !== null && typeof resource !== "string") throw new Refusal(400, "invalid_target", "that resource is not this server");
  const scopes = typeof asked.scope === "string" ? asked.scope.split(/\s+/).filter((one) => one !== "") : [];
  return {
    client: { id: client.id, name: client.name },
    redirectUri: asked.redirectUri,
    challenge: asked.challenge,
    state,
    resource,
    slug: resource === null ? null : resourceSlug(publicUrl, resource),
    asked: scopes.includes(READ_SCOPE) && !scopes.includes(WRITE_SCOPE) ? "ro" : "rw",
  };
}

const returned = (uri: string, params: Record<string, string | null>): string => {
  const url = new URL(uri);
  for (const [key, value] of Object.entries(params)) if (value !== null) url.searchParams.set(key, value);
  return url.href;
};

/** What the consent screen shows. */
export async function consentScreen(pool: pg.Pool, publicUrl: string, userId: string, asked: Asked): Promise<Record<string, unknown>> {
  const checked = await checkAsked(pool, publicUrl, asked);
  const { rows } = await pool.query(
    "SELECT w.id, w.slug, w.name FROM members m JOIN workspaces w ON w.id = m.workspace_id WHERE m.user_id = $1 AND m.role <> 'guest' AND ($2::text IS NULL OR w.slug = $2) ORDER BY w.created_at, w.id",
    [userId, checked.slug],
  );
  return {
    client: { name: checked.client.name },
    redirectUri: checked.redirectUri,
    access: checked.asked,
    workspaces: rows,
    pinned: checked.slug,
    denyTo: returned(checked.redirectUri, { error: "access_denied", state: checked.state }),
  };
}

/** A member's yes: a code for a minute, taken once. */
export async function consent(pool: pg.Pool, publicUrl: string, userId: string, asked: Asked, workspaceId: string, access: unknown, now: number): Promise<{ redirectTo: string }> {
  const checked = await checkAsked(pool, publicUrl, asked);
  if (access !== undefined && access !== "ro" && access !== "rw") throw badRequest("access is ro or rw");
  const sight = await sightOf(pool, workspaceId, userId);
  if (sight === null) throw notFound();
  if (guest(sight)) throw new Refusal(403, "forbidden", "a guest may not connect a program");
  if (checked.slug !== null) {
    const { rows } = await pool.query("SELECT slug FROM workspaces WHERE id = $1", [workspaceId]);
    if (rows[0]?.slug !== checked.slug) throw new Refusal(400, "invalid_target", "the program asked for another workspace");
  }
  const code = random(CODE);
  await pool.query("INSERT INTO mcp_codes (hash, client_id, workspace_id, user_id, can_write, redirect_uri, challenge, resource, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)", [
    hashed(code),
    checked.client.id,
    workspaceId,
    userId,
    (access ?? checked.asked) === "rw",
    checked.redirectUri,
    checked.challenge,
    checked.resource,
    now + CODE_MS,
  ]);
  await pool.query("UPDATE mcp_clients SET used_at = $2 WHERE id = $1", [checked.client.id, now]);
  return { redirectTo: returned(checked.redirectUri, { code, state: checked.state }) };
}

/** The program named by the request, proven by its secret where it has one. */
async function clientOf(pool: pg.Pool, form: Record<string, string>, authorization: string | undefined): Promise<string> {
  let id = form["client_id"];
  let secret = form["client_secret"];
  const basic = /^Basic +([A-Za-z0-9+/=]+) *$/i.exec(authorization ?? "")?.[1];
  const bad = new OAuthError("invalid_client", "the program is not known, or its secret is wrong", 401);
  if (basic !== undefined) {
    const [user, ...rest] = Buffer.from(basic, "base64").toString("utf8").split(":");
    try {
      id = decodeURIComponent(user as string);
      secret = decodeURIComponent(rest.join(":"));
    } catch {
      throw bad;
    }
  }
  const row = id === undefined ? undefined : (await pool.query("SELECT id, secret_hash FROM mcp_clients WHERE id = $1", [clean(id)])).rows[0];
  if (row === undefined) throw bad;
  if (row.secret_hash !== null && (secret === undefined || !timingSafeEqual(Buffer.from(hashed(secret)), Buffer.from(row.secret_hash)))) throw bad;
  return row.id;
}

const scopeOf = (write: boolean): string => (write ? `${READ_SCOPE} ${WRITE_SCOPE}` : READ_SCOPE);

const answered = (access: string, refresh: string, accessUntil: number, write: boolean, now: number): Record<string, unknown> => ({
  access_token: access,
  token_type: "Bearer",
  expires_in: Math.max(0, Math.round((accessUntil - now) / 1000)),
  refresh_token: refresh,
  scope: scopeOf(write),
});

async function keepPair(db: pg.PoolClient, grantId: string, access: string, refresh: string, now: number): Promise<void> {
  await db.query("INSERT INTO mcp_tokens (hash, grant_id, kind, expires_at) VALUES ($1, $3, 'access', $4), ($2, $3, 'refresh', $5)", [
    hashed(access),
    hashed(refresh),
    grantId,
    now + ACCESS_MS,
    now + REFRESH_MS,
  ]);
}

const stillIn = async (db: pg.PoolClient | pg.Pool, workspaceId: string, userId: string): Promise<boolean> => {
  const sight = await sightOf(db, workspaceId, userId);
  return sight !== null && !guest(sight);
};

const revoke = (db: pg.PoolClient | pg.Pool, grantId: string, now: number): Promise<unknown> => db.query("UPDATE mcp_grants SET revoked_at = $2 WHERE id = $1 AND revoked_at IS NULL", [grantId, now]);

/** Leaving, removed or made a guest. */
export async function dropConsents(db: pg.PoolClient, workspaceId: string, userId: string): Promise<void> {
  await db.query("UPDATE mcp_grants SET revoked_at = $3 WHERE workspace_id = $1 AND user_id = $2 AND revoked_at IS NULL", [workspaceId, userId, Date.now()]);
  await db.query("DELETE FROM mcp_codes WHERE workspace_id = $1 AND user_id = $2", [workspaceId, userId]);
}

const invalidGrant = (why: string): OAuthError => new OAuthError("invalid_grant", why);

type Accounts = Pick<Identity, "live">;

/** Asked outside any transaction. A switched-off or deleted account loses every connection it agreed to. */
async function gone(pool: pg.Pool, accounts: Accounts, userId: string, now: number): Promise<boolean> {
  if ((await accounts.live([userId])).has(userId)) return false;
  await pool.query("UPDATE mcp_grants SET revoked_at = $2 WHERE user_id = $1 AND revoked_at IS NULL", [userId, now]);
  await pool.query("DELETE FROM mcp_codes WHERE user_id = $1", [userId]);
  return true;
}

function sameResource(held: string | null, sent: string | undefined): void {
  if (sent !== undefined && held !== null && sent.replace(/\/+$/, "") !== held.replace(/\/+$/, "")) throw new OAuthError("invalid_target", "that is not the resource the person agreed to");
}

async function exchangeCode(pool: pg.Pool, accounts: Accounts, clientId: string, form: Record<string, string>, now: number): Promise<Record<string, unknown>> {
  // Any attempt burns the code.
  const code = (await pool.query("DELETE FROM mcp_codes WHERE hash = $1 RETURNING *", [hashed(form["code"] ?? "")])).rows[0];
  if (code === undefined || Number(code.expires_at) <= now || code.client_id !== clientId) throw invalidGrant("that code is not valid");
  if (form["redirect_uri"] !== code.redirect_uri) throw invalidGrant("that is not the return address the code was made for");
  const verifier = form["code_verifier"] ?? "";
  if (!/^[\w.~-]{43,128}$/.test(verifier) || createHash("sha256").update(verifier).digest("base64url") !== code.challenge) throw invalidGrant("the code verifier does not fit");
  sameResource(code.resource, form["resource"]);
  if (await gone(pool, accounts, code.user_id, now)) throw invalidGrant("the person is no longer a member");
  return transaction(pool, async (db) => {
    if (!(await stillIn(db, code.workspace_id, code.user_id))) throw invalidGrant("the person is no longer a member");
    const id = newId("rmg");
    await db.query(
      "INSERT INTO mcp_grants (id, client_id, workspace_id, user_id, client_name, can_write, resource, created_at) SELECT $1, id, $3, $4, name, $5, $6, $7 FROM mcp_clients WHERE id = $2",
      [id, clientId, code.workspace_id, code.user_id, code.can_write, code.resource, now],
    );
    const [access, refresh] = [random(ACCESS), random(REFRESH)];
    await keepPair(db, id, access, refresh, now);
    await db.query("UPDATE mcp_clients SET used_at = $2 WHERE id = $1", [clientId, now]);
    return answered(access, refresh, now + ACCESS_MS, code.can_write, now);
  });
}

async function refreshPair(pool: pg.Pool, accounts: Accounts, clientId: string, form: Record<string, string>, now: number): Promise<Record<string, unknown>> {
  const old = form["refresh_token"] ?? "";
  const whose = (await pool.query("SELECT g.user_id FROM mcp_tokens t JOIN mcp_grants g ON g.id = t.grant_id WHERE t.hash = $1 AND t.kind = 'refresh' AND g.client_id = $2", [hashed(old), clientId])).rows[0];
  if (whose !== undefined && (await gone(pool, accounts, whose.user_id, now))) throw invalidGrant("the person is no longer a member");
  // Made from the old token, so that a lost race can be answered alike without the new ones being kept.
  const next = (prefix: string, salt: string): string => prefix + createHmac("sha256", old).update(`${prefix}${salt}`).digest("base64url");
  // A refusal that revokes is returned, not thrown, so that the revocation is kept.
  const done = await transaction(pool, async (db): Promise<Record<string, unknown> | OAuthError> => {
    const held = (await db.query("SELECT * FROM mcp_tokens WHERE hash = $1 AND kind = 'refresh' FOR UPDATE", [hashed(old)])).rows[0];
    const grant = held === undefined ? undefined : (await db.query("SELECT * FROM mcp_grants WHERE id = $1", [held.grant_id])).rows[0];
    if (grant === undefined || grant.client_id !== clientId || grant.revoked_at !== null) return invalidGrant("that refresh token is not valid");
    sameResource(grant.resource, form["resource"]);
    if (held.burnt_at !== null) {
      if (now - Number(held.burnt_at) <= RACE_MS) {
        return answered(next(ACCESS, held.salt), next(REFRESH, held.salt), Number(held.burnt_at) + ACCESS_MS, grant.can_write, now);
      }
      await revoke(db, grant.id, now);
      return invalidGrant("that refresh token was used before; the connection is ended");
    }
    if (Number(held.expires_at) <= now) return invalidGrant("that refresh token has run out");
    if (!(await stillIn(db, grant.workspace_id, grant.user_id))) {
      await revoke(db, grant.id, now);
      return invalidGrant("the person is no longer a member");
    }
    const salt = randomBytes(32).toString("base64url");
    await db.query("UPDATE mcp_tokens SET burnt_at = $2, salt = $3 WHERE hash = $1", [held.hash, now, salt]);
    const [access, refresh] = [next(ACCESS, salt), next(REFRESH, salt)];
    await keepPair(db, grant.id, access, refresh, now);
    await db.query("UPDATE mcp_clients SET used_at = $2 WHERE id = $1", [clientId, now]);
    return answered(access, refresh, now + ACCESS_MS, grant.can_write, now);
  });
  if (done instanceof OAuthError) throw done;
  return done;
}

export async function issueTokens(pool: pg.Pool, accounts: Accounts, form: Record<string, string>, authorization: string | undefined, now: number): Promise<Record<string, unknown>> {
  const kind = form["grant_type"];
  if (kind === undefined) throw new OAuthError("invalid_request", "grant_type is required");
  if (kind !== "authorization_code" && kind !== "refresh_token") throw new OAuthError("unsupported_grant_type", "authorization_code or refresh_token");
  const clientId = await clientOf(pool, form, authorization);
  return kind === "authorization_code" ? exchangeCode(pool, accounts, clientId, form, now) : refreshPair(pool, accounts, clientId, form, now);
}

/** A refresh token ends its connection; an access token only itself. Unknown ones are answered alike. */
export async function revokeToken(pool: pg.Pool, form: Record<string, string>, authorization: string | undefined, now: number): Promise<void> {
  const clientId = await clientOf(pool, form, authorization);
  const token = hashed(form["token"] ?? "");
  const held = (await pool.query("SELECT t.kind, t.grant_id FROM mcp_tokens t JOIN mcp_grants g ON g.id = t.grant_id WHERE t.hash = $1 AND g.client_id = $2", [token, clientId])).rows[0];
  if (held === undefined) return;
  if (held.kind === "refresh") await revoke(pool, held.grant_id, now);
  else await pool.query("DELETE FROM mcp_tokens WHERE hash = $1", [token]);
}

export interface Grant {
  id: string;
  userId: string;
  workspaceId: string;
  client: string;
  write: boolean;
}

const invalidToken = (): Refusal => new Refusal(401, "invalid_token", "that token is not valid");

/** The connection an access token stands for, while its person is still a member. */
export async function grantOf(pool: pg.Pool, accounts: Accounts, token: string, now: number): Promise<Grant> {
  const row = (
    await pool.query(
      "SELECT g.* FROM mcp_tokens t JOIN mcp_grants g ON g.id = t.grant_id WHERE t.hash = $1 AND t.kind = 'access' AND t.expires_at > $2 AND g.revoked_at IS NULL",
      [hashed(token), now],
    )
  ).rows[0];
  if (row === undefined || (await gone(pool, accounts, row.user_id, now))) throw invalidToken();
  if (!(await stillIn(pool, row.workspace_id, row.user_id))) {
    await revoke(pool, row.id, now);
    throw invalidToken();
  }
  if (row.used_at === null || now - Number(row.used_at) >= USED_GRAIN_MS) {
    await pool.query("UPDATE mcp_grants SET used_at = $2 WHERE id = $1", [row.id, now]);
    await pool.query("UPDATE mcp_clients SET used_at = $2 WHERE id = $1", [row.client_id, now]);
  }
  return { id: row.id, userId: row.user_id, workspaceId: row.workspace_id, client: row.client_name, write: row.can_write };
}

const CONNECTIONS =
  "SELECT g.id, g.client_name, g.can_write, g.created_at, g.used_at, g.user_id, p.name AS person, w.id AS workspace_id, w.slug, w.name AS workspace " +
  "FROM mcp_grants g JOIN workspaces w ON w.id = g.workspace_id LEFT JOIN people p ON p.id = g.user_id WHERE g.revoked_at IS NULL";

const connectionOf = (row: pg.QueryResultRow): Record<string, unknown> => ({
  id: row.id,
  client: row.client_name,
  access: row.can_write ? "rw" : "ro",
  connectedAt: Number(row.created_at),
  usedAt: row.used_at === null ? null : Number(row.used_at),
});

export async function ownConnections(pool: pg.Pool, userId: string): Promise<object[]> {
  const { rows } = await pool.query(`${CONNECTIONS} AND g.user_id = $1 ORDER BY g.created_at DESC, g.id`, [userId]);
  return rows.map((row) => ({ ...connectionOf(row), workspace: { id: row.workspace_id, slug: row.slug, name: row.workspace } }));
}

async function administered(pool: pg.Pool, workspaceId: string, userId: string): Promise<void> {
  const sight = await sightOf(pool, workspaceId, userId);
  if (sight === null) throw notFound();
  if (sight.role !== "owner" && sight.role !== "admin") throw new Refusal(403, "forbidden", "your role does not allow this");
}

export async function workspaceConnections(pool: pg.Pool, workspaceId: string, userId: string): Promise<object[]> {
  await administered(pool, workspaceId, userId);
  const { rows } = await pool.query(`${CONNECTIONS} AND g.workspace_id = $1 ORDER BY g.created_at DESC, g.id`, [workspaceId]);
  return rows.map((row) => ({ ...connectionOf(row), person: { id: row.user_id, name: row.person ?? "" } }));
}

/** By its own person, or with `workspaceId` by that workspace's owner or admin. */
export async function endConnection(pool: pg.Pool, userId: string, grantId: string, workspaceId: string | null, now: number): Promise<void> {
  if (workspaceId !== null) await administered(pool, workspaceId, userId);
  const [column, value] = workspaceId === null ? ["user_id", userId] : ["workspace_id", workspaceId];
  const done = await pool.query(`UPDATE mcp_grants SET revoked_at = $3 WHERE id = $1 AND ${column} = $2 AND revoked_at IS NULL`, [grantId, value, now]);
  if (done.rowCount === 0) throw notFound();
}

export interface Logged {
  userId: string;
  workspaceId: string | null;
  client: string;
  tool: string;
  write: boolean;
  outcome: "ok" | "error" | "denied";
  target: string | null;
  /** The words a failed or refused call was answered with. */
  reason?: string | null;
}

const REASON_MAX = 300;

export async function logCall(pool: pg.Pool, call: Logged, now: number): Promise<void> {
  await pool.query("INSERT INTO mcp_log (workspace_id, user_id, client, tool, writes, outcome, at, target, reason) VALUES ((SELECT id FROM workspaces WHERE id = $1), $2, $3, $4, $5, $6, $7, $8, $9)", [
    call.workspaceId,
    call.userId,
    call.client,
    call.tool,
    call.write,
    call.outcome,
    now,
    call.target,
    call.reason == null ? null : [...call.reason].slice(0, REASON_MAX).join(""),
  ]);
}

export interface LogAsked {
  before: number | null;
  limit: number;
  outcome: string | null;
  write: boolean | null;
  client: string | null;
}

/** Newest first. With `workspaceId`, everybody's calls in it, for its owner and admins. */
export async function readLog(pool: pg.Pool, userId: string, workspaceId: string | null, asked: LogAsked, now: number): Promise<{ entries: object[]; next: number | null; clients: string[] }> {
  if (workspaceId !== null) await administered(pool, workspaceId, userId);
  const params: unknown[] = [workspaceId ?? userId, now - LOG_MS];
  const where = [workspaceId === null ? "l.user_id = $1" : "l.workspace_id = $1", "l.at >= $2"];
  const also = (sql: string, value: unknown): void => void where.push(sql.replace("?", `$${params.push(value)}`));
  // The programs of the whole window, whatever is filtered.
  const programs = await pool.query(`SELECT DISTINCT l.client FROM mcp_log l WHERE ${where.join(" AND ")} ORDER BY 1`, [...params]);
  if (asked.before !== null) also("l.id < ?", asked.before);
  if (asked.outcome === "failed") where.push("l.outcome <> 'ok'");
  else if (asked.outcome !== null) also("l.outcome = ?", asked.outcome);
  if (asked.write !== null) also("l.writes = ?", asked.write);
  if (asked.client !== null) also("l.client = ?", clean(asked.client));
  const { rows } = await pool.query(
    `SELECT l.*, p.name AS person FROM mcp_log l LEFT JOIN people p ON p.id = l.user_id WHERE ${where.join(" AND ")} ORDER BY l.id DESC LIMIT $${params.push(asked.limit + 1)}`,
    params,
  );
  const shown = rows.slice(0, asked.limit);
  return {
    entries: shown.map((row) => ({
      id: Number(row.id),
      at: Number(row.at),
      person: { id: row.user_id, name: row.person ?? "" },
      client: row.client,
      tool: row.tool,
      write: row.writes,
      outcome: row.outcome,
      reason: row.reason,
      targetId: row.target,
      workspaceId: row.workspace_id,
    })),
    next: rows.length > asked.limit ? Number((shown.at(-1) as pg.QueryResultRow).id) : null,
    clients: programs.rows.map((row) => row.client as string),
  };
}

/** What time alone takes away. */
export async function sweepOutside(pool: pg.Pool, now: number): Promise<void> {
  await pool.query("DELETE FROM mcp_clients WHERE COALESCE(used_at, created_at) < $1", [now - UNUSED_CLIENT_MS]);
  await pool.query("DELETE FROM mcp_codes WHERE expires_at <= $1", [now]);
  await pool.query("DELETE FROM mcp_tokens WHERE expires_at <= $1", [now]);
  await pool.query("DELETE FROM mcp_log WHERE at < $1", [now - LOG_MS]);
}
