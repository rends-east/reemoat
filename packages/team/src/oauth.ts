import { createHash, randomBytes } from "node:crypto";
import { OutsideError, type Outside, type OutsideRequest } from "./outside.js";

/** Signing in to an app's server: what it says of itself, registration, tokens and revocation. */

const DISCOVERY_MS = 10_000;
const ALL_MS = 45_000;
const TOKEN_MS = 20_000;
const DOC_BYTES = 256 * 1024;
const ANSWER_BYTES = 64 * 1024;
const TOKEN_CHARS = 16_384;

type Json = Record<string, unknown>;

/** `refused` where the provider said no, so that asking again changes nothing. Its words are never kept. */
/** What a token endpoint said no to: the sign-in itself, or the client that asked. Null for anything that may pass. */
type No = "grant" | "client" | null;

export class OAuthError extends Error {
  constructor(readonly refused: No = null) {
    super("the app's sign-in did not answer as it should");
  }
}

export interface Provider {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint: string | null;
  revocationEndpoint: string | null;
  resource: string;
  scopes: string | null;
  authMethods: string[];
}

export interface Client {
  clientId: string;
  clientSecret: string | null;
  /** How the secret goes: in an `authorization` header, or in the form. */
  auth: "basic" | "post";
}

export interface Tokens {
  access: string;
  refresh: string | null;
  expiresIn: number | null;
}

const record = (value: unknown): Json | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : null);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : []);

function json(body: Buffer): Json | null {
  try {
    return record(JSON.parse(body.toString("utf8")));
  } catch {
    // Not JSON: nothing is there.
    return null;
  }
}

async function document(outside: Outside, url: string, signal: AbortSignal): Promise<Json | null> {
  try {
    const answer = await outside.send(url, { headers: { accept: "application/json" }, timeoutMs: DISCOVERY_MS, maxBytes: DOC_BYTES, redirects: 3, signal });
    return answer.status === 200 ? json(answer.body) : null;
  } catch (error) {
    if (error instanceof OutsideError) return null;
    throw error;
  }
}

async function first(outside: Outside, urls: string[], signal: AbortSignal, good: (found: Json) => boolean): Promise<Json | null> {
  for (const url of urls) {
    const found = await document(outside, url, signal);
    if (found !== null && good(found)) return found;
  }
  return null;
}

/** Where a server's own 401 says its metadata is. */
async function pointed(outside: Outside, url: string, signal: AbortSignal): Promise<string | null> {
  try {
    const answer = await outside.send(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "reemoat", version: "1" } } }),
      timeoutMs: DISCOVERY_MS,
      maxBytes: DOC_BYTES,
      signal,
      enough: () => true,
    });
    const header = answer.headers["www-authenticate"];
    return typeof header === "string" ? (/resource_metadata="([^"]{1,2000})"/.exec(header)?.[1] ?? null) : null;
  } catch (error) {
    if (error instanceof OutsideError) return null;
    throw error;
  }
}

function parsed(url: string): URL {
  try {
    return new URL(url);
  } catch {
    // An address that is none.
    throw new OAuthError();
  }
}

const trimmed = (path: string): string => path.replace(/\/+$/, "");

export async function discover(outside: Outside, serverUrl: string): Promise<Provider> {
  const signal = AbortSignal.timeout(ALL_MS);
  const at = parsed(serverUrl);
  const path = trimmed(at.pathname);
  const named = (found: Json): boolean => strings(found["authorization_servers"]).length > 0;
  const known = `${at.origin}/.well-known/oauth-protected-resource`;
  let protectedBy = await first(outside, path === "" ? [known] : [`${known}${path}`, known], signal, named);
  if (protectedBy === null) {
    const hint = await pointed(outside, serverUrl, signal);
    if (hint !== null) protectedBy = await first(outside, [hint], signal, named);
  }
  const issuer = parsed(protectedBy === null ? at.origin : (strings(protectedBy["authorization_servers"])[0] as string));
  const under = trimmed(issuer.pathname);
  const usable = (found: Json): boolean => typeof found["authorization_endpoint"] === "string" && typeof found["token_endpoint"] === "string";
  const meta = await first(
    outside,
    [...new Set([`${issuer.origin}/.well-known/oauth-authorization-server${under}`, `${issuer.origin}/.well-known/openid-configuration${under}`, `${issuer.origin}${under}/.well-known/openid-configuration`])],
    signal,
    usable,
  );
  if (meta === null) throw new OAuthError();
  const challenges = meta["code_challenge_methods_supported"];
  if (challenges !== undefined && !strings(challenges).includes("S256")) throw new OAuthError();
  const checked = async (value: unknown): Promise<string | null> => {
    if (typeof value !== "string" || value.length > 2_000) return null;
    try {
      await outside.check(value);
      return value;
    } catch (error) {
      if (error instanceof OutsideError) return null;
      throw error;
    }
  };
  const authorizationEndpoint = await checked(meta["authorization_endpoint"]);
  const tokenEndpoint = await checked(meta["token_endpoint"]);
  if (authorizationEndpoint === null || tokenEndpoint === null) throw new OAuthError();
  // A query of the server's own address may be a secret, and this one is seen by the browser.
  let resource = `${at.origin}${path}`;
  const said = protectedBy?.["resource"];
  if (typeof said === "string" && said.length <= 2_000 && parsed(said).origin === at.origin) resource = said;
  const scopes = strings(protectedBy?.["scopes_supported"]).filter((one) => /^[\x21-\x7e]+$/.test(one)).join(" ");
  return {
    authorizationEndpoint,
    tokenEndpoint,
    registrationEndpoint: await checked(meta["registration_endpoint"]),
    revocationEndpoint: await checked(meta["revocation_endpoint"]),
    resource,
    scopes: scopes === "" || scopes.length > 2_000 ? null : scopes,
    authMethods: strings(meta["token_endpoint_auth_methods_supported"]),
  };
}

