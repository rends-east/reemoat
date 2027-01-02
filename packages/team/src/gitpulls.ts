import type pg from "pg";
import { actorSight, authorOf, enterActor, type Actor } from "./actor.js";
import { transaction } from "./db.js";
import { moveByPulls } from "./edits.js";
import { lockWorkspaces, type Feed, type Unit } from "./feed.js";
import { ask, GitFailure, pullOf, repoName, type PullData } from "./gitapi.js";
import { listedOn, openToken, watched, type Git } from "./gitconnections.js";
import { mayMoveTo, pathName, settingsOf, type GithubSettings } from "./gitrepos.js";
import { processOf } from "./boards.js";
import { applyEvent, hostOf, portless, readPull } from "./gitservers.js";
import { record } from "./history.js";
import type { Tell } from "./members.js";
import { badRequest, newId, notFound, Refusal } from "./refusal.js";
import { need, taskCondition, type Sight } from "./sight.js";
import { heldTask } from "./tasks.js";
import { isFinal } from "./statuses.js";
import { withoutTail } from "@reemoat/protocol";

const SNAPSHOT_AGE_MS = 60_000;
export const STALE_MS = 30 * 60_000;
const LOOK_MS = 5_000;
const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";
const CLOSERS = "close|closes|closed|fix|fixes|fixed|resolve|resolves|resolved";

const isOpen = (state: string): boolean => state === "open" || state === "draft";
const time = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

export interface Checks {
  total: number;
  passed: number;
  failed: number;
  running: number;
  failedNames: string[];
  conclusion: "passed" | "failed" | "pending" | null;
}

const NO_CHECKS: Checks = { total: 0, passed: 0, failed: 0, running: 0, failedNames: [], conclusion: null };

export function pullView(row: pg.QueryResultRow, now: number): Record<string, unknown> {
  const available = row.snapshot_sha !== null && row.snapshot_sha === row.head_sha;
  const stale = available && row.provider === "github" && isOpen(row.state) && now - Number(row.snapshot_at) > STALE_MS;
  return {
    id: row.id,
    provider: row.provider,
    repo: row.repo,
    number: row.number,
    title: row.title,
    state: row.state,
    url: row.url,
    branch: row.branch,
    headSha: row.head_sha,
    author: row.author,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    mergedAt: time(row.merged_at),
    closedAt: time(row.closed_at),
    additions: row.additions,
    deletions: row.deletions,
    changedFiles: row.changed_files,
    checks: { available, stale, ...(available ? (row.checks as Checks) : NO_CHECKS) },
    mergeable: available ? row.mergeable : null,
    mergeState: available ? row.merge_state : null,
  };
}

