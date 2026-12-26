import type pg from "pg";
import { ask, fields, GitFailure, items, pullOf, word, type PullData } from "./gitapi.js";
import { gitChanged, openToken, watched, type Git } from "./gitconnections.js";
import { applyAll, applyPull, pullsChanged, STALE_MS, type Checks } from "./gitpulls.js";

/** What is asked for by the clock: repositories that may have lost a delivery, and the checks of linked pull requests. */

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const SOON_MS = 2 * MINUTE_MS;
const LATER_MS = 15 * MINUTE_MS;
const DENIED_MS = 60 * MINUTE_MS;
const READ_MS = 10 * MINUTE_MS;
const AGAIN_MS = [30_000, MINUTE_MS, 2 * MINUTE_MS, 5 * MINUTE_MS];
const AGAIN_MAX = 12;
const PAGES = 5;
const PER_PAGE = 50;
const REPOS_A_PASS = 10;
const CHECKS_A_PASS = 20;
const READS_A_SWEEP = 20;
const NAMES_MAX = 20;
const PASSED = new Set(["success", "neutral", "skipped"]);
const FAILED = new Set(["failure", "cancelled", "timed_out", "action_required", "startup_failure", "stale", "error"]);

export class GitSync {
  private passing: Promise<void> | null = null;
  private again = false;
  private stopped = false;

  private constructor(private readonly git: Git) {}

  static create(git: Git): GitSync {
    return new GitSync(git);
  }

  /** One pass at a time; asking during one makes another follow. */
  kick(): void {
    if (this.stopped) return;
    if (this.passing !== null) {
      this.again = true;
      return;
    }
    this.passing = this.pass()
      .catch((error: unknown) => this.git.onWarning(`git: ${String(error)}`))
      .then(() => {
        this.passing = null;
        const more = this.again;
        this.again = false;
        if (more) this.kick();
      });
  }

  async close(): Promise<void> {
    this.stopped = true;
    await this.passing;
  }

  private async pass(): Promise<void> {
    const { rows } = await this.git.pool.query("SELECT * FROM git_connections ORDER BY created_at, id");
    let room = REPOS_A_PASS;
    for (const connection of rows) {
      if (this.stopped) return;
      const token = openToken(this.git, connection);
      if (token !== null) room -= await this.sweep(connection, token, room);
    }
    await this.checks();
  }

  /** The due repositories of one connection; answers how many were taken. */
  private async sweep(connection: pg.QueryResultRow, token: string, room: number): Promise<number> {
    const { git } = this;
    const now = git.feed.now();
    const { repos, more } = await watched(git.pool, connection, git.host);
    if (more !== connection.too_many) {
      await applyAll(git.feed, connection.workspace_id, async (unit) => {
        await unit.db.query("UPDATE git_connections SET too_many = $2 WHERE id = $1", [connection.id, more]);
        await gitChanged(unit, connection.workspace_id);
      });
    }
    await git.pool.query("DELETE FROM git_repos WHERE connection_id = $1 AND NOT repo = ANY($2)", [connection.id, repos]);
    await git.pool.query("INSERT INTO git_repos (connection_id, repo) SELECT id, r FROM git_connections, unnest($2::text[]) r WHERE id = $1 ON CONFLICT DO NOTHING", [connection.id, repos]);
    if (room <= 0 || (connection.blocked_until !== null && Number(connection.blocked_until) > now)) return 0;
    const interval = connection.last_delivery_at === null || Number(connection.last_delivery_at) <= now - DAY_MS ? SOON_MS : LATER_MS;
    const claimed = await git.pool.query(
      "UPDATE git_repos SET due_at = $3 WHERE connection_id = $1 AND repo IN (SELECT repo FROM git_repos WHERE connection_id = $1 AND due_at <= $2 ORDER BY due_at, repo LIMIT $4) RETURNING *",
      [connection.id, now, now + interval, room],
    );
    for (const repo of claimed.rows) {
      if (this.stopped) break;
      try {
        await this.repository(connection, token, repo);
      } catch (error) {
        if (!(error instanceof GitFailure)) throw error;
        await this.failed(connection, repo.repo, error);
        if (error.reason === "unauthorized" || error.reason === "rate_limited") break;
      }
    }
    return claimed.rows.length;
  }