const authOf = (methods: string[]): "basic" | "post" => (methods.includes("client_secret_basic") && !methods.includes("client_secret_post") ? "basic" : "post");

export const clientOf = (provider: Provider, clientId: string, clientSecret: string | null): Client => ({ clientId, clientSecret, auth: authOf(provider.authMethods) });

async function post(outside: Outside, url: string, wanted: Pick<OutsideRequest, "headers" | "body">): Promise<{ status: number; body: Json | null }> {
  try {
    const answer = await outside.send(url, { method: "POST", ...wanted, timeoutMs: TOKEN_MS, maxBytes: ANSWER_BYTES });
    return { status: answer.status, body: json(answer.body) };
  } catch (error) {
    if (error instanceof OutsideError) throw new OAuthError();
    throw error;
  }
}

export async function register(outside: Outside, provider: Provider, redirectUri: string): Promise<Client> {
  if (provider.registrationEndpoint === null) throw new OAuthError();
  const wanted = { client_name: "reemoat", redirect_uris: [redirectUri], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" };
  const { status, body } = await post(outside, provider.registrationEndpoint, { headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(wanted) });
  const id = body?.["client_id"];
  if ((status !== 200 && status !== 201) || typeof id !== "string" || id === "" || id.length > 2_000) throw new OAuthError();
  const secret = body?.["client_secret"];
  const method = body?.["token_endpoint_auth_method"];
  const auth = method === "client_secret_basic" ? "basic" : method === "client_secret_post" ? "post" : authOf(provider.authMethods);
  return { clientId: id, clientSecret: typeof secret === "string" && secret !== "" && secret.length <= 4_000 ? secret : null, auth };
}

function form(client: Client, params: Record<string, string>): { headers: Record<string, string>; body: string } {
  const sent = new URLSearchParams({ ...params, client_id: client.clientId });
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded", accept: "application/json" };
  if (client.clientSecret !== null) {
    if (client.auth === "basic") headers["authorization"] = `Basic ${Buffer.from(`${encodeURIComponent(client.clientId)}:${encodeURIComponent(client.clientSecret)}`).toString("base64")}`;
    else sent.set("client_secret", client.clientSecret);
  }
  return { headers, body: sent.toString() };
}

/** A token goes into a header, so it is printable and without spaces. */
const token = (value: unknown): string | null => (typeof value === "string" && value.length <= TOKEN_CHARS && /^[\x21-\x7e]+$/.test(value) ? value : null);

const PASSING = new Set(["temporarily_unavailable", "server_error", "slow_down"]);

function no(status: number, error: unknown): No {
  if (status !== 400 && status !== 401 && status !== 403) return null;
  if (error === "invalid_client" || error === "unauthorized_client") return "client";
  // A 403 that names no error is a firewall's or a limit's, not the sign-in's.
  if (typeof error === "string" ? PASSING.has(error) : status === 403) return null;
  return "grant";
}

export async function tokens(outside: Outside, endpoint: string, client: Client, params: Record<string, string>): Promise<Tokens> {
  const { status, body } = await post(outside, endpoint, form(client, params));
  const access = token(body?.["access_token"]);
  if (status !== 200 || access === null) throw new OAuthError(no(status, body?.["error"]));
  const lasts = Number(body?.["expires_in"]);
  return { access, refresh: token(body?.["refresh_token"]), expiresIn: Number.isFinite(lasts) && lasts > 0 ? Math.min(lasts, 10 * 365 * 24 * 60 * 60) : null };
}

export async function revoke(outside: Outside, endpoint: string, client: Client, value: string): Promise<void> {
  await post(outside, endpoint, form(client, { token: value }));
}

export function pkce(): { verifier: string; challenge: string; state: string } {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url"), state: randomBytes(32).toString("base64url") };
}

export const stateHash = (state: string): string => createHash("sha256").update(state).digest("hex");
