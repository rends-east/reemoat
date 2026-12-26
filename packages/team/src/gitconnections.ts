import { randomBytes } from "node:crypto";
import type pg from "pg";
import { actorSight, type Actor } from "./actor.js";
import { transaction } from "./db.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { ask, fields, GitFailure, word } from "./gitapi.js";
import type { GitApp } from "./gitapp.js";
import type { GitOutside } from "./gitoutside.js";
import { pullsChanged } from "./gitpulls.js";
import { repoOf } from "./gitrepos.js";
import { hostOf, instanceOf, isServer, whoAmI, type ServerKind } from "./gitservers.js";
import type { Tell } from "./members.js";
import { badRequest, clean, newId, notFound, Refusal } from "./refusal.js";
import { need, requireSight } from "./sight.js";
import type { Vault } from "./secrets.js";

/** A workspace's keys to Git servers: what is held of them, and which repositories they watch. */

const PER_WORKSPACE = 10;
const TRIES = 10;
const MINUTE_MS = 60_000;
export const WATCHED_MAX = 100;
const TOKEN_MAX = 1_000;
const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";

export interface GitAddresses {
  apiUrl: string;
  webUrl: string;
}

/** What every part that speaks to a Git server is given. */
export interface Git extends GitAddresses {
  /** The host pull requests of `webUrl` are kept under. */
  host: string;
  pool: pg.Pool;
  feed: Feed;
  vault: Vault;
  app: GitApp;
  outside: GitOutside;
  tell: Tell;
  onWarning: (message: string) => void;
}

/** The operator's word, taken as it is; an empty one is the public service. */
export function gitAddresses(api: string | null | undefined, web: string | null | undefined): GitAddresses {
  const read = (value: string | null | undefined, otherwise: string): string => new URL(value || otherwise).href.replace(/\/+$/, "");
  return { apiUrl: read(api, "https://api.github.com"), webUrl: read(web, "https://github.com") };
}

export const gitContext = (addresses: GitAddresses, more: Omit<Git, "apiUrl" | "webUrl" | "host">): Git => ({ ...more, ...addresses, host: new URL(addresses.webUrl).hostname.toLowerCase() });

/** Null where what is stored cannot be opened. */
export function openSecret(git: Git, row: pg.QueryResultRow, field: "git_token" | "git_hook"): string | null {
  try {
    return String(git.vault.open(row.workspace_id, row.id, field, field === "git_token" ? row.token : row.hook));
  } catch {
    // Unopenable is all there is to know of it.
    return null;
  }
}

export const openToken = (git: Git, row: pg.QueryResultRow): string | null => openSecret(git, row, "git_token");

/** What its token may read: the workspace's own list and its open pull requests, never a project's resources, which any member adds. */
export async function watched(db: pg.PoolClient | pg.Pool, connection: pg.QueryResultRow, host: string): Promise<{ repos: string[]; more: boolean }> {
  const listed = await db.query(
    "SELECT r.value->>'url' AS url FROM workspaces w, json_array_elements(w.repos) r WHERE w.id = $1",
    [connection.workspace_id],
  );
  const kept = await db.query("SELECT DISTINCT repo_key FROM pulls WHERE workspace_id = $1 AND via = $2 AND state IN ('open', 'draft') ORDER BY repo_key", [connection.workspace_id, connection.id]);
  const repos = new Set<string>();
  for (const row of listed.rows) {
    const named = repoOf(row.url);
    if (named !== null && named.host === host) repos.add(named.repo);
  }
  for (const row of kept.rows) repos.add(row.repo_key);
  return { repos: [...repos].slice(0, WATCHED_MAX), more: repos.size > WATCHED_MAX };
}