  private async failed(connection: pg.QueryResultRow, repo: string | null, error: GitFailure): Promise<void> {
    const now = this.git.feed.now();
    await applyAll(this.git.feed, connection.workspace_id, async (unit) => {
      const held = (await unit.db.query("SELECT problem FROM git_connections WHERE id = $1 AND token = $2", [connection.id, connection.token])).rows[0];
      if (held === undefined) return;
      const whole = error.reason === "unauthorized" || error.reason === "rate_limited";
      let changed = whole && held.problem !== error.reason;
      if (whole) {
        const until = now + (error.reason === "unauthorized" ? DENIED_MS : error.waitMs);
        await unit.db.query("UPDATE git_connections SET problem = $2, blocked_until = $3, last_polled_at = $4 WHERE id = $1", [connection.id, error.reason, until, now]);
        // What was claimed and not read is due again once the wait is over.
        await unit.db.query("UPDATE git_repos SET due_at = $2 WHERE connection_id = $1", [connection.id, until]);
      } else if (repo !== null) {
        const was = await unit.db.query("SELECT 1 FROM git_repos WHERE connection_id = $1 AND repo = $2 AND problem IS DISTINCT FROM $3", [connection.id, repo, error.message]);
        changed = was.rowCount !== 0;
        await unit.db.query("UPDATE git_repos SET problem = $3 WHERE connection_id = $1 AND repo = $2", [connection.id, repo, error.message]);
        await unit.db.query("UPDATE git_connections SET last_polled_at = $2 WHERE id = $1", [connection.id, now]);
      }
      if (changed) await gitChanged(unit, connection.workspace_id);
    });
  }

  private async repository(connection: pg.QueryResultRow, token: string, held: pg.QueryResultRow): Promise<void> {
    const { git } = this;
    const repo = held.repo as string;
    const since = Number(connection.created_at);
    const mark = held.mark === null ? null : Number(held.mark);
    const found: PullData[] = [];
    let etag = held.etag as string | null;
    for (let page = 1; page <= PAGES; page += 1) {
      const answer = await ask(git.apiUrl, `/repos/${repo}/pulls?state=all&sort=updated&direction=desc&per_page=${PER_PAGE}&page=${page}`, token, page === 1 ? { etag } : {});
      if (answer.body === null) break;
      if (page === 1) etag = answer.etag;
      const read = items(answer.body);
      const pulls = read.map((one) => pullOf(one, null) ?? pullOf(one, repo)).filter((one): one is PullData => one !== null);
      found.push(...pulls);
      const oldest = pulls.at(-1)?.updatedAt ?? 0;
      // The first look goes on for open ones, which may be old.
      if (read.length < PER_PAGE || (mark !== null && oldest < mark)) break;
    }
    const wanted = found.filter((one) => (mark === null ? one.state === "open" || one.state === "draft" || one.updatedAt >= since : one.updatedAt >= mark));
    const newest = found.reduce((most, one) => Math.max(most, one.updatedAt), mark ?? since);

    const linked = await git.pool.query(
      "SELECT number FROM pulls WHERE workspace_id = $1 AND host = $2 AND repo_key = $3 AND state IN ('open', 'draft') AND NOT number = ANY($4) " +
        "AND (read_at IS NULL OR read_at <= $5) AND EXISTS (SELECT 1 FROM pull_links l WHERE l.pull_id = pulls.id) ORDER BY read_at NULLS FIRST LIMIT $6",
      [connection.workspace_id, git.host, repo, found.map((one) => one.number), git.feed.now() - READ_MS, READS_A_SWEEP],
    );
    const alone: PullData[] = [];
    for (const row of linked.rows) {
      const answer = await ask(git.apiUrl, `/repos/${repo}/pulls/${row.number}`, token);
      const data = pullOf(answer.body, null) ?? pullOf(answer.body, repo);
      if (data !== null) alone.push(data);
    }

    await applyAll(git.feed, connection.workspace_id, async (unit) => {
      const now = unit.now();
      const still = (await unit.db.query("SELECT problem FROM git_connections WHERE id = $1 AND token = $2", [connection.id, connection.token])).rows[0];
      if (still === undefined) return;
      // Oldest first, so what is newest has the last word.
      for (const data of [...wanted].reverse()) {
        if (data.state === "merged" && (data.mergedAt ?? 0) < since) {
          const known = await unit.db.query("SELECT 1 FROM pulls WHERE workspace_id = $1 AND host = $2 AND repo_key = $3 AND number = $4", [connection.workspace_id, git.host, repo, data.number]);
          if (known.rowCount === 0) continue;
        }
        await applyPull(unit, connection.workspace_id, git.host, data, connection.id, git.tell);
      }
      for (const data of alone) {
        await applyPull(unit, connection.workspace_id, git.host, data, connection.id, git.tell);
        await unit.db.query("UPDATE pulls SET read_at = $5 WHERE workspace_id = $1 AND host = $2 AND repo_key = $3 AND number = $4", [connection.workspace_id, git.host, repo, data.number, now]);
      }
      const cleared = await unit.db.query("UPDATE git_repos SET problem = NULL WHERE connection_id = $1 AND repo = $2 AND problem IS NOT NULL", [connection.id, repo]);
      await unit.db.query("UPDATE git_repos SET etag = $3, mark = $4 WHERE connection_id = $1 AND repo = $2", [connection.id, repo, etag, newest]);
      await unit.db.query("UPDATE git_connections SET last_polled_at = $2, problem = NULL, blocked_until = NULL WHERE id = $1", [connection.id, now]);
      if (still.problem !== null || cleared.rowCount !== 0) await gitChanged(unit, connection.workspace_id);
    });
  }