function codes(prefix: string, text: string, after = false): number[] {
  const code = `${prefix}-(\\d{1,9})(?![\\p{L}\\p{N}_])`;
  const found = text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}_])${after ? `(?:${CLOSERS})(?::\\s*|\\s+)` : ""}${code}`, "giu"));
  return [...found].map((one) => Number(one[1]));
}

const linkedTasks = async (db: pg.PoolClient, pullId: string): Promise<string[]> =>
  (await db.query("SELECT task_id FROM pull_links WHERE pull_id = $1 ORDER BY at, task_id", [pullId])).rows.map((row) => row.task_id as string);

export function pullsChanged(unit: Unit, workspaceId: string, taskId: string): void {
  unit.due();
  unit.defer(`pulls ${taskId}`, async () => {
    const task = (await unit.db.query("SELECT project_id FROM tasks WHERE id = $1", [taskId])).rows[0];
    if (task !== undefined) await unit.emit(workspaceId, "pulls.changed", { taskId }, { project: task.project_id });
  });
}

export interface AutoComplete {
  state: "none" | "terminal" | "workspace_disabled" | "issue_disabled" | "not_in_workflow" | "at_target" | "waiting" | "not_merged" | "all_merged";
  pullIds: string[];
  targetStatus: string | null;
  enabled: boolean;
  issueDisabled: boolean;
}

export async function autoComplete(db: pg.PoolClient, workspaceId: string, taskId: string, settings: GithubSettings): Promise<AutoComplete> {
  const task = (await db.query("SELECT status, category, project_id, pr_auto_complete_disabled AS off FROM tasks WHERE id = $1 AND workspace_id = $2", [taskId, workspaceId])).rows[0];
  const pulls = (await db.query("SELECT p.id, p.state FROM pull_links l JOIN pulls p ON p.id = l.pull_id WHERE l.task_id = $1 ORDER BY p.created_at, p.id", [taskId])).rows;
  const muted = !settings.enabled && pulls.length > 0;
  const target = !muted && settings.mergeStatus !== "none" && (await mayMoveTo(db, workspaceId, settings.mergeStatus)) ? settings.mergeStatus : null;
  const said = (state: AutoComplete["state"]): AutoComplete => ({ state, pullIds: pulls.map((row) => row.id as string), targetStatus: target, enabled: target !== null, issueDisabled: task.off });
  if (pulls.length === 0) return said("none");
  if (isFinal(task.category)) return said("terminal");
  if (target === null) return said("workspace_disabled");
  if (task.off) return said("issue_disabled");
  if (task.status !== target && !(await processOf(db, workspaceId, task.project_id)).steps.some((step) => step.status === target)) return said("not_in_workflow");
  if (task.status === target) return said("at_target");
  if (pulls.some((row) => isOpen(row.state))) return said("waiting");
  return said(pulls.every((row) => row.state === "merged") ? "all_merged" : "not_merged");
}

export async function judge(unit: Unit, workspaceId: string, taskId: string, tell: Tell): Promise<void> {
  const { github } = await settingsOf(unit.db, workspaceId);
  const said = await autoComplete(unit.db, workspaceId, taskId, github);
  const merged = said.state === "not_in_workflow" && (await unit.db.query("SELECT 1 FROM pull_links l JOIN pulls p ON p.id = l.pull_id WHERE l.task_id = $1 AND p.state <> 'merged'", [taskId])).rowCount === 0;
  if (said.state !== "all_merged" && !merged) return;
  const numbers = (await unit.db.query("SELECT number FROM pulls WHERE id = ANY($1) ORDER BY number", [said.pullIds])).rows.map((row) => row.number as number);
  await moveByPulls(unit, workspaceId, taskId, said.targetStatus as string, numbers, tell);
}

const judgeLater = (unit: Unit, workspaceId: string, taskId: string, tell: Tell): void => unit.defer(`judge ${taskId}`, () => judge(unit, workspaceId, taskId, tell));

const namedIn = (prefix: string, title: string, branch: string, body: string): number[] => [...codes(prefix, title), ...codes(prefix, branch), ...codes(prefix, `${title}\n${body}`, true)];

export async function ambiguous(db: pg.PoolClient, workspaceIds: string[], data: PullData): Promise<boolean> {
  let holding = 0;
  for (const workspaceId of workspaceIds) {
    const { prefix, github } = await settingsOf(db, workspaceId);
    if (!github.enabled || !github.autoLink) continue;
    const found = await db.query("SELECT 1 FROM tasks WHERE workspace_id = $1 AND number = ANY($2) LIMIT 1", [workspaceId, namedIn(prefix, data.title, data.branch, data.body)]);
    if (found.rowCount !== 0) holding += 1;
  }
  return holding > 1;
}

async function runTasks(db: pg.PoolClient, pull: pg.QueryResultRow): Promise<Set<string>> {
  if (pull.head_repo !== pull.repo_key || pull.branch === "") return new Set();
  const { rows } = await db.query(
    "SELECT DISTINCT task_id FROM runs WHERE workspace_id = $1 AND task_id IS NOT NULL AND ((handover->>'branch' = $2 AND lower(handover->>'repo') = $3) " +
      "OR EXISTS (SELECT 1 FROM json_array_elements(repositories) e WHERE e->>'branch' = $2 AND (e->>'commits')::numeric > 0 AND lower(regexp_replace(e->>'repository', ':[0-9]+(?=/|$)', '')) = $3))",
    [pull.workspace_id, pull.branch, `${portless(pull.host)}/${pull.repo_key}`],
  );
  return new Set(rows.map((row) => row.task_id as string));
}

async function reconcile(unit: Unit, pull: pg.QueryResultRow, ambiguous = false): Promise<string[]> {
  const workspaceId = pull.workspace_id as string;
  const { prefix, github } = await settingsOf(unit.db, workspaceId);
  if (!github.enabled || !github.autoLink) return [];
  const numbers = ambiguous ? [] : namedIn(prefix, pull.title, pull.branch, pull.body);
  const named = await unit.db.query("SELECT id FROM tasks WHERE workspace_id = $1 AND number = ANY($2)", [workspaceId, numbers]);
  const byText = new Set(named.rows.map((row) => row.id as string));
  const byRun = await runTasks(unit.db, pull);
  const banned = new Set((await unit.db.query("SELECT task_id FROM pull_bans WHERE pull_id = $1", [pull.id])).rows.map((row) => row.task_id as string));
  const held = new Map((await unit.db.query("SELECT task_id, manual, run FROM pull_links WHERE pull_id = $1", [pull.id])).rows.map((row) => [row.task_id as string, row]));
  const moved: string[] = [];
  const trusted = pull.head_repo === pull.repo_key || pull.insider === true;
  for (const taskId of new Set([...byText, ...byRun])) {
    const link = held.get(taskId);
    if (link !== undefined) {
      if (byRun.has(taskId) && !link.run) await unit.db.query("UPDATE pull_links SET run = true WHERE task_id = $1 AND pull_id = $2", [taskId, pull.id]);
    } else if (!banned.has(taskId) && (trusted || byRun.has(taskId))) {
      await unit.db.query("INSERT INTO pull_links (workspace_id, task_id, pull_id, run, at) VALUES ($1, $2, $3, $4, $5)", [workspaceId, taskId, pull.id, byRun.has(taskId), unit.now()]);
      moved.push(taskId);
    }
  }
  if (isOpen(pull.state) || ambiguous) {
    for (const [taskId, link] of held) {
      if (link.manual || link.run || byText.has(taskId) || byRun.has(taskId)) continue;
      await unit.db.query("DELETE FROM pull_links WHERE task_id = $1 AND pull_id = $2", [taskId, pull.id]);
      moved.push(taskId);
    }
  }
  return moved;
}

export async function queueCheck(db: pg.PoolClient, pullId: string, now: number): Promise<void> {
  await db.query(
    "UPDATE pulls SET check_next = $2, check_tries = 0 WHERE id = $1 AND provider = 'github' AND state IN ('open', 'draft') AND snapshot_sha IS DISTINCT FROM head_sha AND EXISTS (SELECT 1 FROM pull_links WHERE pull_id = $1)",
    [pullId, now],
  );
}

const SHOWN = ["title", "body", "state", "url", "branch", "head_sha", "head_repo", "author", "created_at", "merged_at", "closed_at", "additions", "deletions", "changed_files", "insider"];

export async function applyPull(
  unit: Unit,
  workspaceId: string,
  host: string,
  data: PullData,
  via: string | null,
  tell: Tell,
  more: { provider?: string; ambiguous?: boolean } = {},
): Promise<pg.QueryResultRow> {
  const provider = more.provider ?? "github";
  const key = data.repo.toLowerCase();
  const old = (await unit.db.query("SELECT * FROM pulls WHERE workspace_id = $1 AND host = $2 AND repo_key = $3 AND number = $4", [workspaceId, host, key, data.number])).rows[0];
  if (old !== undefined && Number(old.updated_at) > data.updatedAt) return old;
  if (old?.via?.startsWith("ghi_") && via?.startsWith("gc_") && (await unit.db.query("SELECT 1 FROM git_installations WHERE id = $1", [old.via])).rowCount !== 0) return old;
  const sized = provider !== "gitlab" || old?.head_sha === data.headSha ? old : undefined;
  const merged = old?.state === "merged";
  const values = [
    data.title,
    data.body,
    merged ? "merged" : data.state,
    data.url,
    data.branch,
    data.headSha,
    data.headRepo?.toLowerCase() ?? null,
    data.author,
    data.createdAt,
    data.mergedAt ?? (merged ? time(old.merged_at) : null),
    data.closedAt ?? (merged ? time(old.closed_at) : null),
    data.additions ?? sized?.additions ?? 0,
    data.deletions ?? sized?.deletions ?? 0,
    data.changedFiles ?? sized?.changed_files ?? 0,
    data.insider === true,
  ];
  const id = (old?.id as string | undefined) ?? newId("pr");
  const set = SHOWN.map((name, i) => `${name} = $${i + 10}`).join(", ");
  const { rows } = await unit.db.query(
    `INSERT INTO pulls (id, workspace_id, provider, host, repo, repo_key, number, updated_at, via, ${SHOWN.join(", ")}) ` +
      `VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, ${SHOWN.map((_, i) => `$${i + 10}`).join(", ")}) ` +
      `ON CONFLICT (workspace_id, host, repo_key, number) DO UPDATE SET updated_at = $8, via = COALESCE($9, pulls.via), provider = $3, repo = $5, ${set} RETURNING *`,
    [id, workspaceId, provider, host, data.repo, key, data.number, data.updatedAt, via, ...values],
  );
  const pull = rows[0] as pg.QueryResultRow;
  const differs = old === undefined || SHOWN.some((name) => name !== "body" && String(old[name]) !== String(pull[name]));
  const moved = await reconcile(unit, pull, more.ambiguous);
  if (provider === "gitlab" && (old === undefined || Number(old.updated_at) !== data.updatedAt || old.head_sha !== data.headSha)) {
    await unit.db.query("UPDATE pulls SET check_next = $2 WHERE id = $1", [pull.id, unit.now()]);
  }
  const linked = await linkedTasks(unit.db, pull.id);
  await queueCheck(unit.db, pull.id, unit.now());
  if (differs || moved.length > 0) for (const taskId of new Set([...linked, ...moved])) pullsChanged(unit, workspaceId, taskId);
  else unit.due();
  if ((await settingsOf(unit.db, workspaceId)).github.enabled) {
    const first = pull.state === "merged" && !merged;
    for (const taskId of new Set([...moved, ...(first ? linked : [])])) judgeLater(unit, workspaceId, taskId, tell);
  }
  return pull;
}

export async function linkRun(unit: Unit, workspaceId: string, repo: string, branch: string, tell: Tell): Promise<void> {
  const { rows } = await unit.db.query("SELECT * FROM pulls WHERE workspace_id = $1 AND regexp_replace(host, ':[0-9]+(?=/|$)', '') || '/' || repo_key = $2 AND branch = $3 AND head_repo = repo_key", [workspaceId, repo.toLowerCase(), branch]);
  for (const pull of rows) {
    const moved = await reconcile(unit, pull);
    await queueCheck(unit.db, pull.id, unit.now());
    for (const taskId of moved) {
      pullsChanged(unit, workspaceId, taskId);
      judgeLater(unit, workspaceId, taskId, tell);
    }
  }
}

export async function stampHead(db: pg.PoolClient, runId: string, taskId: string): Promise<void> {
  await db.query(
    "UPDATE runs SET head = (SELECT p.head_sha FROM pull_links l JOIN pulls p ON p.id = l.pull_id WHERE l.task_id = $2 ORDER BY p.state IN ('open', 'draft') DESC, p.updated_at DESC, p.id LIMIT 1) WHERE id = $1",
    [runId, taskId],
  );
}

export async function headMoved(db: pg.PoolClient, run: pg.QueryResultRow): Promise<boolean> {
  const { rows } = await db.query(
    "SELECT p.head_sha FROM pull_links l JOIN pulls p ON p.id = l.pull_id WHERE l.task_id = $1 ORDER BY p.state IN ('open', 'draft') DESC, p.updated_at DESC, p.id LIMIT 1",
    [run.task_id],
  );
  return (rows[0]?.head_sha ?? null) !== run.head;
}

async function autoLink(db: pg.PoolClient, workspaceId: string, github: GithubSettings): Promise<{ active: boolean; reason: string | null }> {
  const { rows } = await db.query(
    "SELECT 1 FROM git_connections WHERE workspace_id = $1 UNION ALL SELECT 1 FROM git_installations WHERE workspace_id = $1",
    [workspaceId],
  );
  if (rows.length === 0) return { active: false, reason: "no_integration" };
  return github.enabled && github.autoLink ? { active: true, reason: null } : { active: false, reason: "disabled" };
}

async function taskAnswer(db: pg.PoolClient, sight: Sight, taskId: string, now: number): Promise<Record<string, unknown>> {
  const { prefix, github } = await settingsOf(db, sight.workspaceId);
  const number = (await db.query("SELECT number FROM tasks WHERE id = $1", [taskId])).rows[0].number as number;
  const { rows } = await db.query("SELECT p.*, l.manual, l.run AS by_run FROM pull_links l JOIN pulls p ON p.id = l.pull_id WHERE l.task_id = $1 ORDER BY p.created_at DESC, p.id DESC", [taskId]);
  const source = (row: pg.QueryResultRow): string => {
    if (row.manual) return "manual";
    if (codes(prefix, row.title).includes(number)) return "title";
    if (codes(prefix, row.branch).includes(number)) return "branch";
    return row.by_run ? "run" : "auto";
  };
  return {
    pulls: rows.map((row) => ({ ...pullView(row, now), source: source(row) })),
    autoComplete: await autoComplete(db, sight.workspaceId, taskId, github),
    autoLink: await autoLink(db, sight.workspaceId, github),
  };
}

export async function taskPulls(git: Git, workspaceId: string, actor: Actor, taskId: string): Promise<Record<string, unknown>> {
  const now = git.feed.now();
  const answer = await transaction(
    git.pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      await heldTask(db, sight, taskId);
      return taskAnswer(db, sight, taskId, now);
    },
    reading,
  );
  const asked = await git.pool.query(
    "UPDATE pulls SET check_next = $2, check_tries = 0 WHERE id IN (SELECT pull_id FROM pull_links WHERE task_id = $1) AND state IN ('open', 'draft') " +
      "AND provider = 'github' AND (snapshot_sha IS DISTINCT FROM head_sha OR snapshot_at < $3) AND (check_at IS NULL OR check_at <= $4) AND check_next IS NULL",
    [taskId, now, now - SNAPSHOT_AGE_MS, now - LOOK_MS],
  );
  if (asked.rowCount !== 0) git.feed.onDue();
  return answer;
}

export async function allPulls(git: Git, workspaceId: string, actor: Actor): Promise<{ pulls: unknown[] }> {
  return transaction(
    git.pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      const params: unknown[] = [workspaceId];
      const { rows } = await db.query(
        'SELECT t.id AS "taskId", p.id, p.state, p.number, p.title, p.url FROM pull_links l JOIN pulls p ON p.id = l.pull_id JOIN tasks t ON t.id = l.task_id ' +
          `WHERE l.workspace_id = $1 AND ${taskCondition(sight, params, "t.project_id")} ORDER BY p.created_at DESC, p.id DESC, t.number`,
        params,
      );
      return { pulls: rows };
    },
    reading,
  );
}

async function held(unit: Unit, workspaceId: string, actor: Actor, taskId: string): Promise<Sight> {
  const sight = await enterActor(unit, workspaceId, actor);
  need(sight, "owner", "admin", "member");
  await heldTask(unit.db, sight, taskId);
  return sight;
}

async function linkIn(unit: Unit, workspaceId: string, actor: Actor, taskId: string, pull: pg.QueryResultRow, tell: Tell): Promise<void> {
  const link = (await unit.db.query("SELECT manual FROM pull_links WHERE task_id = $1 AND pull_id = $2", [taskId, pull.id])).rows[0];
  const lifted = await unit.db.query("DELETE FROM pull_bans WHERE task_id = $1 AND pull_id = $2", [taskId, pull.id]);
  if (link?.manual === true && lifted.rowCount === 0) return;
  await unit.db.query(
    "INSERT INTO pull_links (workspace_id, task_id, pull_id, manual, at) VALUES ($1, $2, $3, true, $4) ON CONFLICT (task_id, pull_id) DO UPDATE SET manual = true",
    [workspaceId, taskId, pull.id, unit.now()],
  );
  await record(unit, workspaceId, taskId, { type: "person", id: actor.userId }, "pr_linked", { pullId: pull.id, repo: pull.repo, number: pull.number });
  await queueCheck(unit.db, pull.id, unit.now());
  pullsChanged(unit, workspaceId, taskId);
  await judge(unit, workspaceId, taskId, tell);
}

function addressed(git: Git, url: string): { repo: string; number: number } | null {
  const web = new URL(git.webUrl);
  let parsed: URL;
  try {
    parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`);
  } catch {
    return null;
  }
  if (parsed.host.toLowerCase() !== web.host.toLowerCase() || !["http:", "https:"].includes(parsed.protocol)) return null;
  const match = /^\/([^/]+)\/([^/]+)\/pull\/(\d{1,9})(\/.*)?$/.exec(parsed.pathname);
  const repo = match === null ? null : repoName(`${match[1]}/${match[2]}`);
  return repo === null ? null : { repo, number: Number((match as RegExpExecArray)[3]) };
}

