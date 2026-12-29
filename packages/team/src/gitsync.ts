import type pg from "pg";
import { lockWorkspaces } from "./feed.js";
import { ask, fields, GitFailure, items, pullOf, repoName, word, type PullData } from "./gitapi.js";
import { gitChanged, hubListed, openToken, watched, WATCHED_MAX, type Git } from "./gitconnections.js";
import { ambiguous, applyAll, applyPull, lockHolders, pullsChanged, STALE_MS, type Checks } from "./gitpulls.js";
import { applyCheck, applyEvent, hostOf, listPulls, readChecks, readPull, sizeOf } from "./gitservers.js";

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
const SIZES_A_PASS = 10;
const RECHECKS_A_PASS = 10;
const NAMES_MAX = 20;
const PASSED = new Set(["success", "neutral", "skipped"]);
const FAILED = new Set(["failure", "cancelled", "timed_out", "action_required", "startup_failure", "stale", "error"]);

/** A key that reads GitHub repositories: a connection's token, or an installation of the app. */
interface Source {
  row: pg.QueryResultRow;
  table: "git_connections" | "git_installations";
  repos: "git_repos" | "git_installation_repos";
  token: string;
  installationId: number | null;
  provider: string;
  /** What its pull requests are kept under. */
  host: string;
}

const bySource = (git: Git, row: pg.QueryResultRow, token: string): Source => ({ row, table: "git_connections", repos: "git_repos", token, installationId: null, provider: row.provider, host: row.provider === "github" ? git.host : hostOf(row.instance_url) });
const byInstallation = (git: Git, row: pg.QueryResultRow, token: string): Source => ({ row, table: "git_installations", repos: "git_installation_repos", token, installationId: Number(row.installation_id), provider: "github", host: git.host });
/** What stops a whole key; of a server of somebody's own, not reaching it too. */
const halts = (source: Source, error: GitFailure): boolean =>
  error.reason === "unauthorized" || error.reason === "rate_limited" || (source.provider !== "github" && error.reason !== "bad_answer");

