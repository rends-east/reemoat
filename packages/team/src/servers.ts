import type pg from "pg";
import { TEAM_SERVER_NAME, type TeamClaimedServer } from "@reemoat/protocol";
import { authorOf, type Actor } from "./actor.js";
import { accountChanged, dropServerApps } from "./appdrop.js";
import { usableAccount } from "./connects.js";
import { accept, acceptByEdit, addLink, agentRow, linksChanged, linkState, manage, touched, unlinkAll, type LinkState, type Managed } from "./consent.js";
import { transaction } from "./db.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { Outside, OutsideError } from "./outside.js";
import { badRequest, newId, notFound, Refusal } from "./refusal.js";
import { guest, need, requireSight, type Sight } from "./sight.js";
import type { Vault } from "./secrets.js";

/** The tool servers of a workspace and of its agents, what each agent is given, and what a run of it gets. */

const AGENT_SERVERS_MAX = 10;
const LIBRARY_MAX = 500;
const COMMAND_MAX = 1_000;
const ARGS_MAX = 100;
const VALUES_BYTES = 32 * 1024;
const ENV_MAX = 64;
const HEADERS_MAX = 20;
const URL_MAX = 2_000;
/** What makes a program run code of somebody's choosing whatever its command line says; a value is never shown to who accepts. */
const LOADERS =
  /^(LD_|DYLD_|NPM_|PNPM_|COREPACK_|PIP_|UV_|YARN_|BUN_|DENO_|GEM_|BUNDLE_|GIT_|SSL_CERT_|CARGO_|RUSTUP_|CGO_|DOCKER_|COMPOSE_|CONDA_|MAMBA_|POETRY_|COMPOSER_|NUGET_|DOTNET_|ELECTRON_|XDG_(CONFIG|DATA|CACHE)_|PYTHON(?!UNBUFFERED$|DONTWRITEBYTECODE$|IOENCODING$|UTF8$)|(PATH|HOME|SHELL|NODE_PATH|NODE_OPTIONS|NODE_EXTRA_CA_CERTS|NODE_TLS_REJECT_UNAUTHORIZED|BASH_ENV|ENV|ZDOTDIR|PROMPT_COMMAND|SHELLOPTS|BASHOPTS|PERL5OPT|PERL5LIB|RUBYOPT|RUBYLIB|JAVA_TOOL_OPTIONS|_JAVA_OPTIONS|JDK_JAVA_OPTIONS|CLASSPATH|MAVEN_OPTS|GRADLE_OPTS|GOFLAGS|GOPROXY|GONOPROXY|GONOSUMDB|GONOSUMCHECK|GOSUMDB|GOPRIVATE|GOINSECURE|GOTOOLCHAIN|GOENV|GOPATH|GOBIN|GOROOT|GOCACHE|GOMODCACHE|CC|CXX|RUSTC|RUSTC_WRAPPER|RUSTC_WORKSPACE_WRAPPER|RUSTFLAGS|RUSTDOC|RUSTDOCFLAGS|OPENSSL_CONF|OPENSSL_MODULES|GCONV_PATH|GLIBC_TUNABLES|KUBECONFIG|PHPRC|PHP_INI_SCAN_DIR|SSH_ASKPASS|BROWSER|EDITOR|VISUAL|PAGER|CURL_CA_BUNDLE|REQUESTS_CA_BUNDLE|COMSPEC|PATHEXT|PSMODULEPATH|USERPROFILE|APPDATA|LOCALAPPDATA)$|(HTTP|HTTPS|ALL|NO|FTP|WS|WSS)_PROXY$)/i;
const HELD_HEADERS = /^(host|connection|content-length|content-type|accept|transfer-encoding|upgrade|te|trailer|keep-alive|expect|mcp-session-id|mcp-protocol-version|proxy-.*)$/i;

export interface ServerFields {
  name?: string;
  kind?: "command" | "remote" | "app";
  clientId?: string;
  clientSecret?: string;
  scope?: "personal" | "team";
  level?: "read" | "write";
  agentId?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
}