async function keyFor(git: Git, workspaceId: string, repo: string): Promise<{ token: string; via: string } | null> {
  const lists = async (row: pg.QueryResultRow): Promise<boolean> => (await watched(git.pool, row)).repos.includes(repo.toLowerCase());
  const owner = repo.split("/")[0]?.toLowerCase();
  const installed = (await git.pool.query("SELECT * FROM git_installations WHERE workspace_id = $1 AND lower(account) = $2 ORDER BY created_at, id", [workspaceId, owner])).rows[0];
  if (installed !== undefined && git.app.browses && (await lists(installed))) {
    try {
      return { token: await git.app.token(git, Number(installed.installation_id), LOOK_MS), via: installed.id };
    } catch {}
  }
  const connection = (await git.pool.query("SELECT * FROM git_connections WHERE workspace_id = $1 AND instance_url = $2", [workspaceId, git.webUrl])).rows[0];
  if (connection === undefined || !(await lists(connection))) return null;
  const token = openToken(git, connection);
  return token === null ? null : { token, via: connection.id };
}

async function fetched(git: Git, workspaceId: string, repo: string, number: number): Promise<{ data: PullData; via: string | null } | null> {
  const key = await keyFor(git, workspaceId, repo);
  try {
    const answer = await ask(git.apiUrl, `/repos/${repo}/pulls/${number}`, key?.token ?? null, { ms: LOOK_MS });
    const data = pullOf(answer.body, null) ?? pullOf(answer.body, repo);
    return data === null || data.number !== number ? null : { data, via: key?.via ?? null };
  } catch {
    return null;
  }
}

