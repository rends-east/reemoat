import type pg from "pg";
import { TEAM_REPOSITORY_ABOUT_MAX_CHARS, type TeamClaimedRepository } from "@reemoat/protocol";
import { liveStatuses } from "./statuses.js";
import { actorSight, type Actor } from "./actor.js";
import { transaction } from "./db.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { badRequest, clean, newId, notFound, Refusal } from "./refusal.js";
import { guest, need, seesProject, type Sight } from "./sight.js";

/** The repositories a workspace and its projects name for their agents, and the GitHub switches. Nothing is cloned. */

const REPOS_MAX = 100;
const RESOURCES_MAX = 20;
const URL_MAX = 2_000;
const TEXT_MAX = 2_000;
const REF_MAX = 255;
const PATHS_MAX = 100;
const STATUS_KEY = /^\w{1,64}$/;

export interface Repo {
  url: string;
  description?: string;
  sparsePaths?: string[];
}

export interface GithubSettings {
  enabled: boolean;
  autoLink: boolean;
  sidebar: boolean;
  mergeStatus: string;
  /** Missing means the App. */
  agentsAs?: "app" | "machine";
}

/** An http, ssh or short ssh address taken apart, its path's case kept; null for any other. */
function placeOf(url: string): { web: boolean; authority: string; host: string; path: string } | null {
  let [web, authority, host, path] = [false, "", "", ""];
  const short = /^(?:[^@/\s]+@)?([^:/\s]+):(?!\/\/)(\S+)$/.exec(url);
  if (short !== null) [host, path] = [short[1] as string, short[2] as string];
  else {
    try {
      const parsed = new URL(url);
      if (!["http:", "https:", "ssh:", "git:"].includes(parsed.protocol)) return null;
      [web, authority, host, path] = [parsed.protocol.startsWith("http"), parsed.host, parsed.hostname, parsed.pathname];
    } catch {
      return null;
    }
  }
  const repo = path.replace(/^\/+|\/+$/g, "").replace(/\.git$/, "");
  return host !== "" && repo !== "" ? { web, authority: authority.toLowerCase(), host: host.toLowerCase(), path: repo } : null;
}

/** The host and `owner/name`, lower case. */
export function repoOf(url: string): { host: string; repo: string } | null {
  const at = placeOf(url);
  return at === null ? null : { host: at.host, repo: at.path.toLowerCase() };
}

/** Nested groups and all; it goes into a path only encoded. */
export const pathName = (value: unknown): string | null =>
  typeof value === "string" && value.length <= 500 && /^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+){1,20}$/.test(value) && !/(^|\/)\.{1,2}(\/|$)/.test(value) ? value : null;

/** The repository's name on the server at `instanceUrl`, case kept; null for an address of another. The port is not weighed. */
export function repoOn(url: string, instanceUrl: string): string | null {
  const at = placeOf(url);
  const server = new URL(instanceUrl);
  if (at === null || at.host !== server.hostname.toLowerCase()) return null;
  const folder = at.web ? server.pathname.replace(/^\/+|\/+$/g, "") : "";
  if (folder === "") return pathName(at.path);
  return at.path.toLowerCase().startsWith(`${folder.toLowerCase()}/`) ? pathName(at.path.slice(folder.length + 1)) : null;
}

/** The host name decides; of several, the one whose port is the http address's too, else the oldest, as they are given. */
export function coveringOf<T extends pg.QueryResultRow>(url: string, connections: T[]): { connection: T; repo: string } | null {
  const found = connections.flatMap((connection) => {
    const repo = repoOn(url, connection.instance_url);
    // Only GitLab has groups within groups.
    return repo === null || (connection.provider !== "gitlab" && repo.split("/").length !== 2) ? [] : [{ connection, repo }];
  });
  const at = placeOf(url);
  const exact = at?.web === true ? found.filter((one) => new URL(one.connection.instance_url).host.toLowerCase() === at.authority) : [];
  // The longer folder is the nearer one.
  return exact.sort((a, b) => b.connection.instance_url.length - a.connection.instance_url.length)[0] ?? found[0] ?? null;
}

/** `owner/name` as the address spells it, and the host. */
export function namedBy(url: string): { host: string; shown: string; path: string } | null {
  const at = placeOf(url);
  // Only an http address's port is the server's own.
  return at === null ? null : { host: at.host, shown: at.web ? at.authority : at.host, path: at.path };
}

