import type pg from "pg";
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
}

/** The host and `owner/name`, lower case, of an http, ssh or short ssh address; null for any other. */
export function repoOf(url: string): { host: string; repo: string } | null {
  let host: string;
  let path: string;
  const short = /^(?:[^@/\s]+@)?([^:/\s]+):(?!\/\/)(\S+)$/.exec(url);
  if (short !== null) [host, path] = [short[1] as string, short[2] as string];
  else {
    try {
      const parsed = new URL(url);
      if (!["http:", "https:", "ssh:", "git:"].includes(parsed.protocol)) return null;
      [host, path] = [parsed.hostname, parsed.pathname];
    } catch {
      return null;
    }
  }
  const repo = path.replace(/^\/+|\/+$/g, "").replace(/\.git$/, "");
  return host !== "" && repo !== "" ? { host: host.toLowerCase(), repo: repo.toLowerCase() } : null;
}

function address(value: unknown): string {
  const url = typeof value === "string" ? clean(value).trim() : "";
  if (url === "" || url.length > URL_MAX || /\s/.test(url) || repoOf(url) === null) throw badRequest("url must be an http, https or ssh address of a repository");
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

/** The whole list; a repeated address is dropped. */
export function reposOf(value: unknown): Repo[] {
  if (!Array.isArray(value) || value.length > REPOS_MAX) throw badRequest(`repos is a list of at most ${REPOS_MAX}`);
  const held = new Map<string, Repo>();
  for (const one of value) {
    if (!isObject(one)) throw badRequest("a repository is {url, description?, sparsePaths?}");
    const url = address(one["url"]);
    const description = words(one["description"], "description", TEXT_MAX);
    const sparse = paths(one["sparsePaths"]);
    if (!held.has(url)) held.set(url, { url, ...(description === null ? {} : { description }), ...(sparse === null ? {} : { sparsePaths: sparse }) });
  }
  return [...held.values()];
}

/** Replaced whole; what is not said is as it was at first. */
export function githubOf(value: unknown): GithubSettings {
  if (!isObject(value)) throw badRequest("github is {enabled, autoLink, sidebar, mergeStatus}");
  const on = (key: string): boolean => {
    const read = value[key] ?? true;
    if (typeof read !== "boolean") throw badRequest(`github.${key} must be true or false`);
    return read;
  };
  const status = value["mergeStatus"] ?? "done";
  return { enabled: on("enabled"), autoLink: on("autoLink"), sidebar: on("sidebar"), mergeStatus: typeof status === "string" && STATUS_KEY.test(status) ? status : "none" };
}

/** Whether a merge may move a task there: a live status of work begun or done, the workspace's own too, but not `blocked`. */
export async function mayMoveTo(db: pg.PoolClient, workspaceId: string, key: string): Promise<boolean> {
  return (await liveStatuses(db, workspaceId)).some((one) => one.key === key && one.key !== "blocked" && (one.category === "started" || one.category === "done"));
}

export async function settingsOf(db: pg.PoolClient, workspaceId: string): Promise<{ prefix: string; github: GithubSettings }> {
  return (await db.query("SELECT prefix, github FROM workspaces WHERE id = $1", [workspaceId])).rows[0] as { prefix: string; github: GithubSettings };
}

/** What a run is told of where the code is: the project's repositories, else the workspace's. */
export async function repoLines(db: pg.PoolClient, workspaceId: string, projectId: string | null): Promise<string[]> {
  const own =
    projectId === null
      ? []
      : (await db.query('SELECT url, ref, default_branch AS "defaultBranch", sparse_paths AS "sparsePaths", label AS description FROM project_resources WHERE project_id = $1 ORDER BY ord', [projectId])).rows;
  const listed = own.length > 0 ? own : ((await db.query("SELECT repos FROM workspaces WHERE id = $1", [workspaceId])).rows[0].repos as Record<string, unknown>[]);
  return listed.map((one) => {
    const more = [
      one["description"] ? String(one["description"]) : "",
      one["ref"] ? `at ${String(one["ref"])}` : "",
      one["defaultBranch"] ? `default branch ${String(one["defaultBranch"])}` : "",
      Array.isArray(one["sparsePaths"]) ? `only ${one["sparsePaths"].join(", ")}` : "",
    ].filter((part) => part !== "");
    return `- ${String(one["url"])}${more.length === 0 ? "" : ` (${more.join("; ")})`}`;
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
  const twice = await unit.db.query(
    "SELECT 1 FROM project_resources a JOIN project_resources b ON b.project_id = a.project_id AND b.id <> a.id AND b.url = a.url AND b.ref IS NOT DISTINCT FROM a.ref WHERE a.id = $1 AND a.project_id = $2",
    [id, projectId],
  );
  if (twice.rowCount !== 0) throw new Refusal(409, "resource_exists", "the project has that repository already");
}

async function changing<T>(feed: Feed, workspaceId: string, userId: string, projectId: string, work: (unit: Unit) => Promise<T>): Promise<T> {
  return feed.write(async (unit) => {
    await seenProject(unit.db, await enter(unit, workspaceId, userId), projectId);
    const done = await work(unit);
    await unit.emit(workspaceId, "git.changed", {}, { staff: true });
    unit.due();
    return done;
  });
}

export async function addResource(feed: Feed, workspaceId: string, userId: string, projectId: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  return changing(feed, workspaceId, userId, projectId, async (unit) => {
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
  });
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