export interface Servers {
  pool: pg.Pool;
  feed: Feed;
  vault: Vault;
  outside: Outside;
}

/** Nothing of what was sent is in what this throws. */
export function serverFields(wanted: Record<string, unknown>): ServerFields {
  const out: ServerFields = {};
  const text = (value: unknown, what: string, max: number, min = 1): string => {
    if (typeof value !== "string" || value.length < min || value.length > max || value.includes("\u0000")) throw badRequest(`${what} must be a string of ${min} to ${max} characters`);
    return value;
  };
  const record = (value: unknown, what: string, most: number, name: RegExp): Record<string, string> => {
    const bad = (): Refusal => badRequest(`${what} must be at most ${most} names and their string values, 32 KiB in all`);
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw bad();
    const entries = Object.entries(value);
    if (entries.length > most || !entries.every(([key, held]) => name.test(key) && typeof held === "string" && !held.includes("\u0000"))) throw bad();
    if (Buffer.byteLength(JSON.stringify(value)) > VALUES_BYTES) throw bad();
    return Object.fromEntries(entries) as Record<string, string>;
  };
  if (wanted["name"] !== undefined) {
    const name = wanted["name"];
    if (typeof name !== "string" || !TEAM_SERVER_NAME.test(name) || name.toLowerCase() === "reemoat") throw badRequest("name must be 1 to 40 letters, digits, `-` or `_`, and not `reemoat`");
    out.name = name;
  }
  if (wanted["kind"] !== undefined) {
    if (wanted["kind"] !== "command" && wanted["kind"] !== "remote" && wanted["kind"] !== "app") throw badRequest("kind must be command, remote or app");
    out.kind = wanted["kind"];
  }
  if (wanted["clientId"] !== undefined) out.clientId = text(wanted["clientId"], "clientId", 500);
  if (wanted["clientSecret"] !== undefined) out.clientSecret = text(wanted["clientSecret"], "clientSecret", 2_000);
  if (wanted["agentId"] !== undefined && wanted["agentId"] !== null) {
    if (typeof wanted["agentId"] !== "string" || !/^\w{1,100}$/.test(wanted["agentId"])) throw notFound();
    out.agentId = wanted["agentId"];
  }
  if (wanted["command"] !== undefined) out.command = text(wanted["command"], "command", COMMAND_MAX);
  if (wanted["args"] !== undefined) {
    const args = wanted["args"];
    if (!Array.isArray(args) || args.length > ARGS_MAX) throw badRequest(`args must be at most ${ARGS_MAX} strings`);
    out.args = args.map((one) => text(one, "an argument", VALUES_BYTES, 0));
    if (Buffer.byteLength(JSON.stringify(out.args)) > VALUES_BYTES) throw badRequest("args are at most 32 KiB in all");
  }
  if (wanted["env"] !== undefined) {
    out.env = record(wanted["env"], "env", ENV_MAX, /^[A-Za-z_]\w{0,127}$/);
    if (Object.keys(out.env).some((key) => LOADERS.test(key) || key.startsWith("REEMOAT_"))) throw badRequest("env may not set what makes a program load or fetch other code, nor anything of reemoat's: put such things in the arguments, where they are seen");
  }
  if (wanted["url"] !== undefined) out.url = text(wanted["url"], "url", URL_MAX);
  if (wanted["headers"] !== undefined) {
    out.headers = record(wanted["headers"], "headers", HEADERS_MAX, /^[!#$%&'*+.^`|~\w-]{1,100}$/);
    if (Object.entries(out.headers).some(([key, held]) => HELD_HEADERS.test(key) || !/^[\t\x20-\x7e]*$/.test(held))) throw badRequest("a header is one a request may carry, with a value of printable characters");
  }
  return out;
}

const staff = (sight: Sight): boolean => sight.role === "owner" || sight.role === "admin";
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const nameTaken = (): Refusal => new Refusal(409, "name_taken", "another server here has that name");
const tooMany = (what: string): Refusal => new Refusal(409, "too_many_servers", what);
const forbidden = (message = "your role does not allow this"): Refusal => new Refusal(403, "forbidden", message);
const sorted = (held: Record<string, string>): [string, string][] => Object.entries(held).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/** Null where the sealed value cannot be opened; `none` where there is none. */
export function opened<T>(vault: Vault, row: pg.QueryResultRow, field: "env" | "url" | "headers", none: T): T | null {
  if (row[field] === null) return none;
  try {
    return vault.open(row.workspace_id, row.id, `server_${field}`, row[field]) as T;
  } catch {
    // Unopenable is all there is to know of it.
    return null;
  }
}

function shownUrl(vault: Vault, row: pg.QueryResultRow): string | null {
  const url = opened<string | null>(vault, row, "url", null);
  if (url === null) return null;
  const read = new URL(url);
  read.search = "";
  read.hash = "";
  return read.toString();
}

/** `full` for who may edit it, and for an owner asked to accept it. No value of env or header is ever in here. */
function serverOf(vault: Vault, row: pg.QueryResultRow, full: boolean): object {
  const brief = { id: row.id, name: row.name, kind: row.kind, agentId: row.agent_id, content: row.content, agents: row.agents };
  if (!full) return brief;
  if (row.kind === "command") return { ...brief, command: row.command, args: row.args, envKeys: row.env_keys };
  if (row.kind === "app") return { ...brief, url: shownUrl(vault, row), clientId: row.client_id, clientSecretSet: row.client_secret !== null };
  return { ...brief, url: shownUrl(vault, row), headerKeys: row.header_keys };
}

const SERVERS = "SELECT s.*, (SELECT count(*)::int FROM agent_servers l WHERE l.server_id = s.id) AS agents FROM servers s";

async function serverRow(db: pg.PoolClient, workspaceId: string, serverId: string): Promise<pg.QueryResultRow> {
  const row = (await db.query(`${SERVERS} WHERE s.id = $1 AND s.workspace_id = $2`, [serverId, workspaceId])).rows[0];
  if (row === undefined) throw notFound();
  return row;
}

/** The library is the owner's and admins' to write; an agent's own is its managers'. */
async function mayWrite(db: pg.PoolClient, sight: Sight, userId: string, agentId: string | null): Promise<{ ownerId: string } | null> {
  if (guest(sight)) throw forbidden();
  if (agentId === null) {
    need(sight, "owner", "admin");
    return null;
  }
  const agent = await agentRow(db, sight, agentId);
  if (agent.ownerId !== userId && !staff(sight)) throw forbidden();
  return agent;
}

const read = <T>(pool: pg.Pool, work: (db: pg.PoolClient) => Promise<T>): Promise<T> => transaction(pool, work, "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");

export function listServers(servers: Servers, workspaceId: string, actor: Actor, agentId: string | null): Promise<object[]> {
  return read(servers.pool, async (db) => {
    const sight = await requireSight(db, workspaceId, actor.userId);
    if (guest(sight)) throw forbidden();
    if (agentId !== null) await mayWrite(db, sight, actor.userId, agentId);
    const { rows } = await db.query(`${SERVERS} WHERE s.workspace_id = $1 AND s.agent_id IS NOT DISTINCT FROM $2 ORDER BY lower(s.name), s.id`, [workspaceId, agentId]);
    const asked = new Set(
      (await db.query("SELECT l.server_id FROM agent_servers l JOIN agents a ON a.id = l.agent_id JOIN machines h ON h.id = a.machine_id WHERE l.workspace_id = $1 AND h.owner_id = $2", [workspaceId, actor.userId])).rows.map(
        (row) => row.server_id as string,
      ),
    );
    return rows.map((row) => serverOf(servers.vault, row, agentId !== null || staff(sight) || asked.has(row.id)));
  });
}

/** Who has a server, for whoever may see the library. */
export function serverAgents(servers: Servers, workspaceId: string, actor: Actor, serverId: string): Promise<string[]> {
  return read(servers.pool, async (db) => {
    const sight = await requireSight(db, workspaceId, actor.userId);
    if (guest(sight)) throw forbidden();
    const server = await serverRow(db, workspaceId, serverId);
    if (server.agent_id !== null) await mayWrite(db, sight, actor.userId, server.agent_id);
    const { rows } = await db.query("SELECT l.agent_id FROM agent_servers l JOIN agents a ON a.id = l.agent_id WHERE l.server_id = $1 ORDER BY lower(a.name), a.id", [serverId]);
    return rows.map((row) => row.agent_id as string);
  });
}

async function checkAddress(servers: Servers, url: string): Promise<void> {
  try {
    await servers.outside.check(url);
  } catch (error) {
    if (error instanceof OutsideError) throw new Refusal(422, "address_not_allowed", "that is not a public https address that can be reached");
    throw error;
  }
}

/** Which fields of what was sent are not of this kind. */
function foreign(kind: string, wanted: ServerFields): boolean {
  const own: Record<string, (keyof ServerFields)[]> = { command: ["command", "args", "env"], remote: ["url", "headers"], app: ["url", "clientId", "clientSecret"] };
  const all = Object.values(own).flat();
  return all.some((key) => wanted[key] !== undefined && !own[kind]!.includes(key));
}

const SHAPES = "a command server has command, args and env; a remote one url and headers; an app url, clientId and clientSecret";

function requireKey(vault: Vault, wanted: ServerFields, kind: string): void {
  if (kind === "app" && !vault.keyed) throw new Refusal(403, "apps_not_configured", "this server has no key to keep an app's tokens under");
  const values = wanted.url !== undefined || Object.keys(wanted.env ?? {}).length > 0 || Object.keys(wanted.headers ?? {}).length > 0;
  if (values && !vault.keyed) throw new Refusal(409, "secrets_not_configured", "this server has no key to keep secrets under");
}

async function requireName(db: pg.PoolClient, workspaceId: string, agentId: string | null, name: string, but = ""): Promise<void> {
  const taken = await db.query("SELECT 1 FROM servers WHERE workspace_id = $1 AND agent_id IS NOT DISTINCT FROM $2 AND lower(name) = lower($3) AND id <> $4", [workspaceId, agentId, name, but]);
  if (taken.rowCount !== 0) throw nameTaken();
}

async function linkCount(db: pg.PoolClient, agentId: string): Promise<number> {
  return (await db.query("SELECT count(*)::int AS n FROM agent_servers WHERE agent_id = $1", [agentId])).rows[0].n as number;
}

const announce = (unit: Unit, workspaceId: string, kind: "server.changed" | "server.deleted", serverId: string): Promise<void> =>
  unit.emit(workspaceId, kind, { id: serverId }, { staff: true });

export async function createServer(servers: Servers, workspaceId: string, actor: Actor, wanted: ServerFields): Promise<object> {
  const agentId = wanted.agentId ?? null;
  await read(servers.pool, async (db) => mayWrite(db, await requireSight(db, workspaceId, actor.userId), actor.userId, agentId));
  const { name, kind } = wanted;
  if (name === undefined || kind === undefined) throw badRequest("a server has a name and a kind");
  if (foreign(kind, wanted)) throw badRequest(SHAPES);
  if (kind === "app" && agentId !== null) throw badRequest("an app is the workspace's, not one agent's");
  if ((kind === "command" ? wanted.command : wanted.url) === undefined) throw badRequest(`a ${kind} server needs its ${kind === "command" ? "command" : "url"}`);
  if (wanted.clientSecret !== undefined && wanted.clientId === undefined) throw badRequest("a client secret goes with its clientId");
  requireKey(servers.vault, wanted, kind);
  if (wanted.url !== undefined) await checkAddress(servers, wanted.url);
  const env = wanted.env ?? {};
  const headers = wanted.headers ?? {};
  return servers.feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, actor.userId);
    const agent = await mayWrite(unit.db, sight, actor.userId, agentId);
    await requireName(unit.db, workspaceId, agentId, name);
    if (agentId === null) {
      const n = (await unit.db.query("SELECT count(*)::int AS n FROM servers WHERE workspace_id = $1 AND agent_id IS NULL", [workspaceId])).rows[0].n as number;
      if (n >= LIBRARY_MAX) throw tooMany(`a workspace holds at most ${LIBRARY_MAX} servers`);
    } else if ((await linkCount(unit.db, agentId)) >= AGENT_SERVERS_MAX) throw tooMany(`an agent has at most ${AGENT_SERVERS_MAX} servers`);
    const id = newId("srv");
    const now = Date.now();
    const seal = (field: "env" | "url" | "headers", value: unknown): string => servers.vault.seal(workspaceId, id, `server_${field}`, value);
    await unit.db.query(
      "INSERT INTO servers (id, workspace_id, agent_id, name, kind, command, args, env, env_keys, url, headers, header_keys, created_by, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $14)",
      [
        id,
        workspaceId,
        agentId,
        name,
        kind,
        wanted.command ?? null,
        kind === "command" ? JSON.stringify(wanted.args ?? []) : null,
        Object.keys(env).length === 0 ? null : seal("env", env),
        Object.keys(env).sort(),
        wanted.url === undefined ? null : seal("url", wanted.url),
        Object.keys(headers).length === 0 ? null : seal("headers", headers),
        Object.keys(headers).sort(),
        actor.userId,
        now,
      ],
    );
    if (agent !== null) {
      const held: Managed = { unit, sight, ownerId: agent.ownerId, owner: agent.ownerId === actor.userId };
      await addLink(held, "server", agentId!, id, 1);
      await linksChanged(held, actor, agentId!, !held.owner);
    }
    if (wanted.clientId !== undefined) {
      const secret = wanted.clientSecret === undefined ? null : servers.vault.seal(workspaceId, id, "app_secret", wanted.clientSecret);
      await unit.db.query("UPDATE servers SET client_id = $2, client_secret = $3 WHERE id = $1", [id, wanted.clientId, secret]);
    }
    await announce(unit, workspaceId, "server.changed", id);
    return serverOf(servers.vault, await serverRow(unit.db, workspaceId, id), true);
  });
}

