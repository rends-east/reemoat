import type pg from "pg";
import { actorSight, type Actor } from "./actor.js";
import { transaction } from "./db.js";
import { ask, fields, GitFailure, items, repoName, word } from "./gitapi.js";
import type { Git } from "./gitconnections.js";
import { claimRepositories, namedBy, repoUrls } from "./gitrepos.js";
import { notFound, Refusal } from "./refusal.js";

/** The keys an agent's run works on GitHub with, as the server's App: held in memory alone, and ended with the run. */

const HOUR_MS = 60 * 60_000;
const ASKS = 12;
const PROBED = 20;
const SWEEP_MS = 2_000;
/** A run's keys are applied to addresses on this host alone, on the machine. */
const HOST = "github.com";
const UNSEEN = /^bad_answer (401|403|404)$/;
const PERMISSIONS = { contents: "write", pull_requests: "write", metadata: "read" };

interface Target {
  /** The installation's row: connected again is another. */
  row: string;
  installationId: number;
  repositories: string[];
  failing: boolean;
}

export interface Grant {
  token: string;
  expiresAt: number;
  repositories: string[];
}

/** The repositories this run is told of that the workspace's own installations cover, by installation. */
export async function runTargets(db: pg.PoolClient, git: Git, runId: string): Promise<Target[]> {
  if (!git.app.browses || git.app.slug === "") return [];
  const run = (
    await db.query(
      "SELECT r.workspace_id, COALESCE(t.project_id, p.project_id, r.lead_project, c.project_id, (SELECT k.project_id FROM checkins k WHERE k.chat_id = c.id)) AS project_id, " +
        "COALESCE(c.bot_group, false) AS grp, h.places, w.github->>'agentsAs' AS agents_as FROM runs r JOIN machines h ON h.id = r.machine_id JOIN workspaces w ON w.id = r.workspace_id LEFT JOIN tasks t ON t.id = r.task_id " +
        "LEFT JOIN firings f ON f.id = r.fire_id AND r.task_id IS NULL LEFT JOIN autopilots p ON p.id = f.autopilot_id LEFT JOIN chats c ON c.id = r.chat_id WHERE r.id = $1",
      [runId],
    )
  ).rows[0];
  // A group's chat is spoken to by people outside the workspace.
  if (run === undefined || run.grp === true || run.agents_as === "machine") return [];
  const installed = (await db.query("SELECT id, installation_id, account, problem FROM git_installations WHERE workspace_id = $1 ORDER BY created_at, id", [run.workspace_id])).rows;
  if (installed.length === 0) return [];
  // Any member writes a project's repositories, so a key opens only what staff listed for the workspace too.
  const hubRepo = (url: string): string | null => {
    const at = namedBy(url);
    return at?.host === HOST ? repoName(at.path) : null;
  };
  const allowed = new Set((await repoUrls(db, run.workspace_id, null)).map((url) => hubRepo(url)?.toLowerCase()));
  const seen = new Set<string>();
  const targets = new Map<string, Target>();
  // A machine that takes repositories itself may take any of them, not only those its agent is told of.
  const covered = run.places === true ? (await claimRepositories(db, run.workspace_id, run.project_id)).map((one) => one.url) : await repoUrls(db, run.workspace_id, run.project_id);
  for (const url of covered) {
    const named = hubRepo(url);
    if (named === null || !allowed.has(named.toLowerCase()) || seen.has(named.toLowerCase())) continue;
    const repo = named.toLowerCase();
    seen.add(repo);
    const known = (await db.query("SELECT connection_id, mark, problem FROM git_installation_repos WHERE repo = $1 AND connection_id = ANY($2)", [repo, installed.map((one) => one.id)])).rows;
    const owner = repo.split("/")[0];
    const usable = installed.filter((one) => !known.some((each) => each.connection_id === one.id && UNSEEN.test(each.problem ?? "")));
    const by = usable.find((one) => String(one.account).toLowerCase() === owner) ?? usable.find((one) => known.some((each) => each.connection_id === one.id && each.mark !== null && each.problem === null));
    if (by === undefined) continue;
    const target: Target = targets.get(by.id) ?? { row: by.id, installationId: Number(by.installation_id), repositories: [], failing: by.problem !== null };
    target.repositories.push(named);
    targets.set(by.id, target);
  }
  return [...targets.values()];
}

interface Held {
  token: string;
  /** The installation's row. */
  row: string;
  expiresAt: number;
}

export class RunKeys {
  /** By the hash of the run's own token: a later attempt is another. */
  private readonly held = new Map<string, Held[]>();
  private readonly asked = new Map<string, number[]>();
  private timer: NodeJS.Timeout | null = null;
  private sweeping: Promise<void> | null = null;
  private closed = false;

  private constructor(private readonly git: Git) {}

  static create(git: Git): RunKeys {
    return new RunKeys(git);
  }

  private admit(runId: string): void {
    const since = this.git.feed.now() - HOUR_MS;
    for (const [key, times] of this.asked) if ((times.at(-1) as number) <= since) this.asked.delete(key);
    const times = (this.asked.get(runId) ?? []).filter((at) => at > since);
    if (times.length >= ASKS) throw new Refusal(429, "too_many_requests", "this run has asked for its keys too often");
    this.asked.set(runId, [...times, this.git.feed.now()]);
  }