export class GitSync {
  private passing: Promise<void> | null = null;
  private again = false;
  private stopped = false;
  private readonly seen = new Map<string, { at: number; repos: string[]; more: boolean }>();
  private readonly resting = new Map<string, number>();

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
    await this.rechecks();
    const { rows } = await this.git.pool.query("SELECT * FROM git_connections ORDER BY created_at, id");
    let room = REPOS_A_PASS;
    for (const connection of rows) {
      if (this.stopped) return;
      const token = openToken(this.git, connection);
      if (token !== null) room -= await this.sweep(bySource(this.git, connection, token), await watched(this.git.pool, connection), room);
    }
    if (this.git.app.browses) {
      const installed = (await this.git.pool.query("SELECT * FROM git_installations ORDER BY last_polled_at NULLS FIRST, created_at, id")).rows;
      for (const row of installed) {
        if (this.stopped) return;
        room -= await this.installation(row, room);
      }
    }
    await this.sizes();
    await this.checks();
  }

  /** The repositories an installation sees stand for the watched ones; asked again every two minutes. */
  private async installation(row: pg.QueryResultRow, room: number): Promise<number> {
    const { git } = this;
    const now = git.feed.now();
    if ((row.blocked_until !== null && Number(row.blocked_until) > now) || (this.resting.get(row.id) ?? 0) > now) return 0;
    const id = Number(row.installation_id);
    let source: Source | null = null;
    try {
      source = byInstallation(git, row, await git.app.token(git, id));
      let held = this.seen.get(row.id);
      if (held === undefined || held.at <= now - SOON_MS) {
        const names: string[] = [];
        const body = fields((await ask(git.apiUrl, `/installation/repositories?per_page=${WATCHED_MAX}&page=1`, source.token)).body);
        const total = Number(body["total_count"]) || 0;
        for (const one of items(body["repositories"])) {
          const name = repoName(one["full_name"]);
          if (name !== null) names.push(name.toLowerCase());
        }
        held = { at: now, repos: names.slice(0, WATCHED_MAX), more: total > WATCHED_MAX };
        this.seen.set(row.id, held);
      }
      // What the workspace lists goes first: its account's own, and what the installation names.
      const owner = String(row.account).toLowerCase();
      const listed = (await hubListed(git, row.workspace_id)).filter((repo) => repo.split("/")[0] === owner || held.repos.includes(repo));
      return await this.sweep(source, { repos: [...new Set([...listed, ...held.repos])].slice(0, WATCHED_MAX), more: held.more }, room, listed);
    } catch (error) {
      if (!(error instanceof GitFailure)) throw error;
      if (error.reason === "unauthorized" && source !== null) await git.app.forget(id, source.token);
      this.resting.set(row.id, now + SOON_MS);
      const refused = error.reason === "bad_answer" && [401, 403, 404].includes(error.status);
      await this.failed(source ?? byInstallation(git, row, ""), null, refused ? new GitFailure("unauthorized", error.status) : error);
      return 0;
    }
  }

  /** The due repositories of one source; answers how many were taken. */
  private async sweep(source: Source, watching: { repos: string[]; more: boolean }, room: number, first: string[] = []): Promise<number> {
    const { git } = this;
    const { row, table, repos: held } = source;
    const now = git.feed.now();
    const { repos, more } = watching;
    if (more !== row.too_many) {
      await applyAll(git.feed, row.workspace_id, async (unit) => {
        await unit.db.query(`UPDATE ${table} SET too_many = $2 WHERE id = $1`, [row.id, more]);
        await gitChanged(unit, row.workspace_id);
      });
    }
    await git.pool.query(`DELETE FROM ${held} WHERE connection_id = $1 AND NOT repo = ANY($2)`, [row.id, repos]);
    await git.pool.query(`INSERT INTO ${held} (connection_id, repo) SELECT id, r FROM ${table}, unnest($2::text[]) r WHERE id = $1 ON CONFLICT DO NOTHING`, [row.id, repos]);
    if (room <= 0 || (row.blocked_until !== null && Number(row.blocked_until) > now)) return 0;
    const interval = row.last_delivery_at === null || Number(row.last_delivery_at) <= now - DAY_MS ? SOON_MS : LATER_MS;
    const claimed = await git.pool.query(
      `UPDATE ${held} SET due_at = $3 WHERE connection_id = $1 AND repo IN (SELECT repo FROM ${held} WHERE connection_id = $1 AND due_at <= $2 ORDER BY due_at, (repo = ANY($5)) DESC, repo LIMIT $4) RETURNING *`,
      [row.id, now, now + interval, room, first],
    );
    let renewed = false;
    for (let i = 0; i < claimed.rows.length; i += 1) {
      const repo = claimed.rows[i] as pg.QueryResultRow;
      if (this.stopped) break;
      try {
        await this.repository(source, repo);
      } catch (error) {
        if (!(error instanceof GitFailure)) throw error;
        // An installation's token that ran out early is taken anew, once.
        if (error.reason === "unauthorized" && source.installationId !== null && !renewed) {
          renewed = true;
          await git.app.forget(source.installationId, source.token);
          source.token = await git.app.token(git, source.installationId);
          i -= 1;
          continue;
        }
        await this.failed(source, repo.repo, error);
        if (halts(source, error)) break;
      }
    }
    return claimed.rows.length;
  }

  private async failed(source: Source, repo: string | null, error: GitFailure): Promise<void> {
    const now = this.git.feed.now();
    const { row, table, repos } = source;
    await applyAll(this.git.feed, row.workspace_id, async (unit) => {
      const held = (await unit.db.query(`SELECT * FROM ${table} WHERE id = $1`, [row.id])).rows[0];
      if (held === undefined || (table === "git_connections" && held.token !== row.token)) return;
      const whole = halts(source, error);
      let changed = whole && held.problem !== error.reason;
      if (whole) {
        const until = now + (error.reason === "unauthorized" ? DENIED_MS : error.reason === "rate_limited" ? error.waitMs : SOON_MS);
        await unit.db.query(`UPDATE ${table} SET problem = $2, blocked_until = $3, last_polled_at = $4 WHERE id = $1`, [row.id, error.reason, until, now]);
        // What was claimed and not read is due again once the wait is over.
        await unit.db.query(`UPDATE ${repos} SET due_at = $2 WHERE connection_id = $1`, [row.id, until]);
      } else if (repo !== null) {
        const was = await unit.db.query(`SELECT 1 FROM ${repos} WHERE connection_id = $1 AND repo = $2 AND problem IS DISTINCT FROM $3`, [row.id, repo, error.message]);
        changed = was.rowCount !== 0;
        await unit.db.query(`UPDATE ${repos} SET problem = $3 WHERE connection_id = $1 AND repo = $2`, [row.id, repo, error.message]);
        await unit.db.query(`UPDATE ${table} SET last_polled_at = $2 WHERE id = $1`, [row.id, now]);
        // A server that answers is reached again, whatever it says of one repository.
        if (source.provider !== "github" && held.problem !== null) {
          await unit.db.query(`UPDATE ${table} SET problem = NULL, blocked_until = NULL WHERE id = $1`, [row.id]);
          changed = true;
        }
      }
      if (changed) await gitChanged(unit, row.workspace_id);
    });
  }

  /** GitHub is asked whether an installation said to be gone is gone. */
  private async rechecks(): Promise<void> {
    const { git } = this;
    if (!git.app.browses) return;
    const now = git.feed.now();
    const { rows } = await git.pool.query("SELECT * FROM git_rechecks WHERE due_at <= $1 ORDER BY due_at LIMIT $2", [now, RECHECKS_A_PASS]);
    for (const row of rows) {
      if (this.stopped) return;
      const id = Number(row.installation_id);
      const wait = AGAIN_MS[Math.min(row.tries, AGAIN_MS.length - 1)] as number;
      await git.pool.query("UPDATE git_rechecks SET due_at = $2, tries = tries + 1 WHERE installation_id = $1", [id, now + wait]);
      let gone = false;
      try {
        const read = fields((await ask(git.apiUrl, `/app/installations/${id}`, git.app.jwt(git.feed.now()))).body);
        gone = typeof read["suspended_at"] === "string";
      } catch (error) {
        if (!(error instanceof GitFailure)) throw error;
        if (error.status !== 404) continue;
        gone = true;
      }
      await git.feed.write(async (unit) => {
        if (gone) {
          const holders = await lockHolders(unit, id);
          await unit.db.query("DELETE FROM git_installations WHERE installation_id = $1", [id]);
          for (const holder of holders) await gitChanged(unit, holder.workspace_id);
        }
        await unit.db.query("DELETE FROM git_rechecks WHERE installation_id = $1", [id]);
      });
      if (gone) await git.app.forget(id);
    }
  }

  private async sizes(): Promise<void> {
    const { git } = this;
    const { rows } = await git.pool.query("UPDATE pulls SET check_next = NULL WHERE id IN (SELECT id FROM pulls WHERE provider = 'gitlab' AND check_next <= $1 ORDER BY check_next LIMIT $2) RETURNING *", [
      git.feed.now(),
      SIZES_A_PASS,
    ]);
    for (const pull of rows) {
      if (this.stopped) return;
      const connection = (await git.pool.query("SELECT * FROM git_connections WHERE id = $1 AND workspace_id = $2", [pull.via, pull.workspace_id])).rows[0];
      const token = connection === undefined ? null : openToken(git, connection);
      if (connection === undefined || token === null) continue;
      let size: [number, number, number] | null;
      try {
        size = await sizeOf(git.outside, connection, token, pull);
      } catch (error) {
        if (!(error instanceof GitFailure)) throw error;
        continue;
      }
      if (size === null) continue;
      await applyAll(git.feed, pull.workspace_id, async (unit) => {
        const set = await unit.db.query(
          "UPDATE pulls SET additions = $3, deletions = $4, changed_files = $5 WHERE id = $1 AND head_sha = $2 AND (additions, deletions, changed_files) IS DISTINCT FROM ($3::int, $4::int, $5::int)",
          [pull.id, pull.head_sha, ...size],
        );
        if (set.rowCount === 0) return;
        const links = await unit.db.query("SELECT task_id FROM pull_links WHERE pull_id = $1", [pull.id]);
        for (const link of links.rows) pullsChanged(unit, pull.workspace_id, link.task_id);
      });
    }
  }

  /** A repository's pull requests newest first, back to the mark; GitHub's answer may be that nothing changed. */
  private async list(source: Source, repo: string, mark: number | null, held: string | null): Promise<{ found: PullData[]; etag: string | null }> {
    const { git } = this;
    const { row, token } = source;
    const found: PullData[] = [];
    let etag = held;
    for (let page = 1; page <= PAGES; page += 1) {
      let pulls: PullData[];
      let more: boolean;
      if (source.provider === "github") {
        const answer = await ask(git.apiUrl, `/repos/${repo}/pulls?state=all&sort=updated&direction=desc&per_page=${PER_PAGE}&page=${page}`, token, page === 1 ? { etag } : {});
        if (answer.body === null) break;
        if (page === 1) etag = answer.etag;
        const read = items(answer.body);
        pulls = read.map((one) => pullOf(one, null) ?? pullOf(one, repo)).filter((one): one is PullData => one !== null);
        more = read.length >= PER_PAGE;
      } else ({ pulls, more } = await listPulls(git.outside, row, token, repo, page));
      found.push(...pulls);
      const oldest = pulls.at(-1)?.updatedAt ?? 0;
      // The first look goes on for open ones, which may be old.
      if (!more || (mark !== null && oldest < mark)) break;
    }
    return { found, etag };
  }

  private async one(source: Source, repo: string, number: number): Promise<PullData | null> {
    if (source.provider !== "github") return readPull(this.git.outside, source.row, source.token, repo, number);
    const answer = await ask(this.git.apiUrl, `/repos/${repo}/pulls/${number}`, source.token);
    return pullOf(answer.body, null) ?? pullOf(answer.body, repo);
  }

  private async repository(source: Source, held: pg.QueryResultRow): Promise<void> {
    const { git } = this;
    const { row: connection, table } = source;
    const repo = held.repo as string;
    // These servers say whole seconds: what was made in the second of connecting is from after it.
    const since = Math.floor(Number(connection.created_at) / 1_000) * 1_000;
    const mark = held.mark === null ? null : Number(held.mark);
    const { found, etag } = await this.list(source, repo, mark, held.etag as string | null);
    const open = (one: PullData): boolean => one.state === "open" || one.state === "draft";
    const wanted = found.filter((one) => (mark === null ? open(one) || one.updatedAt >= since : one.updatedAt >= mark));
    // The host's times alone: its clock and ours need not agree.
    const newest = found.reduce((most, one) => Math.max(most, one.updatedAt), mark ?? 0);

    const linked = await git.pool.query(
      "SELECT number FROM pulls WHERE workspace_id = $1 AND host = $2 AND repo_key = $3 AND state IN ('open', 'draft') AND NOT number = ANY($4) " +
        "AND (read_at IS NULL OR read_at <= $5) AND EXISTS (SELECT 1 FROM pull_links l WHERE l.pull_id = pulls.id) ORDER BY read_at NULLS FIRST LIMIT $6",
      [connection.workspace_id, source.host, repo, found.map((one) => one.number), git.feed.now() - READ_MS, READS_A_SWEEP],
    );
    const alone: PullData[] = [];
    for (const row of linked.rows) {
      const data = await this.one(source, repo, row.number);
      if (data !== null) alone.push(data);
    }

    await git.feed.write(async (unit) => {
      const installation = source.installationId;
      // An installation in several workspaces is weighed against all of them, locked in one order.
      const holders = installation === null ? [] : await lockHolders(unit, installation);
      if (installation === null && (await lockWorkspaces(unit.db, [connection.workspace_id])).length === 0) return;
      const now = unit.now();
      const still = (await unit.db.query(`SELECT * FROM ${table} WHERE id = $1`, [connection.id])).rows[0];
      if (still === undefined || (table === "git_connections" && still.token !== connection.token)) return;
      const apply = async (data: PullData): Promise<void> => {
        if (source.provider !== "github") return applyEvent(unit, git, connection, { pull: data, system: false });
        const several = holders.length > 1 && (await ambiguous(unit.db, holders.map((one) => one.workspace_id), data));
        await applyPull(unit, connection.workspace_id, git.host, data, connection.id, git.tell, { ambiguous: several });
      };
      // Oldest first, so what is newest has the last word.
      for (const data of [...wanted].reverse()) {
        // A closed one at the mark is news only of one held: else it may be from before the account came.
        if ((data.state === "merged" && (data.mergedAt ?? 0) < since) || (!open(data) && data.updatedAt === mark)) {
          const known = await unit.db.query("SELECT 1 FROM pulls WHERE workspace_id = $1 AND host = $2 AND repo_key = $3 AND number = $4", [connection.workspace_id, source.host, repo, data.number]);
          if (known.rowCount === 0) continue;
        }
        await apply(data);
      }
      for (const data of alone) {
        await apply(data);
        await unit.db.query("UPDATE pulls SET read_at = $5 WHERE workspace_id = $1 AND host = $2 AND repo_key = $3 AND number = $4", [connection.workspace_id, source.host, repo, data.number, now]);
      }
      const cleared = await unit.db.query(`UPDATE ${source.repos} SET problem = NULL WHERE connection_id = $1 AND repo = $2 AND problem IS NOT NULL`, [connection.id, repo]);
      await unit.db.query(`UPDATE ${source.repos} SET etag = $3, mark = $4 WHERE connection_id = $1 AND repo = $2`, [connection.id, repo, etag, newest]);
      await unit.db.query(`UPDATE ${table} SET last_polled_at = $2, problem = NULL, blocked_until = NULL WHERE id = $1`, [connection.id, now]);
      // The first answer of a repository is news too: it was waiting.
      if (mark === null || still.problem !== null || cleared.rowCount !== 0) await gitChanged(unit, connection.workspace_id);
    });
  }

  private async checks(): Promise<void> {
    const { git } = this;
    const now = git.feed.now();
    const awaited = (what: string): string =>
      `EXISTS (SELECT 1 FROM pull_links l JOIN wakeups w ON w.task_id = l.task_id WHERE l.pull_id = p.id AND w.enabled AND w.condition->>'pr' = '${what}')`;
    // What events and views asked for, and the sweeps for what was never told.
    const { rows } = await git.pool.query(
      "SELECT p.id FROM pulls p WHERE p.provider = 'github' AND p.state IN ('open', 'draft') AND EXISTS (SELECT 1 FROM pull_links l WHERE l.pull_id = p.id) " +
        "AND (EXISTS (SELECT 1 FROM git_connections c WHERE c.workspace_id = p.workspace_id AND (c.blocked_until IS NULL OR c.blocked_until <= $1)) " +
        "OR EXISTS (SELECT 1 FROM git_installations i WHERE i.workspace_id = p.workspace_id AND (i.blocked_until IS NULL OR i.blocked_until <= $1))) AND (p.check_next <= $1 OR " +
        "(p.check_next IS NULL AND (((p.snapshot_sha IS DISTINCT FROM p.head_sha OR p.checks->>'conclusion' IS NULL OR p.checks->>'conclusion' = 'pending') AND (p.check_at IS NULL OR p.check_at <= $2)) " +
        `OR ((p.check_at IS NULL OR p.check_at <= $3) AND ${awaited("conflicts")}) OR ((p.check_at IS NULL OR p.check_at <= $4) AND ${awaited("checks_finished")})))) ` +
        "ORDER BY p.check_next NULLS LAST, p.check_at NULLS FIRST LIMIT $5",
      [now, now - 10 * MINUTE_MS, now - 5 * MINUTE_MS, now - 2 * MINUTE_MS, CHECKS_A_PASS],
    );
    for (const row of rows) {
      if (this.stopped) return;
      await this.check(row.id);
    }
    await this.serverChecks(now);
  }

  /** Checks of another server's linked pull requests: at once for a new head, then by whether they are finished. */
  private async serverChecks(now: number): Promise<void> {
    const { git } = this;
    const { rows } = await git.pool.query(
      "SELECT p.id FROM pulls p JOIN git_connections c ON c.id = p.via AND c.workspace_id = p.workspace_id WHERE c.provider <> 'github' AND p.state IN ('open', 'draft') AND p.head_sha <> '' " +
        "AND (c.blocked_until IS NULL OR c.blocked_until <= $1) AND EXISTS (SELECT 1 FROM pull_links l WHERE l.pull_id = p.id) AND (p.checked_sha IS DISTINCT FROM p.head_sha OR p.check_at IS NULL " +
        "OR p.check_at <= CASE WHEN p.snapshot_sha = p.head_sha AND p.checks->>'conclusion' IN ('passed', 'failed') THEN $2::bigint ELSE $3::bigint END) ORDER BY p.check_at NULLS FIRST LIMIT $4",
      [now, now - 10 * MINUTE_MS, now - 2 * MINUTE_MS, CHECKS_A_PASS],
    );
    for (const { id } of rows) {
      if (this.stopped) return;
      const pull = (await git.pool.query("UPDATE pulls SET check_at = $2, checked_sha = head_sha WHERE id = $1 RETURNING *", [id, now])).rows[0];
      const connection = pull === undefined ? undefined : (await git.pool.query("SELECT * FROM git_connections WHERE id = $1", [pull.via])).rows[0];
      const token = connection === undefined ? null : openToken(git, connection);
      // One refusal of this pass has stopped the key for the rest of them.
      if (connection === undefined || token === null || Number(connection.blocked_until ?? 0) > now) continue;
      const source = bySource(git, connection, token);
      try {
        const read = await readChecks(git.outside, connection, token, pull, now);
        if (read.length === 0) continue;
        await applyAll(git.feed, pull.workspace_id, async (unit) => {
          const still = (await unit.db.query("SELECT token FROM git_connections WHERE id = $1", [connection.id])).rows[0];
          if (still?.token !== connection.token) return;
          for (const check of read) await applyCheck(unit, connection, check);
        });
      } catch (error) {
        if (!(error instanceof GitFailure)) throw error;
        if (halts(source, error)) await this.failed(source, null, error);
      }
    }
  }

  /** The key that may read this pull request: the one that keeps it, else one whose lists name its repository. */
  private async reader(pull: pg.QueryResultRow): Promise<Source | null> {
    const { git } = this;
    if (pull.host !== git.host) return null;
    const blocked = (row: pg.QueryResultRow): boolean => row.blocked_until !== null && Number(row.blocked_until) > git.feed.now();
    const installed = git.app.browses ? (await git.pool.query("SELECT * FROM git_installations WHERE workspace_id = $1 ORDER BY created_at, id", [pull.workspace_id])).rows : [];
    const { rows } = await git.pool.query("SELECT * FROM git_connections WHERE workspace_id = $1 AND instance_url = $2", [pull.workspace_id, git.webUrl]);
    const connection = rows[0];
    const lists = async (row: pg.QueryResultRow): Promise<boolean> => (await watched(git.pool, row)).repos.includes(pull.repo_key);
    let row = installed.find((one) => one.id === pull.via);
    if (row === undefined && connection !== undefined && (pull.via === connection.id || (await lists(connection)))) {
      const token = openToken(git, connection);
      if (token !== null) return blocked(connection) ? null : bySource(git, connection, token);
    }
    const owner = pull.repo_key.split("/")[0];
    row ??= installed.find((one) => String(one.account).toLowerCase() === owner);
    // A repository no list names is read only with the installation that brought it.
    if (row === undefined || blocked(row) || (row.id !== pull.via && !(await lists(row)))) return null;
    return byInstallation(git, row, await git.app.token(git, Number(row.installation_id)));
  }

  private async check(pullId: string): Promise<void> {
    const { git } = this;
    // Taken before asking: a reason that comes during the call asks once more.
    const pull = (await git.pool.query("UPDATE pulls SET check_next = NULL, check_at = $2 WHERE id = $1 RETURNING *", [pullId, git.feed.now()])).rows[0];
    if (pull === undefined) return;
    let source: Source | null;
    try {
      source = await this.reader(pull);
    } catch (error) {
      if (!(error instanceof GitFailure)) throw error;
      return;
    }
    if (source === null) return;
    let read: Awaited<ReturnType<GitSync["snapshot"]>>;
    try {
      read = await this.snapshot(pull, source.token).catch(async (error: unknown) => {
        if (!(error instanceof GitFailure) || error.reason !== "unauthorized" || source.installationId === null) throw error;
        await git.app.forget(source.installationId, source.token);
        source.token = await git.app.token(git, source.installationId);
        return this.snapshot(pull, source.token);
      });
    } catch (error) {
      if (!(error instanceof GitFailure)) throw error;
      // The snapshot held stays; only what stops the whole key is said.
      if (error.reason === "unauthorized" || error.reason === "rate_limited") await this.failed(source, null, error);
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
