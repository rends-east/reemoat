import type pg from "pg";
import type { Actor } from "./actor.js";
import { APP_CLASSES } from "./appclass.js";
import { accountChanged, cancelRequests, dropRequestNotices, queueRevocations } from "./appdrop.js";
import { closedLines, resolveRequests } from "./connects.js";
import { transaction } from "./db.js";
import { mayStart } from "./dispatch.js";
import { enter, type Feed, type Unit } from "./feed.js";
import type { Tell } from "./members.js";
import { clientOf, discover, OAuthError, pkce, register, revoke, stateHash, tokens, type Client } from "./oauth.js";
import type { Outside } from "./outside.js";
import { badRequest, newId, notFound, Refusal } from "./refusal.js";
import type { Vault } from "./secrets.js";
import { guest, requireSight, type Sight } from "./sight.js";
import { heldTask } from "./tasks.js";

/** The accounts of a workspace's apps: signing in, the tokens kept for them and the log of what was done through them. */

const SIGNIN_MS = 10 * 60_000;
/** A token this close to its end is replaced before it is used. */
const SOON_MS = 60_000;
export const CALLS_KEPT_MS = 30 * 24 * 60 * 60_000;
const CALLS_PAGE = 50;
const CALLS_MAX = 200;
const REVOKED_AT_ONCE = 20;

export type Scope = "personal" | "team";

interface Held extends Client {
  access: string;
  refresh: string | null;
  expiresAt: number | null;
  tokenEndpoint: string;
  revocationEndpoint: string | null;
  resource: string;
}

interface Pending extends Client {
  verifier: string;
  tokenEndpoint: string;
  revocationEndpoint: string | null;
  resource: string;
  redirectUri: string;
  content: number;
}

export interface AppsOptions {
  pool: pg.Pool;
  feed: Feed;
  vault: Vault;
  outside: Outside;
  publicUrl: string | null;
  onWarning: (message: string) => void;
}

const staff = (sight: Sight): boolean => sight.role === "owner" || sight.role === "admin";
const forbidden = (message = "your role does not allow this"): Refusal => new Refusal(403, "forbidden", message);
const upstream = (): Refusal => new Refusal(502, "upstream_unavailable", "the app's sign-in did not answer as it should");

const rulesOf = (stored: Record<string, string>): Record<string, string> => Object.fromEntries(APP_CLASSES.map((one) => [one, stored[one] === "block" ? "block" : "allow"]));

async function person(db: pg.PoolClient, workspaceId: string, userId: string): Promise<Sight> {
  const sight = await requireSight(db, workspaceId, userId);
  if (guest(sight)) throw forbidden();
  return sight;
}

const read = <T>(pool: pg.Pool, work: (db: pg.PoolClient) => Promise<T>): Promise<T> => transaction(pool, work, "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");

/** A personal account is its person's alone and is not there for anybody else; the workspace's is its owner's and admins'. */
async function managed(db: pg.PoolClient, sight: Sight, accountId: string): Promise<pg.QueryResultRow> {
  const row = (await db.query("SELECT * FROM app_accounts WHERE id = $1 AND workspace_id = $2", [accountId, sight.workspaceId])).rows[0];
  if (row === undefined || (row.scope === "personal" && row.user_id !== sight.userId)) throw notFound();
  if (row.scope === "team" && !staff(sight)) throw forbidden();
  return row;
}

async function accountOf(db: pg.PoolClient, sight: Sight, row: pg.QueryResultRow): Promise<object> {
  const shown = { id: row.id, serverId: row.server_id, scope: row.scope, userId: row.user_id, state: row.state, connectedAt: Number(row.connected_at) };
  if (row.scope === "team" && !staff(sight)) return shown;
  const { rows } = await db.query(
    "SELECT g.agent_id FROM app_account_agents g JOIN agents a ON a.id = g.agent_id JOIN machines h ON h.id = a.machine_id WHERE g.account_id = $1 AND h.owner_id = g.owner_id ORDER BY g.agent_id",
    [row.id],
  );
  return { ...shown, agents: rows.map((one) => one.agent_id as string), rules: rulesOf(row.rules) };
}