interface Elsewhere {
  connection: pg.QueryResultRow;
  repo: string;
  number: number;
}

async function elsewhere(db: pg.PoolClient, workspaceId: string, url: string): Promise<Elsewhere | null> {
  const { rows } = await db.query("SELECT * FROM git_connections WHERE workspace_id = $1 AND provider <> 'github' ORDER BY created_at, id", [workspaceId]);
  for (const connection of rows) {
    const at = new URL(connection.instance_url);
    let given: URL;
    try {
      given = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `${at.protocol}//${url}`);
    } catch {
      return null;
    }
    const folder = `${withoutTail(at.pathname, "/")}/`;
    if (given.host !== at.host || !given.pathname.startsWith(folder)) continue;
    const match = /^(.+?)\/(?:pulls|-\/merge_requests)\/(\d{1,9})(\/.*)?$/.exec(given.pathname.slice(folder.length));
    const repo = match === null ? null : (connection.provider === "gitlab" ? pathName : repoName)(match[1]);
    if (match !== null && repo !== null) return { connection, repo, number: Number(match[2]) };
  }
  return null;
}

async function readElsewhere(git: Git, { connection, repo, number }: Elsewhere): Promise<PullData | null> {
  const token = openToken(git, connection);
  if (token === null || !(await listedOn(git.pool, connection)).includes(repo.toLowerCase())) return null;
  try {
    return await readPull(git.outside, connection, token, repo, number, LOOK_MS);
  } catch (error) {
    if (!(error instanceof GitFailure)) throw error;
    return null;
  }
}