export async function changeServer(servers: Servers, workspaceId: string, actor: Actor, serverId: string, wanted: ServerFields): Promise<object> {
  const kind = await read(servers.pool, async (db) => {
    const sight = await requireSight(db, workspaceId, actor.userId);
    if (guest(sight)) throw forbidden();
    const row = await serverRow(db, workspaceId, serverId);
    await mayWrite(db, sight, actor.userId, row.agent_id);
    if (foreign(row.kind, wanted) || (wanted.kind !== undefined && wanted.kind !== row.kind) || wanted.agentId !== undefined) throw badRequest(`a server's kind and owner stay; ${SHAPES}`);
    return row.kind as string;
  });
  requireKey(servers.vault, wanted, kind);
  if (wanted.url !== undefined) await checkAddress(servers, wanted.url);
  return servers.feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, actor.userId);
    if (guest(sight)) throw forbidden();
    const row = await serverRow(unit.db, workspaceId, serverId);
    await mayWrite(unit.db, sight, actor.userId, row.agent_id);
    const { vault } = servers;
    const seal = (field: "env" | "url" | "headers", value: unknown): string => vault.seal(workspaceId, serverId, `server_${field}`, value);
    const set = new Map<string, unknown>();
    let changed = false;
    if (wanted.name !== undefined && wanted.name !== row.name) {
      await requireName(unit.db, workspaceId, row.agent_id, wanted.name, serverId);
      set.set("name", wanted.name);
    }
    if (wanted.command !== undefined && wanted.command !== row.command) set.set("command", wanted.command);
    if (wanted.args !== undefined && !same(wanted.args, row.args)) set.set("args", JSON.stringify(wanted.args));
    changed = set.has("command") || set.has("args");
    let headers = wanted.headers;
    if (wanted.url !== undefined) {
      const held = opened<string | null>(vault, row, "url", null);
      if (held !== wanted.url) {
        set.set("url", seal("url", wanted.url));
        changed = true;
        // What was sent to one host is not sent to another.
        if (held === null || new URL(held).host !== new URL(wanted.url).host) {
          headers ??= {};
          if (row.kind === "app" && wanted.clientSecret === undefined && row.client_secret !== null) set.set("client_secret", null);
        }
        if (row.kind === "app") {
          await dropServerApps(unit, workspaceId, serverId);
          const ended = await unit.db.query("UPDATE app_accounts SET state = 'expired', sealed = NULL WHERE server_id = $1 AND state = 'active' RETURNING user_id", [serverId]);
          for (const one of ended.rows) await accountChanged(unit, workspaceId, serverId, one.user_id);
        }
      }
    }
    if (wanted.clientId !== undefined && wanted.clientId !== row.client_id) {
      set.set("client_id", wanted.clientId);
      // A secret belongs to the client it was given for.
      if (wanted.clientSecret === undefined && row.client_secret !== null) set.set("client_secret", null);
      changed = true;
    }
    if (wanted.clientSecret !== undefined) {
      if ((wanted.clientId ?? row.client_id) === null) throw badRequest("a client secret goes with its clientId");
      let held: unknown = null;
      try {
        held = row.client_secret === null ? null : vault.open(workspaceId, serverId, "app_secret", row.client_secret);
      } catch {
        // Unopenable: what was sent replaces it.
      }
      if (held !== wanted.clientSecret) {
        set.set("client_secret", vault.seal(workspaceId, serverId, "app_secret", wanted.clientSecret));
        changed = true;
      }
    }
    for (const [field, next, keys] of [["env", wanted.env, "env_keys"], ["headers", headers, "header_keys"]] as const) {
      if (next === undefined || row.kind === "app") continue;
      const held = opened<Record<string, string>>(vault, row, field, {});
      if (held !== null && same(sorted(held), sorted(next))) continue;
      set.set(field, Object.keys(next).length === 0 ? null : seal(field, next));
      set.set(keys, Object.keys(next).sort());
      changed = true;
    }
    if (set.size > 0) {
      set.set("updated_at", Date.now());
      const columns = [...set.keys()];
      const after = (
        await unit.db.query(`UPDATE servers SET ${columns.map((column, i) => `${column} = $${i + 2}`).join(", ")}${changed ? ", content = content + 1" : ""} WHERE id = $1 RETURNING content`, [serverId, ...set.values()])
      ).rows[0].content as number;
      if (changed) {
        const whole =
          row.kind === "command"
            ? wanted.command !== undefined && wanted.args !== undefined && (wanted.env !== undefined || row.env === null)
            : wanted.url !== undefined && (row.kind === "app" || wanted.headers !== undefined || row.headers === null);
        await acceptByEdit(unit, "server", serverId, actor.userId, row.content, after, whole);
        await touched(unit, workspaceId, "server", serverId, authorOf(actor), true);
      }
      await announce(unit, workspaceId, "server.changed", serverId);
    }
    return serverOf(vault, await serverRow(unit.db, workspaceId, serverId), true);
  });
}