async function viewOf(db: pg.PoolClient, git: Git, row: pg.QueryResultRow): Promise<Record<string, unknown>> {
  const time = (value: unknown): number | null => (value === null ? null : Number(value));
  const unreadable = openSecret(git, row, "git_token") === null || openSecret(git, row, "git_hook") === null;
  const repo = (await db.query("SELECT problem FROM git_repos WHERE connection_id = $1 AND problem IS NOT NULL ORDER BY repo LIMIT 1", [row.id])).rows[0]?.problem ?? null;
  return {
    id: row.id,
    provider: row.provider,
    instanceUrl: row.instance_url,
    account: row.account,
    webhookPath: `/team/v1/git/hooks/${row.id}`,
    createdAt: Number(row.created_at),
    lastDeliveryAt: time(row.last_delivery_at),
    lastPolledAt: time(row.last_polled_at),
    problem: unreadable ? "secret_unreadable" : (row.problem ?? (row.too_many ? "too_many_repos" : repo)),
  };
}

export async function listConnections(git: Git, workspaceId: string, actor: Actor): Promise<Record<string, unknown>> {
  return transaction(
    git.pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      need(sight, "owner", "admin", "member");
      const { rows } = await db.query("SELECT * FROM git_connections WHERE workspace_id = $1 ORDER BY created_at, id", [workspaceId]);
      const connections: unknown[] = [];
      for (const row of rows) connections.push(await viewOf(db, git, row));
      return { connections, configured: git.vault.keyed, canManage: actor.run === null && (sight.role === "owner" || sight.role === "admin") };
    },
    reading,
  );
}

export const gitChanged = (unit: Unit, workspaceId: string): Promise<void> => unit.emit(workspaceId, "git.changed", {}, { staff: true });

/** Counts in memory the tries at a key, by workspace. */
export class Tries {
  private readonly held = new Map<string, number[]>();

  private constructor(private readonly now: () => number) {}

  static create(now: () => number): Tries {
    return new Tries(now);
  }

  admit(key: string): boolean {
    const recent = (this.held.get(key) ?? []).filter((at) => at > this.now() - MINUTE_MS);
    this.held.set(key, recent);
    if (recent.length >= TRIES) return false;
    recent.push(this.now());
    return true;
  }
}

const newSecret = (): string => randomBytes(32).toString("base64url");

/** A live "who am I" at the address given; what it refuses or cannot answer is said in words of our own. */
async function accountAt(git: Git, provider: ServerKind | "github", instanceUrl: string, token: string): Promise<string> {
  try {
    if (provider !== "github") return await whoAmI(git.outside, provider, instanceUrl, token);
    const account = word(fields((await ask(git.apiUrl, "/user", token)).body)["login"]);
    if (account === "") throw new GitFailure("bad_answer", 200);
    return account;
  } catch (error) {
    if (!(error instanceof GitFailure)) throw error;
    if (error.reason === "unauthorized" || (error.reason === "bad_answer" && error.status === 403)) throw new Refusal(400, "token_refused", "the server refused that token");
    if (error.reason === "address_not_allowed") throw new Refusal(400, "address_not_allowed", "that address is not one this server may reach");
    if (error.reason === "untrusted_certificate") throw new Refusal(502, "untrusted_certificate", "the server's certificate is not trusted");
    throw new Refusal(502, "unreachable", `the server could not be asked: ${error.message}`);
  }
}

