import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type pg from "pg";
import type { Unit } from "./feed.js";
import { fields, pullOf, repoName, word, type Fields } from "./gitapi.js";
import { accountOf } from "./gitapp.js";
import { gitChanged, openSecret, openToken, type Git } from "./gitconnections.js";
import { lockHolders, ambiguous, applyAll, applyPull } from "./gitpulls.js";
import { applyEvent, eventOf, systemAllowed } from "./gitservers.js";

/** What Git servers send: nothing is read of a body before its sender has proved itself. */

const BODY_BYTES = 10 * 1024 * 1024;
const BIG_BYTES = 1024 * 1024;
const BIG_AT_ONCE = 8;
const MINUTE_MS = 60_000;
const BAD_PER_ADDRESS = 30;
const PER_CONNECTION = 1_200;
const KEYS_MAX = 10_000;

export interface Said {
  status: 202 | 400 | 401 | 404 | 413 | 429 | 500 | 503;
  body: Record<string, unknown>;
}

const said = (status: Said["status"], code?: string): Said => ({ status, body: code === undefined ? {} : { error: { code, message: code } } });

export class GitHooks {
  private readonly bad = new Map<string, number[]>();
  private readonly asked = new Map<string, number[]>();
  private big = 0;

  private constructor(private readonly git: Git) {}

  static create(git: Git): GitHooks {
    return new GitHooks(git);
  }

  private recent(map: Map<string, number[]>, key: string): number[] {
    const since = this.git.feed.now() - MINUTE_MS;
    const held = (map.get(key) ?? []).filter((at) => at > since);
    if (map.size >= KEYS_MAX && !map.has(key)) map.clear();
    map.set(key, held);
    return held;
  }

  /** The raw bytes, or why they are not to be had. */
  private async raw(request: Request): Promise<Buffer | "too_large" | "busy"> {
    const declared = Number(request.headers.get("content-length") ?? 0);
    if (declared > BODY_BYTES) return "too_large";
    let big = false;
    const grown = (bytes: number): boolean => {
      if (big || bytes < BIG_BYTES) return true;
      if (this.big >= BIG_AT_ONCE) return false;
      this.big += 1;
      return (big = true);
    };
    try {
      if (!grown(declared)) return "busy";
      const chunks: Uint8Array[] = [];
      let bytes = 0;
      for await (const chunk of request.body ?? []) {
        bytes += chunk.length;
        if (bytes > BODY_BYTES) return "too_large";
        if (!grown(bytes)) return "busy";
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    } finally {
      if (big) this.big -= 1;
    }
  }

  /** The body of a delivery that proved itself, or what it is answered. */
  private async proven(address: string, request: Request, proves: (raw: Buffer) => boolean): Promise<Record<string, unknown> | Said> {
    const raw = await this.raw(request);
    if (raw === "too_large") return said(413, "payload_too_large");
    if (raw === "busy") return said(429, "rate_limited");
    if (!proves(raw)) {
      this.recent(this.bad, address).push(this.git.feed.now());
      return said(401, "bad_signature");
    }
    let body: unknown;
    try {
      body = JSON.parse(raw.toString("utf8"));
    } catch {
      return said(400, "bad_request");
    }
    return typeof body !== "object" || body === null || Array.isArray(body) ? said(400, "bad_request") : { body: fields(body) };
  }

  private admit(key: string): boolean {
    const asked = this.recent(this.asked, key);
    if (asked.length >= PER_CONNECTION) return false;
    asked.push(this.git.feed.now());
    return true;
  }

  async deliver(connectionId: string, address: string, request: Request): Promise<Said> {
    if (this.recent(this.bad, address).length >= BAD_PER_ADDRESS) return said(429, "rate_limited");
    if (!/^\w{1,100}$/.test(connectionId)) return said(404, "not_found");
    if (!this.admit(connectionId)) return said(429, "rate_limited");
    const connection = (await this.git.pool.query("SELECT * FROM git_connections WHERE id = $1", [connectionId])).rows[0];
    if (connection === undefined) return said(404, "not_found");
    const secret = openSecret(this.git, connection, "git_hook");
    if (secret === null) return said(500, "secret_unreadable");
    const provider = connection.provider as string;
    const read = await this.proven(address, request, (raw) => proves(provider, secret, request.headers, raw));
    if ("status" in read) return read as Said;
    const body = read["body"] as Fields;
    if (provider === "github") {
      await this.apply(connection.id, connection.workspace_id, request.headers.get("x-github-event") ?? "", body);
      return said(202);
    }
    const event = eventOf(provider, request.headers, body, this.git.feed.now());
    let wanted = event;
    if (event !== null && "pull" in event && event.system) {
      const allowed = await systemAllowed(this.git, connection, openToken(this.git, connection), event.pull.repo);
      if (allowed === "unknown") return said(503, "unreachable");
      if (!allowed) wanted = null;
    }
    await applyAll(this.git.feed, connection.workspace_id, async (unit) => {
      if (!(await this.delivered(unit, "git_connections", connection.id, connection.workspace_id))) return;
      if (wanted !== null) await applyEvent(unit, this.git, connection, wanted);
    });
    return said(202);
  }

  /** The one address of the GitHub App, for every installation of it. */
  async deliverApp(address: string, request: Request): Promise<Said> {
    const secret = this.git.app.webhookSecret;
    if (secret === null) return said(404, "not_found");
    if (this.recent(this.bad, address).length >= BAD_PER_ADDRESS) return said(429, "rate_limited");
    const read = await this.proven(address, request, (raw) => proves("github", secret, request.headers, raw));
    if ("status" in read) return read as Said;
    const body = read["body"] as Fields;
    const installation = fields(body["installation"]);
    const id = installation["id"];
    if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 1) return said(202);
    if (!this.admit(`app ${id}`)) return said(429, "rate_limited");
    const event = request.headers.get("x-github-event") ?? "";
    await this.git.feed.write(async (unit) => {
      const holders = await lockHolders(unit, id);
      if (holders.length === 0) return;
      for (const row of holders) await this.delivered(unit, "git_installations", row.id, row.workspace_id);
      if (event === "installation") return this.installation(unit, id, holders, word(body["action"], 40), installation);
      const repo = repoName(fields(body["repository"])["full_name"]);
      if (repo === null) return;
      const data = event === "pull_request" ? pullOf(body["pull_request"], repo) : null;
      const several = data !== null && (await ambiguous(unit.db, holders.map((row) => row.workspace_id), data));
      for (const row of holders) {
        if (data !== null) await applyPull(unit, row.workspace_id, this.git.host, data, row.id, this.git.tell, { ambiguous: several });
        else await this.signal(unit, row.workspace_id, repo, event, body);
      }
    });
    return said(202);
  }