  private async checks(): Promise<void> {
    const { git } = this;
    const now = git.feed.now();
    const awaited = (what: string): string =>
      `EXISTS (SELECT 1 FROM pull_links l JOIN wakeups w ON w.task_id = l.task_id WHERE l.pull_id = p.id AND w.enabled AND w.condition->>'pr' = '${what}')`;
    // What events and views asked for, and the sweeps for what was never told.
    const { rows } = await git.pool.query(
      "SELECT p.id FROM pulls p WHERE p.state IN ('open', 'draft') AND EXISTS (SELECT 1 FROM pull_links l WHERE l.pull_id = p.id) " +
        "AND EXISTS (SELECT 1 FROM git_connections c WHERE c.workspace_id = p.workspace_id AND (c.blocked_until IS NULL OR c.blocked_until <= $1)) AND (p.check_next <= $1 OR " +
        "(p.check_next IS NULL AND (((p.snapshot_sha IS DISTINCT FROM p.head_sha OR p.checks->>'conclusion' IS NULL OR p.checks->>'conclusion' = 'pending') AND (p.check_at IS NULL OR p.check_at <= $2)) " +
        `OR ((p.check_at IS NULL OR p.check_at <= $3) AND ${awaited("conflicts")}) OR ((p.check_at IS NULL OR p.check_at <= $4) AND ${awaited("checks_finished")})))) ` +
        "ORDER BY p.check_next NULLS LAST, p.check_at NULLS FIRST LIMIT $5",
      [now, now - 10 * MINUTE_MS, now - 5 * MINUTE_MS, now - 2 * MINUTE_MS, CHECKS_A_PASS],
    );
    for (const row of rows) {
      if (this.stopped) return;
      await this.check(row.id);
    }
  }

  /** The connection that may read this pull request: the one that keeps it, else one whose lists name its repository. */
  private async reader(pull: pg.QueryResultRow): Promise<pg.QueryResultRow | null> {
    if (pull.host !== this.git.host) return null;
    const { rows } = await this.git.pool.query("SELECT * FROM git_connections WHERE workspace_id = $1 AND instance_url = $2", [pull.workspace_id, this.git.webUrl]);
    const connection = rows[0];
    if (connection === undefined) return null;
    if (pull.via === connection.id) return connection;
    return (await watched(this.git.pool, connection, this.git.host)).repos.includes(pull.repo_key) ? connection : null;
  }

  private async check(pullId: string): Promise<void> {
    const { git } = this;
    // Taken before asking: a reason that comes during the call asks once more.
    const pull = (await git.pool.query("UPDATE pulls SET check_next = NULL, check_at = $2 WHERE id = $1 RETURNING *", [pullId, git.feed.now()])).rows[0];
    if (pull === undefined) return;
    const connection = await this.reader(pull);
    const token = connection === null ? null : openToken(git, connection);
    if (connection === null || token === null || (connection.blocked_until !== null && Number(connection.blocked_until) > git.feed.now())) return;
    let read: Awaited<ReturnType<GitSync["snapshot"]>>;
    try {
      read = await this.snapshot(pull, token);
    } catch (error) {
      if (!(error instanceof GitFailure)) throw error;
      // The snapshot held stays; only what stops the whole key is said.
      if (error.reason === "unauthorized" || error.reason === "rate_limited") await this.failed(connection, null, error);
      return;
    }
    if (read === null) return;
    const { checks, mergeable, mergeState, sizes } = read;
    await applyAll(git.feed, pull.workspace_id, async (unit) => {
      const now = unit.now();
      const held = (await unit.db.query("SELECT * FROM pulls WHERE id = $1", [pullId])).rows[0];
      if (held === undefined || held.head_sha !== pull.head_sha) return;
      const before = [held.snapshot_sha, held.checks, held.mergeable, held.merge_state, held.additions, held.deletions, held.changed_files];
      const after = [pull.head_sha, checks, mergeable, mergeState, sizes[0] ?? held.additions, sizes[1] ?? held.deletions, sizes[2] ?? held.changed_files];
      const unsettled = checks.running > 0 || mergeable === "unknown";
      const again = unsettled && held.check_tries < AGAIN_MAX ? now + (AGAIN_MS[Math.min(held.check_tries, AGAIN_MS.length - 1)] as number) : null;
      await unit.db.query(
        "UPDATE pulls SET snapshot_sha = $2, checks = $3, mergeable = $4, merge_state = $5, additions = $6, deletions = $7, changed_files = $8, snapshot_at = $9, " +
          "check_next = COALESCE(check_next, $10), check_tries = CASE WHEN $11 THEN check_tries + 1 ELSE 0 END WHERE id = $1",
        [pullId, after[0], JSON.stringify(checks), mergeable, mergeState, after[4], after[5], after[6], now, again, unsettled],
      );
      unit.due();
      if (JSON.stringify(before) === JSON.stringify(after) && now - Number(held.snapshot_at) <= STALE_MS) return;
      const links = await unit.db.query("SELECT task_id FROM pull_links WHERE pull_id = $1", [pullId]);
      for (const link of links.rows) pullsChanged(unit, pull.workspace_id, link.task_id);
    });
  }