export async function connect(git: Git, tries: Tries, workspaceId: string, userId: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  await transaction(git.pool, async (db) => need(await requireSight(db, workspaceId, userId), "owner", "admin"), reading);
  const provider = body["provider"];
  if (provider !== "github" && !isServer(provider)) throw badRequest("provider must be github, gitlab, gitea or forgejo");
  const instance = body["instanceUrl"];
  let instanceUrl = git.webUrl;
  if (provider === "github") {
    if (instance !== undefined && instance !== null && (typeof instance !== "string" || instance.replace(/\/+$/, "") !== git.webUrl)) throw badRequest("instanceUrl is not the GitHub this server reads");
  } else {
    instanceUrl = instanceOf(instance);
    if (hostOf(instanceUrl) === git.host) throw badRequest("that address is GitHub's: connect it as github");
  }
  const token = typeof body["token"] === "string" ? body["token"].trim() : "";
  // It goes into a request head as it is.
  if (!/^[\x21-\x7e]+$/.test(token) || token.length > TOKEN_MAX) throw badRequest("token is not a token");
  if (!git.vault.keyed) throw new Refusal(403, "git_not_configured", "this server has no key to keep a token under");
  if (!tries.admit(workspaceId)) throw new Refusal(429, "rate_limited", "too many tries; wait a minute");
  const account = await accountAt(git, provider, instanceUrl, token);
  const secret = newSecret();
  return git.feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner", "admin");
    const held = (await unit.db.query("SELECT id, instance_url FROM git_connections WHERE workspace_id = $1", [workspaceId])).rows;
    const old = held.find((row) => row.instance_url === instanceUrl);
    // Two on one host would keep their pull requests under one name.
    if (old === undefined && provider !== "github" && held.some((row) => row.instance_url !== git.webUrl && hostOf(row.instance_url) === hostOf(instanceUrl))) {
      throw new Refusal(409, "instance_exists", "another connection is to that host already");
    }
    if (old === undefined && held.length >= PER_WORKSPACE) throw new Refusal(409, "too_many_connections", `a workspace has at most ${PER_WORKSPACE} connections`);
    const id = (old?.id as string | undefined) ?? newId("gc");
    const sealed = [git.vault.seal(workspaceId, id, "git_token", token), git.vault.seal(workspaceId, id, "git_hook", secret)];
    const { rows } = await unit.db.query(
      "INSERT INTO git_connections (id, workspace_id, provider, instance_url, account, token, hook, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) " +
        "ON CONFLICT (workspace_id, instance_url) DO UPDATE SET provider = $3, account = $5, token = $6, hook = $7, problem = NULL, blocked_until = NULL RETURNING *",
      [id, workspaceId, provider, instanceUrl, clean(account), ...sealed, unit.now()],
    );
    await unit.db.query("UPDATE git_repos SET etag = NULL, due_at = 0, problem = NULL WHERE connection_id = $1", [id]);
    await gitChanged(unit, workspaceId);
    unit.due();
    return { connection: await viewOf(unit.db, git, rows[0]), webhookSecret: secret };
  });
}

export async function rotateHook(git: Git, workspaceId: string, userId: string, connectionId: string): Promise<Record<string, unknown>> {
  const secret = newSecret();
  return git.feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner", "admin");
    if (!git.vault.keyed) throw new Refusal(403, "git_not_configured", "this server has no key to keep a secret under");
    const { rows } = await unit.db.query("UPDATE git_connections SET hook = $3 WHERE id = $1 AND workspace_id = $2 RETURNING *", [
      connectionId,
      workspaceId,
      git.vault.seal(workspaceId, connectionId, "git_hook", secret),
    ]);
    if (rows[0] === undefined) throw notFound();
    await gitChanged(unit, workspaceId);
    return { connection: await viewOf(unit.db, git, rows[0]), webhookSecret: secret };
  });
}

/** Its secrets go with it. GitHub's pull requests and links stay; another server's go with it, and no task is judged again. */
export async function disconnect(git: Git, workspaceId: string, userId: string, connectionId: string): Promise<void> {
  await git.feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner", "admin");
    const gone = await unit.db.query("DELETE FROM git_connections WHERE id = $1 AND workspace_id = $2 RETURNING provider", [connectionId, workspaceId]);
    if (gone.rowCount === 0) return;
    if (gone.rows[0].provider !== "github") {
      const linked = await unit.db.query("SELECT DISTINCT l.task_id FROM pull_links l JOIN pulls p ON p.id = l.pull_id WHERE p.workspace_id = $1 AND p.via = $2", [workspaceId, connectionId]);
      await unit.db.query("DELETE FROM pulls WHERE workspace_id = $1 AND via = $2", [workspaceId, connectionId]);
      for (const row of linked.rows) pullsChanged(unit, workspaceId, row.task_id);
    }
    await gitChanged(unit, workspaceId);
  });
}