  private async installation(unit: Unit, id: number, holders: pg.QueryResultRow[], action: string, value: Fields): Promise<void> {
    // A delivery may be an old one sent again: that it is gone is asked of GitHub before anything is taken away.
    if (action === "deleted" || action === "suspend") {
      await unit.db.query("INSERT INTO git_rechecks (installation_id, due_at) VALUES ($1, $2) ON CONFLICT (installation_id) DO UPDATE SET due_at = $2, tries = 0", [id, unit.now()]);
      unit.due();
      return;
    }
    if (action !== "created" && action !== "new_permissions_accepted" && action !== "unsuspend") return;
    const { account, accountType, avatarUrl } = accountOf(value["account"]);
    if (account === "unknown") return;
    await unit.db.query("UPDATE git_installations SET account = $2, account_type = $3, avatar_url = $4 WHERE installation_id = $1", [id, account, accountType, avatarUrl]);
    for (const row of holders) await gitChanged(unit, row.workspace_id);
  }

  private async delivered(unit: Unit, table: "git_connections" | "git_installations", id: string, workspaceId: string): Promise<boolean> {
    const held = (await unit.db.query(`SELECT last_delivery_at FROM ${table} WHERE id = $1`, [id])).rows[0];
    if (held === undefined) return false;
    await unit.db.query(`UPDATE ${table} SET last_delivery_at = $2 WHERE id = $1`, [id, unit.now()]);
    if (held.last_delivery_at === null) await gitChanged(unit, workspaceId);
    return true;
  }

  private async signal(unit: Unit, workspaceId: string, repo: string, event: string, body: Fields): Promise<void> {
    const at: Record<string, unknown> = { check_suite: fields(body["check_suite"])["head_sha"], check_run: fields(body["check_run"])["head_sha"], workflow_run: fields(body["workflow_run"])["head_sha"], status: body["sha"] };
    const sha = Object.hasOwn(at, event) ? word(at[event], 64) : "";
    if (sha === "") return;
    // A signal only: what the checks say is asked for once this is committed.
    const queued = await unit.db.query(
      "UPDATE pulls SET check_next = $5, check_tries = 0 WHERE workspace_id = $1 AND host = $2 AND repo_key = $3 AND head_sha = $4 AND state IN ('open', 'draft') " +
        "AND EXISTS (SELECT 1 FROM pull_links l WHERE l.pull_id = pulls.id)",
      [workspaceId, this.git.host, repo.toLowerCase(), sha, unit.now()],
    );
    if (queued.rowCount !== 0) unit.due();
  }

  private async apply(connectionId: string, workspaceId: string, event: string, body: Record<string, unknown>): Promise<void> {
    const { git } = this;
    await applyAll(git.feed, workspaceId, async (unit) => {
      if (!(await this.delivered(unit, "git_connections", connectionId, workspaceId))) return;
      const repo = repoName(fields(body["repository"])["full_name"]);
      if (repo === null) return;
      if (event !== "pull_request") return this.signal(unit, workspaceId, repo, event, body);
      const data = pullOf(body["pull_request"], repo);
      if (data !== null) await applyPull(unit, workspaceId, git.host, data, connectionId, git.tell);
    });
  }
}

/** Each server's own way of proving it holds the connection's secret. */
function proves(provider: string, secret: string, headers: Headers, raw: Buffer): boolean {
  const same = (a: Buffer, b: Buffer): boolean => a.length === b.length && timingSafeEqual(a, b);
  if (provider === "gitlab") {
    const digest = (value: string): Buffer => createHash("sha256").update(value).digest();
    return same(digest(headers.get("x-gitlab-token") ?? ""), digest(secret));
  }
  const hmac = createHmac("sha256", secret).update(raw).digest("hex");
  if (provider === "github") return same(Buffer.from(headers.get("x-hub-signature-256") ?? ""), Buffer.from(`sha256=${hmac}`));
  return same(Buffer.from(headers.get("x-gitea-signature") ?? ""), Buffer.from(hmac));
}