export async function linkPull(git: Git, workspaceId: string, actor: Actor, taskId: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { pullId, url } = body;
  const named = typeof url === "string" ? addressed(git, url.trim()) : null;
  if (pullId === undefined && (typeof url !== "string" || url.trim() === "")) throw badRequest("url or pullId is required");
  if (pullId !== undefined && typeof pullId !== "string") throw badRequest("pullId must be a string");
  const other = pullId === undefined && named === null ? await transaction(git.pool, (db) => elsewhere(db, workspaceId, (url as string).trim()), reading) : null;
  if (pullId === undefined && named === null && other === null) throw badRequest("that is not a pull request's address");
  const find = async (db: pg.PoolClient): Promise<pg.QueryResultRow | undefined> => {
    if (typeof pullId === "string") return (await db.query("SELECT * FROM pulls WHERE workspace_id = $1 AND id = $2", [workspaceId, pullId])).rows[0];
    const at = named === null ? [workspaceId, hostOf(other!.connection.instance_url), other!.repo.toLowerCase(), other!.number] : [workspaceId, git.host, named.repo.toLowerCase(), named.number];
    return (await db.query("SELECT * FROM pulls WHERE workspace_id = $1 AND host = $2 AND repo_key = $3 AND number = $4", at)).rows[0];
  };
  const known = await git.feed.write(async (unit) => {
    await held(unit, workspaceId, actor, taskId);
    return (await find(unit.db)) !== undefined;
  });
  if (!known && typeof pullId === "string") throw notFound();
  const asked = known || named === null ? null : await fetched(git, workspaceId, named.repo, named.number);
  const told = known || other === null ? null : await readElsewhere(git, other);
  if (!known && asked === null && told === null) throw new Refusal(404, "pull_not_seen", "that pull request cannot be read: its repository is not listed, or no account sees it");
  return git.feed.write(async (unit) => {
    const sight = await held(unit, workspaceId, actor, taskId);
    let pull = await find(unit.db);
    if (pull === undefined && asked !== null) pull = await applyPull(unit, workspaceId, git.host, asked.data, asked.via, git.tell);
    if (pull === undefined && told !== null && other !== null) {
      await applyEvent(unit, git, other.connection, { pull: told, system: false });
      pull = await find(unit.db);
    }
    if (pull === undefined) throw notFound();
    await linkIn(unit, workspaceId, actor, taskId, pull, git.tell);
    return taskAnswer(unit.db, sight, taskId, unit.now());
  });
}

