import { createHmac, timingSafeEqual } from "node:crypto";
import { fields, pullOf, repoName, word } from "./gitapi.js";
import { gitChanged, openSecret, type Git } from "./gitconnections.js";
import { applyAll, applyPull } from "./gitpulls.js";

/** What GitHub sends: nothing is read of a body before its signature, and nothing is asked of anybody while it is handled. */

const BODY_BYTES = 10 * 1024 * 1024;
const BIG_BYTES = 1024 * 1024;
const BIG_AT_ONCE = 8;
const MINUTE_MS = 60_000;
const BAD_PER_ADDRESS = 30;
const PER_CONNECTION = 1_200;
const KEYS_MAX = 10_000;

export interface Said {
  status: 202 | 400 | 401 | 404 | 413 | 429 | 500;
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

  async deliver(connectionId: string, address: string, request: Request): Promise<Said> {
    if (this.recent(this.bad, address).length >= BAD_PER_ADDRESS) return said(429, "rate_limited");
    if (!/^\w{1,100}$/.test(connectionId)) return said(404, "not_found");
    const asked = this.recent(this.asked, connectionId);
    if (asked.length >= PER_CONNECTION) return said(429, "rate_limited");
    asked.push(this.git.feed.now());
    const connection = (await this.git.pool.query("SELECT * FROM git_connections WHERE id = $1", [connectionId])).rows[0];
    if (connection === undefined) return said(404, "not_found");
    const secret = openSecret(this.git, connection, "git_hook");
    if (secret === null) return said(500, "secret_unreadable");
    const raw = await this.raw(request);
    if (raw === "too_large") return said(413, "payload_too_large");
    if (raw === "busy") return said(429, "rate_limited");
    const signed = Buffer.from(request.headers.get("x-hub-signature-256") ?? "");
    const wanted = Buffer.from(`sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`);
    if (signed.length !== wanted.length || !timingSafeEqual(signed, wanted)) {
      this.recent(this.bad, address).push(this.git.feed.now());
      return said(401, "bad_signature");
    }
    let body: unknown;
    try {
      body = JSON.parse(raw.toString("utf8"));
    } catch {
      return said(400, "bad_request");
    }
    if (typeof body !== "object" || body === null || Array.isArray(body)) return said(400, "bad_request");
    await this.apply(connection.id, connection.workspace_id, request.headers.get("x-github-event") ?? "", fields(body));
    return said(202);
  }

  private async apply(connectionId: string, workspaceId: string, event: string, body: Record<string, unknown>): Promise<void> {
    const { git } = this;
    await applyAll(git.feed, workspaceId, async (unit) => {
      const now = unit.now();
      const held = (await unit.db.query("SELECT last_delivery_at FROM git_connections WHERE id = $1", [connectionId])).rows[0];
      if (held === undefined) return;
      await unit.db.query("UPDATE git_connections SET last_delivery_at = $2 WHERE id = $1", [connectionId, now]);
      if (held.last_delivery_at === null) await gitChanged(unit, workspaceId);
      const repo = repoName(fields(body["repository"])["full_name"]);
      if (repo === null) return;
      if (event === "pull_request") {
        const data = pullOf(body["pull_request"], repo);
        if (data !== null) await applyPull(unit, workspaceId, git.host, data, connectionId, git.tell);
        return;
      }
      const at: Record<string, unknown> = { check_suite: fields(body["check_suite"])["head_sha"], check_run: fields(body["check_run"])["head_sha"], workflow_run: fields(body["workflow_run"])["head_sha"], status: body["sha"] };
      const sha = Object.hasOwn(at, event) ? word(at[event], 64) : "";
      if (sha === "") return;
      // A signal only: what the checks say is asked for once this is committed.
      const queued = await unit.db.query(
        "UPDATE pulls SET check_next = $5, check_tries = 0 WHERE workspace_id = $1 AND host = $2 AND repo_key = $3 AND head_sha = $4 AND state IN ('open', 'draft') " +
          "AND EXISTS (SELECT 1 FROM pull_links l WHERE l.pull_id = pulls.id)",
        [workspaceId, git.host, repo.toLowerCase(), sha, now],
      );
      if (queued.rowCount !== 0) unit.due();
    });
  }
}