export function deleteServer(servers: Servers, workspaceId: string, actor: Actor, serverId: string): Promise<void> {
  return servers.feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, actor.userId);
    if (guest(sight)) throw forbidden();
    const row = await serverRow(unit.db, workspaceId, serverId);
    await mayWrite(unit.db, sight, actor.userId, row.agent_id);
    await dropServerApps(unit, workspaceId, serverId);
    await unlinkAll(unit, workspaceId, "server", serverId, authorOf(actor), () => unit.db.query("DELETE FROM servers WHERE id = $1", [serverId]));
    await announce(unit, workspaceId, "server.deleted", serverId);
  });
}

export interface ServerLink {
  agentId: string;
  serverId: string;
  name: string;
  enabled: boolean;
  state: LinkState;
  content: number;
  accepted: number | null;
  /** Of an app alone. */
  scope?: "personal" | "team";
  level?: "read" | "write";
}

const LINKS = "SELECT l.*, s.name, s.kind, s.content FROM agent_servers l JOIN servers s ON s.id = l.server_id WHERE l.agent_id = $1";

const linkOf = (row: pg.QueryResultRow, ownerId: string): ServerLink => ({
  agentId: row.agent_id,
  serverId: row.server_id,
  name: row.name,
  enabled: row.enabled,
  state: linkState(row, ownerId),
  content: row.content,
  accepted: row.accepted_by === ownerId ? row.accepted : null,
  ...(row.kind === "app" ? { scope: row.scope ?? "personal", level: row.level ?? "write" } : {}),
});

