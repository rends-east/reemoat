import type pg from "pg";
import { fields, GitFailure, items, word, type Fields, type PullData, type PullState } from "./gitapi.js";
import type { Git } from "./gitconnections.js";
import type { GitOutside } from "./gitoutside.js";
import { applyPull, pullsChanged, type Checks } from "./gitpulls.js";
import { repoOf } from "./gitrepos.js";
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

/** Nested groups and all; it goes into a path only encoded. */
const pathName = (value: unknown): string | null =>
  typeof value === "string" && value.length <= 500 && /^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+){1,20}$/.test(value) && !/(^|\/)\.{1,2}(\/|$)/.test(value) ? value : null;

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

function giteaPull(body: Fields): PullData | null {
  const one = fields(body["pull_request"]);
  const head = fields(one["head"]);
  const repo = pathName(fields(body["repository"])["full_name"]);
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

type Result = "passed" | "failed" | "running";

interface Check {
  repo: string;
  sha: string;
  name: string;
  result: Result;
  /** A higher rank is a later thing; `at` orders two words of one rank. */
  rank: number;
  at: number;
}

function gitlabCheck(body: Fields): Check | null {
  const one = fields(body["object_attributes"]);
  const repo = pathName(fields(body["project"])["path_with_namespace"]);
  const sha = word(one["sha"], 64);
  const id = whole(one["id"]);
  const status = word(one["status"], 40);
  if (repo === null || sha === "" || id === undefined || status === "") return null;
  const result: Result = status === "success" || status === "skipped" ? "passed" : status === "failed" || status === "canceled" ? "failed" : "running";
  return { repo, sha, name: "pipeline", result, rank: id, at: result === "running" ? 0 : (moment(one["finished_at"]) ?? 0) };
}

function giteaCheck(body: Fields, now: number): Check | null {
  const repo = pathName(fields(body["repository"])["full_name"]);
  const sha = word(body["sha"], 64);
  const state = word(body["state"], 40);
  if (repo === null || sha === "" || state === "") return null;
  const result: Result = state === "success" || state === "warning" || state === "skipped" ? "passed" : state === "failure" || state === "error" ? "failed" : "running";
  const at = moment(body["updated_at"]) ?? moment(body["created_at"]) ?? now;
  return { repo, sha, name: word(body["context"], 200), result, rank: at, at };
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

async function applyCheck(unit: Unit, connection: pg.QueryResultRow, check: Check): Promise<void> {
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
    const pull = giteaPull(body);
    return pull === null ? null : { pull, system: false };
  }
  const check = event === "status" ? giteaCheck(body, now) : null;
  return check === null ? null : { check };
}

/** A hook of the whole server speaks of every project: it counts for a listed one that our key reads. */
export async function systemAllowed(git: Git, connection: pg.QueryResultRow, token: string | null, repo: string): Promise<boolean | "unknown"> {
  const host = hostOf(connection.instance_url);
  const listed = await git.pool.query("SELECT r.value->>'url' AS url FROM workspaces w, json_array_elements(w.repos) r WHERE w.id = $1", [connection.workspace_id]);
  const wanted = `${portless(host)}/${repo.toLowerCase()}`;
  const named = listed.rows.some((row) => {
    const one = repoOf(row.url);
    return one !== null && `${one.host}/${one.repo}` === wanted;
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