const callOf = (row: pg.QueryResultRow): object => ({ agentId: row.agent_id, runId: row.run_id, server: row.server, tool: row.tool, class: row.class, outcome: row.outcome, at: Number(row.at) });

export class Apps {
  private working: Promise<void> | null = null;
  private again = false;
  private stopped = false;

  private constructor(private readonly options: AppsOptions) {}

  static create(options: AppsOptions): Apps {
    return new Apps(options);
  }

  requireKey(): void {
    if (!this.options.vault.keyed) throw new Refusal(403, "apps_not_configured", "this server has no key to keep an app's tokens under");
  }

  private redirectUri(): string {
    const { publicUrl } = this.options;
    if (publicUrl === null) throw new Refusal(409, "public_url_missing", "this server does not know its own address: set REEMOAT_TEAM_PUBLIC_URL");
    return `${publicUrl.replace(/\/+$/, "")}/team/v1/oauth/callback`;
  }

  /** Where the callback sends the browser: the page, which finishes as the person who began. Nothing is kept. */
  callback(query: { code?: string | undefined; state?: string | undefined; error?: string | undefined }): string {
    const { publicUrl } = this.options;
    const said = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value.length <= 4_096) said.set(key, value);
    return `${(publicUrl ?? "").replace(/\/+$/, "")}/#/oauth?${said}`;
  }

  async list(workspaceId: string, actor: Actor): Promise<object[]> {
    this.requireKey();
    return read(this.options.pool, async (db) => {
      const sight = await person(db, workspaceId, actor.userId);
      const { rows } = await db.query("SELECT * FROM app_accounts WHERE workspace_id = $1 AND (scope = 'team' OR user_id = $2) ORDER BY connected_at, id", [workspaceId, actor.userId]);
      const out: object[] = [];
      for (const row of rows) out.push(await accountOf(db, sight, row));
      return out;
    });
  }

  private async app(db: pg.PoolClient, workspaceId: string, serverId: string): Promise<pg.QueryResultRow> {
    const row = (await db.query("SELECT * FROM servers WHERE id = $1 AND workspace_id = $2 AND kind = 'app'", [serverId, workspaceId])).rows[0];
    if (row === undefined) throw notFound();
    return row;
  }

  async begin(workspaceId: string, actor: Actor, serverId: string, scope: unknown, requestId?: unknown): Promise<{ signinId: string; url: string }> {
    this.requireKey();
    if (scope !== "personal" && scope !== "team") throw badRequest("scope must be personal or team");
    if (requestId !== undefined && (typeof requestId !== "string" || scope !== "personal")) throw badRequest("requestId is a wish for your own account");
    const redirectUri = this.redirectUri();
    const { vault, outside, pool, feed } = this.options;
    const server = await read(pool, async (db) => {
      const sight = await person(db, workspaceId, actor.userId);
      const row = await this.app(db, workspaceId, serverId);
      if (scope === "team" && !staff(sight)) throw forbidden("only the workspace's owner or an admin connects an account for all");
      if (requestId !== undefined) {
        const wish = (await db.query("SELECT state, expires_at FROM app_requests WHERE id = $1 AND workspace_id = $2 AND server_id = $3 AND scope = 'personal' AND initiator = $4", [requestId, workspaceId, serverId, actor.userId])).rows[0];
        if (wish === undefined) throw notFound();
        if (wish.state !== "pending" || Number(wish.expires_at) <= feed.now()) throw new Refusal(409, "request_over", "that wish is already answered or over");
      }
      return row;
    });
    let url: string;
    let secret: string | null = null;
    try {
      url = vault.open(workspaceId, serverId, "server_url", server.url) as string;
      if (server.client_secret !== null) secret = vault.open(workspaceId, serverId, "app_secret", server.client_secret) as string;
    } catch {
      // Unopenable is all there is to know of it.
      throw new Refusal(409, "secret_unreadable", "a stored secret of this app cannot be opened: enter it again");
    }
    let provider;
    let client: Client;
    try {
      provider = await discover(outside, url);
      client = server.client_id === null ? await register(outside, provider, redirectUri) : clientOf(provider, server.client_id, secret);
    } catch (error) {
      if (error instanceof OAuthError) throw upstream();
      throw error;
    }
    const proof = pkce();
    const id = newId("asn");
    const pending: Pending = {
      ...client,
      verifier: proof.verifier,
      tokenEndpoint: provider.tokenEndpoint,
      revocationEndpoint: provider.revocationEndpoint,
      resource: provider.resource,
      redirectUri,
      content: server.content,
    };
    await feed.write(async (unit) => {
      await enter(unit, workspaceId, actor.userId);
      await this.app(unit.db, workspaceId, serverId);
      await unit.db.query("DELETE FROM app_signins WHERE expires_at <= $1", [unit.now() - SIGNIN_MS]);
      await unit.db.query("INSERT INTO app_signins (id, workspace_id, server_id, user_id, scope, state_hash, sealed, expires_at, request_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)", [
        id,
        workspaceId,
        serverId,
        actor.userId,
        scope,
        stateHash(proof.state),
        vault.seal(workspaceId, id, "app_signin", pending),
        unit.now() + SIGNIN_MS,
        requestId ?? null,
      ]);
    });
    const to = new URL(provider.authorizationEndpoint);
    const wanted = {
      response_type: "code",
      client_id: client.clientId,
      redirect_uri: redirectUri,
      code_challenge: proof.challenge,
      code_challenge_method: "S256",
      state: proof.state,
      resource: provider.resource,
      ...(provider.scopes === null ? {} : { scope: provider.scopes }),
    };
    for (const [key, value] of Object.entries(wanted)) to.searchParams.set(key, value);
    return { signinId: id, url: to.toString() };
  }

  async finish(workspaceId: string, actor: Actor, signinId: string, wanted: Record<string, unknown>, tell: Tell): Promise<object> {
    this.requireKey();
    const { state, code } = wanted;
    if (typeof state !== "string" || typeof code !== "string" || code.length === 0 || code.length > 4_096) throw badRequest("state and code are the ones the sign-in came back with");
    const { pool, feed, vault, outside } = this.options;
    const spent = (): Refusal => new Refusal(400, "signin_invalid", "that sign-in is over or was not this one: begin again");
    const signin = await feed.write(async (unit) => {
      const sight = await enter(unit, workspaceId, actor.userId);
      if (guest(sight)) throw forbidden();
      const row = (await unit.db.query("SELECT * FROM app_signins WHERE id = $1 AND workspace_id = $2 FOR UPDATE", [signinId, workspaceId])).rows[0];
      if (row === undefined) throw notFound();
      if (row.user_id !== actor.userId) throw forbidden("only whoever began this sign-in may finish it");
      if (row.scope === "team" && !staff(sight)) throw forbidden();
      if (row.used || Number(row.expires_at) <= unit.now() || row.state_hash !== stateHash(state)) throw spent();
      await unit.db.query("UPDATE app_signins SET used = true WHERE id = $1", [signinId]);
      return row;
    });
    let pending: Pending;
    try {
      pending = vault.open(workspaceId, signinId, "app_signin", signin.sealed) as Pending;
    } catch {
      // A lost key: there is only beginning again.
      throw spent();
    }
    let got;
    try {
      got = await tokens(outside, pending.tokenEndpoint, pending, {
        grant_type: "authorization_code",
        code,
        redirect_uri: pending.redirectUri,
        code_verifier: pending.verifier,
        resource: pending.resource,
      });
    } catch (error) {
      if (error instanceof OAuthError) throw upstream();
      throw error;
    }
    const serverId = signin.server_id as string;
    const owner = signin.scope === "team" ? null : actor.userId;
    await feed.write(async (unit) => {
      const sight = await enter(unit, workspaceId, actor.userId);
      if (guest(sight) || (owner === null && !staff(sight))) throw forbidden();
      // An address changed meanwhile is not the one signed in to.
      if ((await this.app(unit.db, workspaceId, serverId)).content !== pending.content) throw spent();
      const old = (await unit.db.query("SELECT id FROM app_accounts WHERE server_id = $1 AND scope = $2 AND user_id IS NOT DISTINCT FROM $3 FOR UPDATE", [serverId, signin.scope, owner])).rows[0];
      const id = (old?.id as string | undefined) ?? newId("acct");
      const held: Held = {
        clientId: pending.clientId,
        clientSecret: pending.clientSecret,
        auth: pending.auth,
        access: got.access,
        refresh: got.refresh,
        expiresAt: got.expiresIn === null ? null : unit.now() + got.expiresIn * 1_000,
        tokenEndpoint: pending.tokenEndpoint,
        revocationEndpoint: pending.revocationEndpoint,
        resource: pending.resource,
      };
      await unit.db.query(
        "INSERT INTO app_accounts (id, workspace_id, server_id, scope, user_id, state, sealed, connected_at) VALUES ($1, $2, $3, $4, $5, 'active', $6, $7) " +
          "ON CONFLICT (id) DO UPDATE SET state = 'active', sealed = $6, connected_at = $7",
        [id, workspaceId, serverId, signin.scope, owner, vault.seal(workspaceId, id, "app_account", held), unit.now()],
      );
      await accountChanged(unit, workspaceId, serverId, owner);
      if (signin.request_id !== null) {
        await unit.db.query(
          "INSERT INTO app_account_agents (account_id, agent_id, owner_id) SELECT $1, a.id, h.owner_id FROM app_requests q JOIN agents a ON a.id = q.agent_id JOIN machines h ON h.id = a.machine_id " +
            "WHERE q.id = $2 AND q.workspace_id = $3 AND q.initiator = $4 AND q.state = 'pending' AND q.expires_at > $5 AND h.owner_id <> $4 ON CONFLICT (account_id, agent_id) DO UPDATE SET owner_id = EXCLUDED.owner_id",
          [id, signin.request_id, workspaceId, actor.userId, unit.now()],
        );
      }
      // A wish of an agent that still may not use the account waits for its person's leave.
      const asked = await unit.db.query(
        "SELECT q.* FROM app_requests q JOIN agents a ON a.id = q.agent_id JOIN machines h ON h.id = a.machine_id WHERE q.workspace_id = $1 AND q.server_id = $2 AND q.scope = $3 AND q.state = 'pending' AND q.expires_at > $4 " +
          "AND ($5::text IS NULL OR (q.initiator = $5 AND (h.owner_id = $5 OR EXISTS (SELECT 1 FROM app_account_agents g WHERE g.account_id = $6 AND g.agent_id = a.id AND g.owner_id = h.owner_id)))) ORDER BY q.created_at, q.id",
        [workspaceId, serverId, signin.scope, unit.now(), owner, id],
      );
      await resolveRequests(unit, asked.rows, true, "", tell);
    });
    return read(pool, async (db) => {
      const sight = await person(db, workspaceId, actor.userId);
      const row = (await db.query("SELECT * FROM app_accounts WHERE server_id = $1 AND scope = $2 AND user_id IS NOT DISTINCT FROM $3", [serverId, signin.scope, owner])).rows[0];
      return accountOf(db, sight, row);
    });
  }

  async disconnect(workspaceId: string, actor: Actor, accountId: string): Promise<void> {
    this.requireKey();
    await this.options.feed.write(async (unit) => {
      const sight = await enter(unit, workspaceId, actor.userId);
      if (guest(sight)) throw forbidden();
      const row = await managed(unit.db, sight, accountId);
      if (row.state === "revoked") return;
      await queueRevocations(unit, workspaceId, "id = $2", [accountId]);
      await unit.db.query("UPDATE app_accounts SET state = 'revoked', sealed = NULL WHERE id = $1", [accountId]);
      await unit.db.query("DELETE FROM app_account_agents WHERE account_id = $1", [accountId]);
      if (row.scope === "team") await cancelRequests(unit, workspaceId, "server_id = $2 AND scope = 'team'", [row.server_id]);
      await accountChanged(unit, workspaceId, row.server_id, row.user_id);
    });
    this.kick();
  }

  async change(workspaceId: string, actor: Actor, accountId: string, rules: unknown): Promise<object> {
    this.requireKey();
    if (rules !== undefined) {
      const entries = typeof rules === "object" && rules !== null && !Array.isArray(rules) ? Object.entries(rules) : null;
      if (entries === null || !entries.every(([key, value]) => (APP_CLASSES as readonly string[]).includes(key) && (value === "allow" || value === "block"))) {
        throw badRequest(`rules are ${APP_CLASSES.join(", ")}, each allow or block`);
      }
    }
    return this.options.feed.write(async (unit) => {
      const sight = await enter(unit, workspaceId, actor.userId);
      if (guest(sight)) throw forbidden();
      const row = await managed(unit.db, sight, accountId);
      if (rules !== undefined) {
        await unit.db.query("UPDATE app_accounts SET rules = $2 WHERE id = $1", [accountId, JSON.stringify({ ...row.rules, ...(rules as object) })]);
        await accountChanged(unit, workspaceId, row.server_id, row.user_id);
      }
      return accountOf(unit.db, sight, (await unit.db.query("SELECT * FROM app_accounts WHERE id = $1", [accountId])).rows[0]);
    });
  }

  async allow(workspaceId: string, actor: Actor, accountId: string, agentId: string, on: boolean, tell: Tell): Promise<void> {
    this.requireKey();
    await this.options.feed.write(async (unit) => {
      const sight = await enter(unit, workspaceId, actor.userId);
      if (guest(sight)) throw forbidden();
      const account = await managed(unit.db, sight, accountId);
      if (account.scope !== "personal") throw badRequest("only a personal account is allowed to agents");
      const agent = (await unit.db.query("SELECT h.owner_id FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1 AND a.workspace_id = $2", [agentId, workspaceId])).rows[0];
      if (agent === undefined) throw notFound();
      if (!on) await unit.db.query("DELETE FROM app_account_agents WHERE account_id = $1 AND agent_id = $2", [accountId, agentId]);
      // One's own machine needs no leave.
      else if (agent.owner_id !== actor.userId) {
        await unit.db.query("INSERT INTO app_account_agents (account_id, agent_id, owner_id) VALUES ($1, $2, $3) ON CONFLICT (account_id, agent_id) DO UPDATE SET owner_id = $3", [accountId, agentId, agent.owner_id]);
        if (account.state === "active") {
          const asked = await unit.db.query(
            "SELECT * FROM app_requests WHERE workspace_id = $1 AND server_id = $2 AND scope = 'personal' AND state = 'pending' AND expires_at > $3 AND initiator = $4 AND agent_id = $5 ORDER BY created_at, id",
            [workspaceId, account.server_id, unit.now(), actor.userId, agentId],
          );
          await resolveRequests(unit, asked.rows, true, "", tell);
        }
      }
      await accountChanged(unit, workspaceId, account.server_id, account.user_id);
    });
  }

  async calls(workspaceId: string, actor: Actor, accountId: string, limit: number, offset: number): Promise<object[]> {
    this.requireKey();
    return read(this.options.pool, async (db) => {
      await managed(db, await person(db, workspaceId, actor.userId), accountId);
      const { rows } = await db.query("SELECT * FROM app_calls WHERE workspace_id = $1 AND account_id = $2 AND at > $3 ORDER BY id DESC LIMIT $4 OFFSET $5", [
        workspaceId,
        accountId,
        this.options.feed.now() - CALLS_KEPT_MS,
        limit === 0 ? CALLS_PAGE : Math.min(limit, CALLS_MAX),
        offset,
      ]);
      return rows.map(callOf);
    });
  }

  async taskCalls(workspaceId: string, actor: Actor, taskId: string): Promise<object[]> {
    this.requireKey();
    return read(this.options.pool, async (db) => {
      const sight = await person(db, workspaceId, actor.userId);
      await heldTask(db, sight, taskId);
      const { rows } = await db.query("SELECT * FROM app_calls WHERE workspace_id = $1 AND task_id = $2 AND at > $3 ORDER BY id DESC LIMIT $4", [workspaceId, taskId, this.options.feed.now() - CALLS_KEPT_MS, CALLS_MAX]);
      return rows.map(callOf);
    });
  }

  /**
   * The account's access token, replaced under its row's lock if it is near its end or `refused` is the one it holds.
   * Null where the account can no longer be used.
   */
  async token(accountId: string, refused?: string): Promise<{ access: string; secrets: string[] } | null> {
    const { pool, feed, vault, outside } = this.options;
    const stale = (held: Held): boolean => (refused !== undefined ? held.access === refused : held.expiresAt !== null && held.expiresAt - feed.now() < SOON_MS);
    const given = (held: Held): { access: string; secrets: string[] } => ({ access: held.access, secrets: [held.access, held.refresh, held.clientSecret].filter((one): one is string => one !== null) });
    const open = (row: pg.QueryResultRow | undefined): Held | null => {
      if (row === undefined || row.state !== "active" || row.sealed === null) return null;
      try {
        return vault.open(row.workspace_id, row.id, "app_account", row.sealed) as Held;
      } catch {
        // A lost key: the account has to be connected again.
        return null;
      }
    };
    const before = open((await pool.query("SELECT * FROM app_accounts WHERE id = $1", [accountId])).rows[0]);
    if (before === null) return null;
    if (!stale(before)) return given(before);
    let ended: pg.QueryResultRow | null = null;
    const result = await transaction(pool, async (db) => {
      const row = (await db.query("SELECT * FROM app_accounts WHERE id = $1 FOR UPDATE", [accountId])).rows[0];
      const held = open(row);
      if (held === null) return null;
      if (!stale(held)) return given(held);
      const end = async (): Promise<null> => {
        await db.query("UPDATE app_accounts SET state = 'expired', sealed = NULL WHERE id = $1", [accountId]);
        ended = row!;
        return null;
      };
      if (held.refresh === null) {
        // Not over yet, and nothing to replace it with: it is used while it lasts.
        return refused === undefined && held.expiresAt! > feed.now() ? given(held) : end();
      }
      const server = (await db.query("SELECT id, workspace_id, client_id, client_secret FROM servers WHERE id = $1", [row!.server_id])).rows[0];
      const client: Client = { clientId: held.clientId, clientSecret: held.clientSecret, auth: held.auth };
      const ours = server?.client_id === held.clientId;
      if (ours && server.client_secret !== null) {
        try {
          client.clientSecret = vault.open(server.workspace_id, server.id, "app_secret", server.client_secret) as string;
        } catch {
          // The one signed in with is tried.
        }
      }
      let got;
      try {
        got = await tokens(outside, held.tokenEndpoint, client, { grant_type: "refresh_token", refresh_token: held.refresh, resource: held.resource });
      } catch (error) {
        // The workspace's own client can be put right by staff; one we registered, only by signing in again.
        if (error instanceof OAuthError && (error.refused === "grant" || (error.refused === "client" && !ours))) return end();
        throw error;
      }
      const next: Held = {
        ...held,
        clientSecret: client.clientSecret,
        access: got.access,
        refresh: got.refresh ?? held.refresh,
        expiresAt: got.expiresIn === null ? null : feed.now() + got.expiresIn * 1_000,
      };
      await db.query("UPDATE app_accounts SET sealed = $2 WHERE id = $1", [accountId, vault.seal(row!.workspace_id, accountId, "app_account", next)]);
      return given(next);
    });
    const gone = ended as pg.QueryResultRow | null;
    if (gone !== null) await feed.write((unit: Unit) => accountChanged(unit, gone.workspace_id, gone.server_id, gone.user_id));
    return result;
  }

  /** The server refused a token that was just replaced: it is over. */
  async expire(accountId: string): Promise<void> {
    await this.options.feed.write(async (unit) => {
      const row = (await unit.db.query("UPDATE app_accounts SET state = 'expired', sealed = NULL WHERE id = $1 AND state = 'active' RETURNING *", [accountId])).rows[0];
      if (row !== undefined) await accountChanged(unit, row.workspace_id, row.server_id, row.user_id);
    });
  }

  /** What has fallen due: requests over their time or with nothing left to carry on, and revocations to try. */
  kick(): void {
    if (this.stopped) return;
    if (this.working !== null) {
      this.again = true;
      return;
    }
    this.working = this.pass()
      .catch((error: unknown) => this.options.onWarning(`apps: ${String(error)}`))
      .then(() => {
        this.working = null;
        const more = this.again;
        this.again = false;
        if (more) this.kick();
      });
  }

  private async pass(): Promise<void> {
    const { pool, feed, vault, outside } = this.options;
    const gone =
      "(q.expires_at <= $1 OR (q.task_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.id = q.task_id)) " +
      "OR (q.chat_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM chats c WHERE c.id = q.chat_id)) OR EXISTS (SELECT 1 FROM agents a WHERE a.id = q.agent_id AND a.archived))";
    const due = await pool.query(`SELECT DISTINCT q.workspace_id FROM app_requests q WHERE q.state = 'pending' AND ${gone}`, [feed.now()]);
    for (const { workspace_id: workspaceId } of due.rows) {
      await feed.write(async (unit) => {
        await unit.db.query("SELECT 1 FROM workspaces WHERE id = $1 FOR NO KEY UPDATE", [workspaceId]);
        const { rows } = await unit.db.query(
          `UPDATE app_requests q SET state = CASE WHEN q.expires_at <= $1 THEN 'expired' ELSE 'cancelled' END WHERE q.workspace_id = $2 AND q.state = 'pending' AND ${gone} RETURNING q.id, q.state`,
          [unit.now(), workspaceId],
        );
        await dropRequestNotices(unit, workspaceId, rows.map((row) => row.id as string));
        await closedLines(unit, rows.filter((row) => row.state === "expired").map((row) => row.id as string), "expired");
      });
    }
    await this.barred();
    for (;;) {
      if (this.stopped) return;
      // Taken out first: a revocation is tried once, and its tokens are gone either way.
      const { rows } = await pool.query("DELETE FROM app_revocations WHERE id IN (SELECT id FROM app_revocations ORDER BY id LIMIT $1) RETURNING *", [REVOKED_AT_ONCE]);
      if (rows.length === 0) return;
      await Promise.all(
        rows.map(async (row) => {
          try {
            const held = vault.open(row.workspace_id, row.account_id, "app_account", row.sealed) as Held;
            if (held.revocationEndpoint !== null) await revoke(outside, held.revocationEndpoint, held, held.refresh ?? held.access);
          } catch {
            // Revocation is tried where it can be; nothing is kept for another go.
          }
        }),
      );
    }
  }

  /** A wish whose asker may no longer start the agent can never be answered. */
  private async barred(): Promise<void> {
    const { pool, feed } = this.options;
    const waiting = await pool.query("SELECT q.id, q.workspace_id, q.agent_id, q.initiator, t.project_id FROM app_requests q LEFT JOIN tasks t ON t.id = q.task_id WHERE q.state = 'pending'");
    const lost = async (db: pg.PoolClient, row: pg.QueryResultRow): Promise<boolean> => {
      const may = await mayStart(db, row.workspace_id, row.agent_id, row.initiator, row.project_id);
      return "reason" in may && (may.reason === "invocation_not_allowed" || may.reason === "project_access_blocked");
    };
    for (const row of waiting.rows) {
      if (!(await transaction(pool, (db) => lost(db, row)))) continue;
      await feed.write(async (unit) => {
        await unit.db.query("SELECT 1 FROM workspaces WHERE id = $1 FOR NO KEY UPDATE", [row.workspace_id]);
        if (!(await lost(unit.db, row))) return;
        await closedLines(unit, await cancelRequests(unit, row.workspace_id, "id = $2", [row.id]), "cancelled");
      });
    }
  }

  async close(): Promise<void> {
    this.stopped = true;
    await this.working;
  }
}