export function agentServers(servers: Servers, workspaceId: string, actor: Actor, agentId: string): Promise<ServerLink[]> {
  return read(servers.pool, async (db) => {
    const sight = await requireSight(db, workspaceId, actor.userId);
    const { ownerId } = await agentRow(db, sight, agentId);
    return (await db.query(`${LINKS} ORDER BY lower(s.name), s.id`, [agentId])).rows.map((row) => linkOf(row, ownerId));
  });
}

async function linkRow(db: pg.PoolClient, agentId: string, serverId: string): Promise<pg.QueryResultRow | undefined> {
  return (await db.query(`${LINKS} AND l.server_id = $2`, [agentId, serverId])).rows[0];
}

/** Gives the server to the agent, or switches the one it has. */
export function putServer(servers: Servers, workspaceId: string, actor: Actor, agentId: string, serverId: string, wanted: Pick<ServerFields, "scope" | "level"> & { enabled?: boolean | undefined }): Promise<ServerLink> {
  const { enabled, scope, level } = wanted;
  return manage(servers.feed, workspaceId, actor, agentId, async (held) => {
    const { db } = held.unit;
    const server = await serverRow(db, workspaceId, serverId);
    if (server.agent_id !== null && server.agent_id !== agentId) throw notFound();
    const before = await linkRow(db, agentId, serverId);
    if (server.kind !== "app" && (scope !== undefined || level !== undefined)) throw badRequest("scope and level are set for an app alone");
    const wide = scope ?? before?.scope ?? "personal";
    if (server.kind === "app" && (wide === "team" || before?.scope === "team") && !staff(held.sight)) {
      throw forbidden("only the workspace's owner or an admin gives, changes or takes an account for all");
    }
    if (before === undefined) {
      // Its values would go to that machine: the workspace's owner or an admin says whether they may.
      if (server.agent_id === null && server.kind === "command" && server.env !== null && !staff(held.sight)) {
        throw forbidden("only the workspace's owner or an admin may give a server that holds secrets to run");
      }
      if ((await linkCount(db, agentId)) >= AGENT_SERVERS_MAX) throw tooMany(`an agent has at most ${AGENT_SERVERS_MAX} servers`);
      await addLink(held, "server", agentId, serverId, server.content);
    }
    const moved = enabled !== undefined && enabled !== (before?.enabled ?? true);
    if (moved) await db.query("UPDATE agent_servers SET enabled = $3 WHERE agent_id = $1 AND server_id = $2", [agentId, serverId, enabled]);
    const wasScope = before?.scope ?? "personal";
    const wasLevel = before?.level ?? "write";
    const reaches = server.kind === "app" && (wide !== wasScope || (level ?? wasLevel) !== wasLevel);
    if (server.kind === "app") await db.query("UPDATE agent_servers SET scope = $3, level = $4 WHERE agent_id = $1 AND server_id = $2", [agentId, serverId, wide, level ?? wasLevel]);
    // Another's account, or more of it, is asked of the machine's owner again.
    if (before !== undefined && reaches && !held.owner && (wide !== wasScope || level === "write")) {
      await db.query("UPDATE agent_servers SET accepted = NULL, accepted_by = NULL WHERE agent_id = $1 AND server_id = $2", [agentId, serverId]);
    }
    const row = (await linkRow(db, agentId, serverId))!;
    if (before === undefined || moved || reaches) await linksChanged(held, actor, agentId, ["pending", "changed"].includes(linkState(row, held.ownerId)));
    return linkOf(row, held.ownerId);
  });
}