  async grants(workspaceId: string, runId: string, actor: Actor): Promise<{ bot: { name: string; email: string }; grants: Grant[] }> {
    const run = actor.run;
    if (run === null) throw new Refusal(403, "forbidden", "only a run asks for its keys");
    if (run.id !== runId) throw notFound();
    this.admit(runId);
    const targets = await transaction(
      this.git.pool,
      async (db) => {
        await actorSight(db, workspaceId, actor);
        return runTargets(db, this.git, runId);
      },
      "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
    );
    const grants: (Grant & { row: string })[] = [];
    try {
      for (const target of targets) {
        try {
          const { permissions } = await this.git.app.permissions(this.git, target.installationId);
          if (permissions["contents"] !== "write" || permissions["pull_requests"] !== "write") continue;
          const grant = await this.grant(target);
          if (grant !== null) grants.push({ ...grant, row: target.row });
        } catch (error) {
          // An installation GitHub no longer has gives nothing and spoils no other.
          if (!(error instanceof GitFailure) || error.status !== 404) throw error;
        }
      }
    } catch (error) {
      for (const one of grants) this.revoke(one.token);
      if (!(error instanceof GitFailure)) throw error;
      throw new Refusal(502, "git_unavailable", "GitHub did not give the keys");
    }
    this.keep(run.hash, grants);
    const slug = this.git.app.slug;
    const id = slug === "" ? null : await this.git.app.botId(this.git, grants[0]?.token ?? null);
    return {
      bot: { name: `${slug}[bot]`, email: `${id === null ? "" : `${id}+`}${slug}[bot]@users.noreply.github.com` },
      grants: grants.map(({ token, expiresAt, repositories }) => ({ token, expiresAt, repositories })),
    };
  }

  private async mint(installationId: number, repositories: string[]): Promise<Grant> {
    const body = { repositories: repositories.map((one) => one.split("/")[1]), permissions: PERMISSIONS };
    const answer = fields((await ask(this.git.apiUrl, `/app/installations/${installationId}/access_tokens`, this.git.app.jwt(this.git.feed.now()), { method: "POST", body })).body);
    const token = typeof answer["token"] === "string" ? answer["token"] : "";
    const expiresAt = Date.parse(String(answer["expires_at"] ?? ""));
    if (!/^[\x21-\x7e]+$/.test(token) || Number.isNaN(expiresAt)) throw new GitFailure("bad_answer", 201);
    const spelled = items(answer["repositories"]).map((one) => word(one["full_name"]));
    return { token, expiresAt, repositories: repositories.map((one) => spelled.find((full) => full.toLowerCase() === one.toLowerCase()) ?? one) };
  }

  private async offered(installationId: number, repositories: string[]): Promise<Grant | null> {
    try {
      return await this.mint(installationId, repositories);
    } catch (error) {
      if (error instanceof GitFailure && error.status === 422) return null;
      throw error;
    }
  }

  /** One name GitHub does not take refuses the whole ask, so each is then tried alone. */
  private async grant({ installationId, repositories }: Target): Promise<Grant | null> {
    const whole = await this.offered(installationId, repositories);
    if (whole !== null || repositories.length === 1) return whole;
    const taken: Grant[] = [];
    try {
      for (const repository of repositories.slice(0, PROBED)) {
        const one = await this.offered(installationId, [repository]);
        if (one !== null) taken.push(one);
      }
      if (taken.length <= 1) return taken.pop() ?? null;
      return await this.offered(installationId, taken.flatMap((one) => one.repositories));
    } finally {
      for (const one of taken) this.revoke(one.token);
    }
  }

  private keep(hash: string, grants: (Grant & { row: string })[]): void {
    if (grants.length === 0) return;
    if (this.closed) return;
    this.held.set(hash, [...(this.held.get(hash) ?? []), ...grants.map(({ token, row, expiresAt }) => ({ token, row, expiresAt }))]);
    // A run ends in many places, so what still holds is asked rather than told.
    this.timer ??= setInterval(() => {
      this.sweeping ??= this.sweep()
        .catch((error: unknown) => this.git.onWarning(`git: ${String(error)}`))
        .finally(() => (this.sweeping = null));
    }, SWEEP_MS);
  }

  private async sweep(): Promise<void> {
    const now = this.git.feed.now();
    const all = [...this.held].flatMap(([hash, keys]) => keys.map((key) => ({ hash, key })));
    const { rows } = await this.git.pool.query(
      "SELECT k.n::int AS n FROM unnest($1::text[], $2::text[]) WITH ORDINALITY AS k(hash, installation, n) WHERE EXISTS (SELECT 1 FROM runs r JOIN workspaces w ON w.id = r.workspace_id " +
        "JOIN git_installations i ON i.workspace_id = r.workspace_id AND i.id = k.installation WHERE r.token_hash = k.hash AND r.status IN ('claimed', 'waiting_folder', 'running') " +
        "AND w.github->>'agentsAs' IS DISTINCT FROM 'machine')",
      [all.map((one) => one.hash), all.map((one) => one.key.row)],
    );
    const stands = new Set(rows.map((row) => row.n as number));
    all.forEach(({ hash, key }, at) => {
      const over = key.expiresAt <= now;
      if (!over && stands.has(at + 1)) return;
      const left = (this.held.get(hash) ?? []).filter((one) => one !== key);
      if (left.length === 0) this.held.delete(hash);
      else this.held.set(hash, left);
      if (!over) this.revoke(key.token);
    });
    if (this.held.size === 0) this.stop();
  }

  private revoke(token: string): void {
    void ask(this.git.apiUrl, "/installation/token", token, { method: "DELETE" }).catch(() => {
      this.git.onWarning("git: a run's key could not be ended and lasts its hour out");
    });
  }

  private stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  async close(): Promise<void> {
    this.closed = true;
    this.stop();
    await this.sweeping;
  }
}