  /** Null where the head is no longer the one asked about. */
  private async snapshot(pull: pg.QueryResultRow, token: string): Promise<{ checks: Checks; mergeable: string; mergeState: string; sizes: (number | undefined)[] } | null> {
    const api = this.git.apiUrl;
    const repo = `/repos/${pull.repo}`;
    const at = encodeURIComponent(pull.head_sha);
    const one = fields((await ask(api, `${repo}/pulls/${pull.number}`, token)).body);
    if (word(fields(one["head"])["sha"], 64) !== pull.head_sha) return null;
    const runs: Record<string, unknown>[] = [];
    for (let page = 1; page <= PAGES; page += 1) {
      const read = items(fields((await ask(api, `${repo}/commits/${at}/check-runs?per_page=100&page=${page}`, token)).body)["check_runs"]);
      runs.push(...read);
      if (read.length < 100) break;
    }
    const statuses = items(fields((await ask(api, `${repo}/commits/${at}/status?per_page=100`, token)).body)["statuses"]);
    const replaced = await this.replaced(`${repo}/actions/runs?head_sha=${at}&per_page=100`, token);
    const results: [string, string][] = [
      ...runs.filter((run) => !replaced.has(fields(run["check_suite"])["id"])).map((run): [string, string] => [word(run["name"], 200), word(run["conclusion"] ?? run["status"], 40)]),
      ...statuses.map((status): [string, string] => [word(status["context"], 200), word(status["state"], 40)]),
    ];
    const failed = results.filter(([, result]) => FAILED.has(result));
    const passed = results.filter(([, result]) => PASSED.has(result)).length;
    const running = results.length - failed.length - passed;
    const checks: Checks = {
      total: results.length,
      passed,
      failed: failed.length,
      running,
      failedNames: failed.slice(0, NAMES_MAX).map(([name]) => name),
      conclusion: failed.length > 0 ? "failed" : running > 0 ? "pending" : results.length > 0 ? "passed" : null,
    };
    const state = word(one["mergeable_state"], 40);
    const size = (value: unknown): number | undefined => (typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined);
    return {
      checks,
      mergeable: one["mergeable"] === true ? "mergeable" : one["mergeable"] === false ? "conflicting" : "unknown",
      mergeState: state === "" ? "unknown" : state,
      sizes: [size(one["additions"]), size(one["deletions"]), size(one["changed_files"])],
    };
  }

  /** The suites of cancelled runs that a newer run of the same workflow and event took the place of. */
  private async replaced(path: string, token: string): Promise<Set<unknown>> {
    let read: Record<string, unknown>[];
    try {
      read = items(fields((await ask(this.git.apiUrl, path, token)).body)["workflow_runs"]);
    } catch (error) {
      // Without the right to read them a cancelled run stays failed.
      if (error instanceof GitFailure && error.reason === "bad_answer") return new Set();
      throw error;
    }
    const newest = new Map<string, number>();
    const key = (run: Record<string, unknown>): string => `${String(run["workflow_id"])} ${String(run["event"])}`;
    for (const run of read) newest.set(key(run), Math.max(newest.get(key(run)) ?? 0, Number(run["run_number"] ?? 0)));
    return new Set(read.filter((run) => run["conclusion"] === "cancelled" && Number(run["run_number"] ?? 0) < (newest.get(key(run)) as number)).map((run) => run["check_suite_id"]));
  }
}