export async function unlinkPull(git: Git, workspaceId: string, actor: Actor, taskId: string, pullId: string): Promise<Record<string, unknown>> {
  return git.feed.write(async (unit) => {
    const sight = await held(unit, workspaceId, actor, taskId);
    const pull = (await unit.db.query("SELECT * FROM pulls WHERE workspace_id = $1 AND id = $2", [workspaceId, pullId])).rows[0];
    if (pull === undefined) throw notFound();
    const banned = await unit.db.query("INSERT INTO pull_bans (task_id, pull_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [taskId, pullId]);
    const gone = await unit.db.query("DELETE FROM pull_links WHERE task_id = $1 AND pull_id = $2", [taskId, pullId]);
    if (banned.rowCount !== 0 || gone.rowCount !== 0) {
      await record(unit, workspaceId, taskId, { type: "person", id: actor.userId }, "pr_unlinked", { pullId, repo: pull.repo, number: pull.number });
      pullsChanged(unit, workspaceId, taskId);
      await judge(unit, workspaceId, taskId, git.tell);
    }
    return taskAnswer(unit.db, sight, taskId, unit.now());
  });
}

export async function setAutoComplete(git: Git, workspaceId: string, actor: Actor, taskId: string, disabled: unknown): Promise<Record<string, unknown>> {
  return git.feed.write(async (unit) => {
    const sight = await held(unit, workspaceId, actor, taskId);
    if (typeof disabled !== "boolean") throw badRequest("disabled must be true or false");
    const changed = await unit.db.query("UPDATE tasks SET pr_auto_complete_disabled = $2 WHERE id = $1 AND pr_auto_complete_disabled <> $2", [taskId, disabled]);
    if (changed.rowCount !== 0) {
      await record(unit, workspaceId, taskId, authorOf(actor), "pr_auto_complete_changed", { disabled });
      pullsChanged(unit, workspaceId, taskId);
    }
    return taskAnswer(unit.db, sight, taskId, unit.now());
  });
}

export async function lockHolders(unit: Unit, installationId: number): Promise<pg.QueryResultRow[]> {
  const holding = "SELECT * FROM git_installations WHERE installation_id = $1 ORDER BY workspace_id";
  const before = (await unit.db.query(holding, [installationId])).rows;
  const locked = new Set(await lockWorkspaces(unit.db, before.map((row) => row.workspace_id as string)));
  return (await unit.db.query(holding, [installationId])).rows.filter((row) => locked.has(row.workspace_id));
}

export async function applyAll(feed: Feed, workspaceId: string, work: (unit: Unit) => Promise<void>): Promise<void> {
  await feed.write(async (unit) => {
    if ((await lockWorkspaces(unit.db, [workspaceId])).length !== 0) await work(unit);
  });
}