export function acceptServer(servers: Servers, workspaceId: string, actor: Actor, agentId: string, serverId: string, content: number): Promise<ServerLink> {
  return manage(servers.feed, workspaceId, actor, agentId, async (held) => {
    const before = await linkRow(held.unit.db, agentId, serverId);
    if (before === undefined) throw notFound();
    await accept(held, "server", agentId, serverId, content, before.content);
    await linksChanged(held, actor, agentId, false);
    return linkOf((await linkRow(held.unit.db, agentId, serverId))!, held.ownerId);
  });
}

export function takeServer(servers: Servers, workspaceId: string, actor: Actor, agentId: string, serverId: string): Promise<void> {
  return manage(servers.feed, workspaceId, actor, agentId, async (held) => {
    if ((await linkRow(held.unit.db, agentId, serverId))?.scope === "team" && !staff(held.sight)) throw forbidden("only the workspace's owner or an admin takes an account for all");
    const gone = await held.unit.db.query("DELETE FROM agent_servers WHERE agent_id = $1 AND server_id = $2", [agentId, serverId]);
    if (gone.rowCount !== 0) await linksChanged(held, actor, agentId, false);
  });
}

/** The servers a run of this claim is given: the accepted ones, an agent's own before a library one of its name. */
export async function claimedServers(db: pg.PoolClient, run: pg.QueryResultRow, vault: Vault): Promise<{ servers: TeamClaimedServer[]; notes: string } | { code: string; message: string }> {
  const { rows } = await db.query(
    "SELECT s.*, l.enabled, l.accepted, l.accepted_by, l.scope FROM agent_servers l JOIN servers s ON s.id = l.server_id WHERE l.agent_id = $1 AND s.workspace_id = $2 ORDER BY s.agent_id NULLS LAST, lower(s.name), s.id",
    [run.agent_id, run.workspace_id],
  );
  const found = new Map<string, TeamClaimedServer>();
  const notes: string[] = [];
  for (const row of rows) {
    const name = (row.name as string).toLowerCase();
    if (linkState(row, run.owner_id) !== "active" || found.has(name)) continue;
    const env = opened<Record<string, string>>(vault, row, "env", {});
    const unreadable = env === null || opened(vault, row, "url", "") === null || opened(vault, row, "headers", {}) === null;
    if (unreadable) return { code: "secret_unreadable", message: "the server cannot open a stored secret of one of this agent's tool servers" };
    // An app with no account lists no tools, so the agent is told how to ask for one.
    if (row.kind === "app" && (await usableAccount(db, { serverId: row.id, scope: row.scope ?? "personal", initiator: run.started_by, agentId: run.agent_id, ownerId: run.owner_id })) === null) {
      notes.push(`The app "${row.name}" is not connected, so it has no tools yet. If you need it, call team_connect_request with serverId ${row.id} and end your turn.`);
    }
    found.set(name, row.kind === "command" ? { id: row.id, name: row.name, kind: "command", command: row.command, args: row.args, env } : { id: row.id, name: row.name, kind: "remote" });
  }
  return { servers: [...found.values()], notes: notes.join("\n") };
}