/** A name or password in an address; `git@host:path` and `ssh://git@` name only the login. */
function holdsSecret(url: string): boolean {
  if (!URL.canParse(url) || !url.includes("://")) return false;
  const { protocol, username, password } = new URL(url);
  return password !== "" || (protocol !== "ssh:" && username !== "");
}

/** One stored before that was refused: its password never reaches a prompt. */
export function bare(url: string): string {
  return /^https?:/i.test(url) ? url.replace(/^(https?:\/\/)[^/?#]*@/i, "$1") : url;
}

const keyOf = (url: string): string => {
  const at = repoOf(url);
  return at === null ? url : `${at.host}/${at.repo}`;
};

const listedTwice = (): Refusal => new Refusal(409, "repo_listed", "that repository is listed already");

function address(value: unknown): string {
  const url = typeof value === "string" ? clean(value).trim() : "";
  if (url === "" || url.length > URL_MAX || /\s/.test(url) || repoOf(url) === null) throw badRequest("url must be an http, https or ssh address of a repository");
  if (holdsSecret(url)) throw badRequest("url must not hold a name and password");
  return url;
}

function words(value: unknown, what: string, max: number): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.length > max) throw badRequest(`${what} is at most ${max} characters`);
  return clean(value);
}

function ref(value: unknown, what: string): string | null {
  const read = words(value, what, REF_MAX);
  // git's own rules for a name.
  if (read !== null && (/[\x00-\x20~^:?*[\\\x7f]|\.\.|@\{|\/\/|\/\.|\.lock(\/|$)/.test(read) || /^[-/.]|[/.]$/.test(read) || read === "@")) throw badRequest(`${what} is not a name git takes`);
  return read;
}

function paths(value: unknown): string[] | null {
  if (value === undefined || value === null) return null;
  const one = (path: unknown): boolean => typeof path === "string" && path !== "" && path.length <= URL_MAX && !path.startsWith("/") && !path.split("/").includes("..");
  if (!Array.isArray(value) || value.length > PATHS_MAX || !value.every(one)) throw badRequest("sparsePaths are folders inside the repository");
  return value.length === 0 ? null : (value as string[]).map(clean);
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The whole list; one repository stands in it once, however it is spelled. */
export function reposOf(value: unknown): Repo[] {
  if (!Array.isArray(value) || value.length > REPOS_MAX) throw badRequest(`repos is a list of at most ${REPOS_MAX}`);
  const held = new Map<string, Repo>();
  for (const one of value) {
    if (!isObject(one)) throw badRequest("a repository is {url, description?, sparsePaths?}");
    const url = address(one["url"]);
    const description = words(one["description"], "description", TEXT_MAX);
    const sparse = paths(one["sparsePaths"]);
    if (held.has(keyOf(url))) throw listedTwice();
    held.set(keyOf(url), { url, ...(description === null ? {} : { description }), ...(sparse === null ? {} : { sparsePaths: sparse }) });
  }
  return [...held.values()];
}

/** Replaced whole; what is not said is as it was at first. */
export function githubOf(value: unknown): GithubSettings {
  if (!isObject(value)) throw badRequest("github is {enabled, autoLink, sidebar, mergeStatus, agentsAs}");
  const on = (key: string): boolean => {
    const read = value[key] ?? true;
    if (typeof read !== "boolean") throw badRequest(`github.${key} must be true or false`);
    return read;
  };
  const status = value["mergeStatus"] ?? "done";
  if (typeof status !== "string" || !STATUS_KEY.test(status)) throw badMergeStatus();
  const as = value["agentsAs"] ?? undefined;
  if (as !== undefined && as !== "app" && as !== "machine") throw badRequest('github.agentsAs is "app" or "machine"');
  return { enabled: on("enabled"), autoLink: on("autoLink"), sidebar: on("sidebar"), mergeStatus: status, ...(as === undefined ? {} : { agentsAs: as }) };
}

export const badMergeStatus = (): Refusal => new Refusal(400, "bad_merge_status", "mergeStatus is a started or done status, or none");

/** Whether a merge may move a task there: a live status of work begun or done, the workspace's own too, but not `blocked`. */
export async function mayMoveTo(db: pg.PoolClient, workspaceId: string, key: string): Promise<boolean> {
  return (await liveStatuses(db, workspaceId)).some((one) => one.key === key && one.key !== "blocked" && (one.category === "started" || one.category === "done"));
}

export async function settingsOf(db: pg.PoolClient, workspaceId: string): Promise<{ prefix: string; github: GithubSettings }> {
  return (await db.query("SELECT prefix, github FROM workspaces WHERE id = $1", [workspaceId])).rows[0] as { prefix: string; github: GithubSettings };
}

const ownRepos = async (db: pg.PoolClient, projectId: string | null): Promise<Record<string, unknown>[]> =>
  projectId === null
    ? []
    : (await db.query('SELECT url, ref, default_branch AS "defaultBranch", sparse_paths AS "sparsePaths", label AS description FROM project_resources WHERE project_id = $1 ORDER BY ord', [projectId])).rows;

const listedRepos = async (db: pg.PoolClient, workspaceId: string): Promise<Record<string, unknown>[]> =>
  (await db.query("SELECT repos FROM workspaces WHERE id = $1", [workspaceId])).rows[0].repos as Record<string, unknown>[];

/** The project's repositories, else the workspace's. */
async function toldOf(db: pg.PoolClient, workspaceId: string, projectId: string | null): Promise<Record<string, unknown>[]> {
  const own = await ownRepos(db, projectId);
  return own.length > 0 ? own : listedRepos(db, workspaceId);
}

/** `ownOnly`: a project's without the workspace's to fall back on. */
export const repoUrls = async (db: pg.PoolClient, workspaceId: string, projectId: string | null, ownOnly = false): Promise<string[]> =>
  (await (ownOnly ? ownRepos(db, projectId) : toldOf(db, workspaceId, projectId))).map((one) => String(one["url"]));

/** What a run may take: the project's own, then the workspace's, each once; `told` as `toldOf` tells. */
export async function claimRepositories(db: pg.PoolClient, workspaceId: string, projectId: string | null): Promise<TeamClaimedRepository[]> {
  const own = await ownRepos(db, projectId);
  const all = [...own.map((one) => ({ one, told: true })), ...(await listedRepos(db, workspaceId)).map((one) => ({ one, told: own.length === 0 }))];
  const held = new Map<string, TeamClaimedRepository>();
  for (const { one, told } of all) {
    const url = bare(String(one["url"]));
    if (held.has(keyOf(url))) continue;
    const ref = one["ref"] ?? one["defaultBranch"];
    const folders = Array.isArray(one["sparsePaths"]) ? (one["sparsePaths"] as string[]) : [];
    const defaultBranch = one["defaultBranch"] && one["defaultBranch"] !== ref ? String(one["defaultBranch"]) : "";
    const about = [...String(one["description"] ?? "").replace(/\s+/g, " ").trim()].slice(0, TEAM_REPOSITORY_ABOUT_MAX_CHARS).join("");
    held.set(keyOf(url), {
      url,
      ...(ref ? { ref: String(ref) } : {}),
      ...(folders.length === 0 ? {} : { folders }),
      ...(defaultBranch === "" ? {} : { defaultBranch }),
      ...(about === "" ? {} : { about }),
      ...(told ? { told: true as const } : {}),
    });
  }
  return [...held.values()];
}

/** What a run is told of where the code is. */
export async function repoLines(db: pg.PoolClient, workspaceId: string, projectId: string | null): Promise<string[]> {
  return (await toldOf(db, workspaceId, projectId)).map((one) => {
    const more = [
      one["description"] ? String(one["description"]) : "",
      one["ref"] ? `at ${String(one["ref"])}` : "",
      one["defaultBranch"] ? `default branch ${String(one["defaultBranch"])}` : "",
      Array.isArray(one["sparsePaths"]) ? `only ${one["sparsePaths"].join(", ")}` : "",
    ].filter((part) => part !== "");
    return `- ${bare(String(one["url"]))}${more.length === 0 ? "" : ` (${more.join("; ")})`}`;
  });
}

const resourceOf = (row: pg.QueryResultRow): Record<string, unknown> => ({
  id: row.id,
  projectId: row.project_id,
  type: "repo",
  url: row.url,
  ref: row.ref,
  defaultBranch: row.default_branch,
  sparsePaths: row.sparse_paths,
  label: row.label,
  createdAt: Number(row.created_at),
});

async function seenProject(db: pg.PoolClient, sight: Sight, projectId: string): Promise<void> {
  need(sight, "owner", "admin", "member");
  const row = (await db.query("SELECT id, access FROM projects WHERE id = $1 AND workspace_id = $2", [projectId, sight.workspaceId])).rows[0];
  if (row === undefined || guest(sight) || !seesProject(sight, { id: row.id, access: row.access })) throw notFound();
}

export async function listResources(pool: pg.Pool, workspaceId: string, actor: Actor, projectId: string): Promise<{ resources: unknown[] }> {
  return transaction(
    pool,
    async (db) => {
      await seenProject(db, await actorSight(db, workspaceId, actor), projectId);
      const { rows } = await db.query("SELECT * FROM project_resources WHERE project_id = $1 ORDER BY ord", [projectId]);
      return { resources: rows.map(resourceOf) };
    },
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
  );
}

const COLUMNS: [string, string, (value: unknown) => unknown][] = [
  ["url", "url", address],
  ["ref", "ref", (value) => ref(value, "ref")],
  ["defaultBranch", "default_branch", (value) => ref(value, "defaultBranch")],
  ["sparsePaths", "sparse_paths", (value) => (paths(value) === null ? null : JSON.stringify(paths(value)))],
  ["label", "label", (value) => words(value, "label", TEXT_MAX)],
];

/** The same repository at the same ref, under one name or another, is the same resource. */
async function unrepeated(unit: Unit, projectId: string, id: string): Promise<void> {
  const { rows } = await unit.db.query("SELECT id, url, ref FROM project_resources WHERE project_id = $1", [projectId]);
  const own = rows.find((row) => row.id === id);
  if (own === undefined) return;
  const twin = rows.find((row) => row.id !== id && row.ref === own.ref && keyOf(row.url) === keyOf(own.url));
  if (twin === undefined) return;
  if (twin.url === own.url) throw new Refusal(409, "resource_exists", "the project has that repository already");
  throw listedTwice();
}

async function changed<T>(unit: Unit, sight: Sight, projectId: string, work: (unit: Unit) => Promise<T>): Promise<T> {
  await seenProject(unit.db, sight, projectId);
  const done = await work(unit);
  await unit.emit(sight.workspaceId, "git.changed", {}, { staff: true });
  unit.due();
  return done;
}

const changing = <T>(feed: Feed, workspaceId: string, userId: string, projectId: string, work: (unit: Unit) => Promise<T>): Promise<T> =>
  feed.write(async (unit) => changed(unit, await enter(unit, workspaceId, userId), projectId, work));

/** `addResource` inside another write. */
export const resourceGiven = (unit: Unit, sight: Sight, projectId: string, body: Record<string, unknown>): Promise<Record<string, unknown>> =>
  changed(unit, sight, projectId, () => inserted(unit, sight.workspaceId, projectId, body));

export async function addResource(feed: Feed, workspaceId: string, userId: string, projectId: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  return changing(feed, workspaceId, userId, projectId, (unit) => inserted(unit, workspaceId, projectId, body));
}

async function inserted(unit: Unit, workspaceId: string, projectId: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (body["type"] !== "repo") throw badRequest('type must be "repo"');
  const values = COLUMNS.map(([key, , read]) => read(body[key]));
  const held = (await unit.db.query("SELECT count(*)::int AS n FROM project_resources WHERE project_id = $1", [projectId])).rows[0].n as number;
  if (held >= RESOURCES_MAX) throw badRequest(`a project has at most ${RESOURCES_MAX} resources`);
  const id = newId("res");
  const { rows } = await unit.db.query(
    "INSERT INTO project_resources (id, workspace_id, project_id, url, ref, default_branch, sparse_paths, label, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *",
    [id, workspaceId, projectId, ...values, unit.now()],
  );
  await unrepeated(unit, projectId, id);
  return resourceOf(rows[0]);
}

export async function changeResource(feed: Feed, workspaceId: string, userId: string, projectId: string, resourceId: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  return changing(feed, workspaceId, userId, projectId, async (unit) => {
    if ((await unit.db.query("SELECT 1 FROM project_resources WHERE id = $1 AND project_id = $2", [resourceId, projectId])).rowCount === 0) throw notFound();
    if (body["type"] !== undefined && body["type"] !== "repo") throw badRequest("the type of a resource does not change");
    for (const [key, column, read] of COLUMNS) {
      if (body[key] !== undefined) await unit.db.query(`UPDATE project_resources SET ${column} = $2 WHERE id = $1`, [resourceId, read(body[key])]);
    }
    await unrepeated(unit, projectId, resourceId);
    return resourceOf((await unit.db.query("SELECT * FROM project_resources WHERE id = $1", [resourceId])).rows[0]);
  });
}

export async function deleteResource(feed: Feed, workspaceId: string, userId: string, projectId: string, resourceId: string): Promise<void> {
  await changing(feed, workspaceId, userId, projectId, async (unit) => {
    if ((await unit.db.query("DELETE FROM project_resources WHERE id = $1 AND project_id = $2", [resourceId, projectId])).rowCount === 0) throw notFound();
  });
}
