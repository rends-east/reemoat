import type pg from "pg";
import { fields, GitFailure, items, repoName, word, type Fields, type PullData, type PullState } from "./gitapi.js";
import type { Git } from "./gitconnections.js";
import type { GitOutside } from "./gitoutside.js";
import { applyPull, pullsChanged, type Checks } from "./gitpulls.js";
import { coveringOf, pathName } from "./gitrepos.js";
import type { Unit } from "./feed.js";
import { badRequest } from "./refusal.js";

/** GitLab, Gitea and Forgejo: what their hooks say and the little that is asked of them. */

export const SERVERS = ["gitlab", "gitea", "forgejo"] as const;
export type ServerKind = (typeof SERVERS)[number];
export const isServer = (value: unknown): value is ServerKind => (SERVERS as readonly unknown[]).includes(value);

const URL_MAX = 2_000;
const BODY_MAX = 64 * 1024;
const CHECKS_MAX = 100;
const SIZE_MS = 3_000;
const ACCESS_MS = 5_000;
const DIFF_PAGES = 5;

/** The instance's address as it is kept: scheme, host and the folder it is installed in. */
export function instanceOf(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw badRequest("instanceUrl must be the address of the server");
  }
  if (text.length > URL_MAX || (url.protocol !== "https:" && url.protocol !== "http:") || url.username !== "" || url.password !== "" || /[?#]/.test(text)) {
    throw badRequest("instanceUrl is an http or https address with no user, query or fragment");
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

/** What its pull requests are kept under. */
export function hostOf(instanceUrl: string): string {
  const url = new URL(instanceUrl);
  return `${url.host}${url.pathname.replace(/\/+$/, "")}`.toLowerCase();
}

/** A clone's address is read on a machine without its port. */
export const portless = (key: string): string => key.replace(/:\d+(?=\/|$)/, "");

const keyed = (provider: string, token: string): Record<string, string> => (provider === "gitlab" ? { "private-token": token } : { authorization: `token ${token}` });
const apiOf = (provider: string, instanceUrl: string): string => `${instanceUrl}/api/${provider === "gitlab" ? "v4" : "v1"}`;

export async function whoAmI(outside: GitOutside, provider: ServerKind, instanceUrl: string, token: string): Promise<string> {
  const user = fields(await outside.read(`${apiOf(provider, instanceUrl)}/user`, keyed(provider, token)));
  const account = word(user[provider === "gitlab" ? "username" : "login"]);
  if (account === "") throw new GitFailure("bad_answer", 200);
  return account;
}

const moment = (value: unknown): number | null => {
  const read = typeof value === "string" ? Date.parse(value) : Number.NaN;
  return Number.isNaN(read) ? null : read;
};

const whole = (value: unknown): number | undefined => (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 2_147_483_647 ? value : undefined);
const web = (value: unknown): string | null => {
  const url = word(value);
  return /^https?:\/\//.test(url) ? url : null;
};

function gitlabPull(body: Fields): PullData | null {
  const one = fields(body["object_attributes"]);
  const repo = pathName(fields(body["project"])["path_with_namespace"]);
  const number = whole(one["iid"]);
  const updatedAt = moment(one["updated_at"]);
  const url = web(one["url"]);
  if (repo === null || number === undefined || number < 1 || updatedAt === null || url === null) return null;
  const title = word(one["title"]);
  const draft = one["draft"] === true || one["work_in_progress"] === true || /^draft:/i.test(title);
  const state: PullState = one["state"] === "merged" ? "merged" : one["state"] === "closed" ? "closed" : draft ? "draft" : "open";
  return {
    repo,
    number,
    title,
    body: word(one["description"], BODY_MAX),
    state,
    url,
    branch: word(one["source_branch"]),
    headSha: word(fields(one["last_commit"])["id"], 64),
    headRepo: pathName(fields(one["source"])["path_with_namespace"]),
    author: word(fields(body["user"])["username"]),
    createdAt: moment(one["created_at"]) ?? updatedAt,
    updatedAt,
    mergedAt: null,
    closedAt: null,
  };
}

/** The one shape a hook's `pull_request`, a list and a reading of one are written in. */
function giteaPull(value: unknown, repository: unknown): PullData | null {
  const one = fields(value);
  const head = fields(one["head"]);
  const repo = pathName(repository);
  const number = whole(one["number"]);
  const updatedAt = moment(one["updated_at"]);
  const url = web(one["html_url"]);
  if (repo === null || number === undefined || number < 1 || updatedAt === null || url === null) return null;
  const title = word(one["title"]);
  const draft = one["draft"] === true || /^(wip:|\[wip\])/i.test(title);
  const mergedAt = moment(one["merged_at"]);
  const sizes = { additions: whole(one["additions"]), deletions: whole(one["deletions"]), changedFiles: whole(one["changed_files"]) };
  return {
    repo,
    number,
    title,
    body: word(one["body"], BODY_MAX),
    state: one["merged"] === true ? "merged" : one["state"] === "closed" ? "closed" : draft ? "draft" : "open",
    url,
    branch: word(head["ref"]),
    headSha: word(head["sha"], 64),
    headRepo: pathName(fields(head["repo"])["full_name"]),
    author: word(fields(one["user"])["login"]),
    createdAt: moment(one["created_at"]) ?? updatedAt,
    updatedAt,
    mergedAt,
    closedAt: moment(one["closed_at"]),
    ...(sizes.additions === undefined ? {} : { additions: sizes.additions }),
    ...(sizes.deletions === undefined ? {} : { deletions: sizes.deletions }),
    ...(sizes.changedFiles === undefined ? {} : { changedFiles: sizes.changedFiles }),
  };
}

/** A merge request as the API writes it, which is not how a hook does. */
function gitlabListed(one: Fields, asked: string): PullData | null {
  const number = whole(one["iid"]);
  const updatedAt = moment(one["updated_at"]);
  const url = web(one["web_url"]);
  if (number === undefined || number < 1 || updatedAt === null || url === null) return null;
  // Its full name keeps the case the address it was asked by has lost.
  const full = word(fields(one["references"])["full"]).split("!")[0] ?? "";
  const repo = full.toLowerCase() === asked ? full : asked;
  const title = word(one["title"]);
  const draft = one["draft"] === true || one["work_in_progress"] === true || /^draft:/i.test(title);
  const state: PullState = one["state"] === "merged" ? "merged" : one["state"] === "closed" ? "closed" : draft ? "draft" : "open";
  return {
    repo,
    number,
    title,
    body: word(one["description"], BODY_MAX),
    state,
    url,
    branch: word(one["source_branch"]),
    headSha: word(one["sha"], 64),
    // A fork's name is not said here.
    headRepo: one["source_project_id"] === one["target_project_id"] ? repo : null,
    author: word(fields(one["author"])["username"]),
    createdAt: moment(one["created_at"]) ?? updatedAt,
    updatedAt,
    mergedAt: moment(one["merged_at"]),
    closedAt: moment(one["closed_at"]),
  };
}

type Result = "passed" | "failed" | "running";

export interface Check {
  repo: string;
  sha: string;
  name: string;
  result: Result;
  /** A higher rank is a later thing; `at` orders two words of one rank. */
  rank: number;
  at: number;
}

function gitlabPipeline(one: Fields, repo: string, finished: unknown): Check | null {
  const sha = word(one["sha"], 64);
  const id = whole(one["id"]);
  const status = word(one["status"], 40);
  if (sha === "" || id === undefined || status === "") return null;
  const result: Result = status === "success" || status === "skipped" ? "passed" : status === "failed" || status === "canceled" ? "failed" : "running";
  return { repo, sha, name: "pipeline", result, rank: id, at: result === "running" ? 0 : (moment(finished) ?? 0) };
}

function gitlabCheck(body: Fields): Check | null {
  const one = fields(body["object_attributes"]);
  const repo = pathName(fields(body["project"])["path_with_namespace"]);
  return repo === null ? null : gitlabPipeline(one, repo, one["finished_at"]);
}

/** A status as a hook says it in `state` and a listing in `status`. */
function giteaStatus(one: Fields, repo: string, sha: string, said: unknown, now: number): Check | null {
  const state = word(said, 40);
  if (sha === "" || state === "") return null;
  const result: Result = state === "success" || state === "warning" || state === "skipped" ? "passed" : state === "failure" || state === "error" ? "failed" : "running";
  const at = moment(one["updated_at"]) ?? moment(one["created_at"]) ?? now;
  return { repo, sha, name: word(one["context"], 200), result, rank: at, at };
}

function giteaCheck(body: Fields, now: number): Check | null {
  const repo = pathName(fields(body["repository"])["full_name"]);
  return repo === null ? null : giteaStatus(body, repo, word(body["sha"], 64), body["state"], now);
}

/** A pull request's checks as the words held for its head make them; none leaves it with none. */
async function recompute(unit: Unit, connectionId: string, pull: pg.QueryResultRow): Promise<void> {
  const { rows } = await unit.db.query("SELECT result FROM git_checks WHERE connection_id = $1 AND repo_key = $2 AND sha = $3", [connectionId, pull.repo_key, pull.head_sha]);
  if (rows.length === 0 || pull.via !== connectionId) return;
  const count = (result: Result): number => rows.filter((row) => row.result === result).length;
  const [passed, failed, running] = [count("passed"), count("failed"), count("running")];
  const checks: Checks = { total: rows.length, passed, failed, running, failedNames: [], conclusion: failed > 0 ? "failed" : running > 0 ? "pending" : "passed" };
  const held = pull.checks as Checks | null;
  const same = pull.snapshot_sha === pull.head_sha && held !== null && held.total === checks.total && held.passed === passed && held.failed === failed && held.running === running;
  if (same) return;
  await unit.db.query("UPDATE pulls SET snapshot_sha = head_sha, checks = $2, snapshot_at = $3 WHERE id = $1", [pull.id, JSON.stringify(checks), unit.now()]);
  unit.due();
  const links = await unit.db.query("SELECT task_id FROM pull_links WHERE pull_id = $1", [pull.id]);
  for (const link of links.rows) pullsChanged(unit, pull.workspace_id, link.task_id);
}

export async function applyCheck(unit: Unit, connection: pg.QueryResultRow, check: Check): Promise<void> {
  const key = [connection.id, check.repo.toLowerCase(), check.sha, check.name];
  const old = (await unit.db.query("SELECT * FROM git_checks WHERE connection_id = $1 AND repo_key = $2 AND sha = $3 AND name = $4", key)).rows[0];
  if (old !== undefined) {
    const done = old.result !== "running";
    if (check.rank < Number(old.rank) || (check.rank === Number(old.rank) && done && (check.result === "running" || check.at < Number(old.at)))) return;
  } else {
    const held = await unit.db.query("SELECT 1 FROM git_checks WHERE connection_id = $1 AND repo_key = $2 AND sha = $3", key.slice(0, 3));
    if ((held.rowCount ?? 0) >= CHECKS_MAX) return;
  }
  await unit.db.query(
    "INSERT INTO git_checks (connection_id, repo_key, sha, name, result, rank, at) VALUES ($1, $2, $3, $4, $5, $6, $7) " +
      "ON CONFLICT (connection_id, repo_key, sha, name) DO UPDATE SET result = $5, rank = $6, at = $7",
    [...key, check.result, check.rank, check.at],
  );
  const pulls = await unit.db.query("SELECT * FROM pulls WHERE workspace_id = $1 AND via = $2 AND repo_key = $3 AND head_sha = $4", [connection.workspace_id, connection.id, key[1], check.sha]);
  for (const pull of pulls.rows) await recompute(unit, connection.id, pull);
}

export type ServerEvent = { pull: PullData; system: boolean } | { check: Check } | null;

/** What a delivery is about, read from a body whose sender has proved the connection's secret. */
export function eventOf(provider: string, headers: Headers, body: Fields, now: number): ServerEvent {
  if (provider === "gitlab") {
    const system = headers.get("x-gitlab-event") === "System Hook";
    if (body["object_kind"] === "merge_request") {
      const pull = gitlabPull(body);
      return pull === null ? null : { pull, system };
    }
    // A hook of the whole server carries no checks.
    const check = body["object_kind"] === "pipeline" && !system ? gitlabCheck(body) : null;
    return check === null ? null : { check };
  }
  const event = headers.get("x-gitea-event") ?? headers.get("x-forgejo-event") ?? "";
  if (event.startsWith("pull_request")) {
    const pull = giteaPull(body["pull_request"], fields(body["repository"])["full_name"]);
    return pull === null ? null : { pull, system: false };
  }
  const check = event === "status" ? giteaCheck(body, now) : null;
  return check === null ? null : { check };
}

/** A hook of the whole server speaks of every project: it counts for a listed one that our key reads. */
export async function systemAllowed(git: Git, connection: pg.QueryResultRow, token: string | null, repo: string): Promise<boolean | "unknown"> {
  const { rows: connections } = await git.pool.query("SELECT * FROM git_connections WHERE workspace_id = $1 ORDER BY created_at, id", [connection.workspace_id]);
  const listed = (await git.pool.query("SELECT repos FROM workspaces WHERE id = $1", [connection.workspace_id])).rows[0]?.repos as { url: string }[] | undefined;
  const named = (listed ?? []).some((one) => {
    const covered = coveringOf(one.url, connections);
    return covered !== null && covered.connection.id === connection.id && covered.repo.toLowerCase() === repo.toLowerCase();
  });
  if (!named) return false;
  if (token === null) return "unknown";
  try {
    await git.outside.read(`${apiOf("gitlab", connection.instance_url)}/projects/${encodeURIComponent(repo)}`, keyed("gitlab", token), ACCESS_MS);
    return true;
  } catch (error) {
    if (!(error instanceof GitFailure)) throw error;
    return error.reason === "unauthorized" || error.status === 403 || error.status === 404 ? false : "unknown";
  }
}

export async function applyEvent(unit: Unit, git: Git, connection: pg.QueryResultRow, event: NonNullable<ServerEvent>): Promise<void> {
  if ("check" in event) return applyCheck(unit, connection, event.check);
  const pull = await applyPull(unit, connection.workspace_id, hostOf(connection.instance_url), event.pull, connection.id, git.tell, { provider: connection.provider });
  await recompute(unit, connection.id, pull);
}

const LIST_BYTES = 10 * 1024 * 1024;
export const PER_PAGE = 50;

const projectOf = (connection: pg.QueryResultRow, repo: string): string =>
  `${apiOf(connection.provider, connection.instance_url)}/${connection.provider === "gitlab" ? `projects/${encodeURIComponent(repo)}` : `repos/${repo}`}`;

/** Whether the server says more follows, or a full page does. */
const followed = (headers: Record<string, unknown>, read: number, size: number): boolean => /rel="next"/.test(String(headers["link"] ?? "")) || read >= size;

export async function listPulls(outside: GitOutside, connection: pg.QueryResultRow, token: string, repo: string, page: number): Promise<{ pulls: PullData[]; more: boolean }> {
  const gitlab = connection.provider === "gitlab";
  const query = gitlab ? `merge_requests?state=all&scope=all&order_by=updated_at&sort=desc&per_page=${PER_PAGE}` : `pulls?state=all&sort=recentupdate&limit=${PER_PAGE}`;
  const answer = await outside.page(`${projectOf(connection, repo)}/${query}&page=${page}`, keyed(connection.provider, token), LIST_BYTES);
  const read = items(answer.body);
  const pulls = read.map((one) => (gitlab ? gitlabListed(one, repo) : giteaPull(one, fields(fields(one["base"])["repo"])["full_name"] ?? repo)));
  return { pulls: pulls.filter((one): one is PullData => one !== null), more: followed(answer.headers, read.length, PER_PAGE) };
}

export async function readPull(outside: GitOutside, connection: pg.QueryResultRow, token: string, repo: string, number: number, ms?: number): Promise<PullData | null> {
  const gitlab = connection.provider === "gitlab";
  const one = fields(await outside.read(`${projectOf(connection, repo)}/${gitlab ? "merge_requests" : "pulls"}/${number}`, keyed(connection.provider, token), ms));
  const data = gitlab ? gitlabListed(one, repo) : giteaPull(one, fields(fields(one["base"])["repo"])["full_name"] ?? repo);
  return data !== null && data.number === number ? data : null;
}

/** What the server says of a pull request's head now: each commit status, or GitLab's newest pipeline of it. */
export async function readChecks(outside: GitOutside, connection: pg.QueryResultRow, token: string, pull: pg.QueryResultRow, now: number): Promise<Check[]> {
  const repo = pull.repo_key as string;
  const sha = pull.head_sha as string;
  if (connection.provider === "gitlab") {
    const read = items(await outside.read(`${projectOf(connection, repo)}/merge_requests/${pull.number}/pipelines`, keyed(connection.provider, token)));
    const newest = read.filter((one) => one["sha"] === sha).sort((a, b) => Number(b["id"]) - Number(a["id"]))[0];
    const check = newest === undefined ? null : gitlabPipeline(newest, repo, newest["updated_at"]);
    return check === null ? [] : [check];
  }
  const said = fields(await outside.read(`${projectOf(connection, repo)}/commits/${encodeURIComponent(sha)}/status?limit=${PER_PAGE}`, keyed(connection.provider, token)));
  return items(said["statuses"]).flatMap((one) => giteaStatus(one, repo, sha, one["status"], now) ?? []);
}

export interface Listed {
  fullName: string;
  htmlUrl: string;
  cloneUrl: string;
  sshUrl: string;
  description: string;
  private: boolean;
  archived: boolean;
  defaultBranch: string;
}

/** One page of what a token sees. Its addresses are made of ours: a server at home may call itself something else. */
export function listedRepo(provider: string, instanceUrl: string, one: Fields): Listed | null {
  const gitlab = provider === "gitlab";
  const name = (gitlab ? pathName : repoName)(one[gitlab ? "path_with_namespace" : "full_name"]);
  if (name === null) return null;
  return {
    fullName: name,
    htmlUrl: `${instanceUrl}/${name}`,
    cloneUrl: `${instanceUrl}/${name}.git`,
    sshUrl: word(one[gitlab ? "ssh_url_to_repo" : "ssh_url"]),
    description: word(one["description"]),
    private: gitlab ? one["visibility"] !== "public" : one["private"] === true,
    archived: one["archived"] === true,
    defaultBranch: word(one["default_branch"]),
  };
}

/** Gitea and Forgejo answer at most 50 a page. */
export async function listRepos(outside: GitOutside, provider: ServerKind, instanceUrl: string, token: string, page: number, perPage: number): Promise<{ repositories: Listed[]; total: number | null; more: boolean }> {
  const gitlab = provider === "gitlab";
  const size = gitlab ? perPage : Math.min(perPage, PER_PAGE);
  const query = gitlab ? `projects?membership=true&order_by=path&sort=asc&per_page=${size}` : `user/repos?limit=${size}`;
  const answer = await outside.page(`${apiOf(provider, instanceUrl)}/${query}&page=${page}`, keyed(provider, token), LIST_BYTES);
  const read = items(answer.body);
  const said = String(answer.headers[gitlab ? "x-total" : "x-total-count"] ?? "");
  const total = /^\d{1,9}$/.test(said) ? Number(said) : null;
  const more = /rel="next"/.test(String(answer.headers["link"] ?? "")) || (total === null ? read.length >= size : page * size < total);
  return { repositories: read.flatMap((one) => listedRepo(provider, instanceUrl, one) ?? []), total, more };
}

/** GitLab says no size in a hook. Null leaves what is held. */
export async function sizeOf(outside: GitOutside, connection: pg.QueryResultRow, token: string, pull: pg.QueryResultRow): Promise<[number, number, number] | null> {
  const at = `${apiOf("gitlab", connection.instance_url)}/projects/${encodeURIComponent(pull.repo)}/merge_requests/${pull.number}/diffs?per_page=100`;
  let [added, removed, files] = [0, 0, 0];
  for (let page = 1; page <= DIFF_PAGES; page += 1) {
    const read = items(await outside.read(`${at}&page=${page}`, keyed("gitlab", token), SIZE_MS));
    for (const file of read) {
      files += 1;
      for (const line of String(file["diff"] ?? "").split("\n")) {
        if (line.startsWith("+")) added += 1;
        else if (line.startsWith("-")) removed += 1;
      }
    }
    if (read.length < 100) return [added, removed, files];
  }
  return null;
}
