import type pg from "pg";
import { admits, type AccessTarget } from "./access.js";
import type { GithubSettings } from "./gitrepos.js";
import { notFound, Refusal } from "./refusal.js";
import { shownLinks, type Links } from "./ties.js";

/** The one place that says what a person sees: every read, write and feed row is judged here. */

export const ROLES = ["owner", "admin", "member", "guest"] as const;
export type Role = (typeof ROLES)[number];

export interface Sight {
  workspaceId: string;
  userId: string;
  role: Role;
  prefix: string;
  /** The projects whose list the person is in. */
  listed: ReadonlySet<string>;
}

export const guest = (sight: Sight): boolean => sight.role === "guest";

export function need(sight: Sight, ...roles: Role[]): void {
  if (!roles.includes(sight.role)) throw new Refusal(403, "forbidden", "your role does not allow this");
}

/** Null for somebody who is not a member. */
export async function sightOf(db: pg.PoolClient | pg.Pool, workspaceId: string, userId: string): Promise<Sight | null> {
  const { rows } = await db.query(
    "SELECT m.role, w.prefix, ARRAY(SELECT pp.project_id FROM project_people pp JOIN projects p ON p.id = pp.project_id WHERE p.workspace_id = w.id AND pp.user_id = $2) AS listed " +
      "FROM members m JOIN workspaces w ON w.id = m.workspace_id WHERE m.workspace_id = $1 AND m.user_id = $2",
    [workspaceId, userId],
  );
  const row = rows[0];
  return row === undefined ? null : { workspaceId, userId, role: row.role, prefix: row.prefix, listed: new Set(row.listed) };
}

export async function requireSight(db: pg.PoolClient, workspaceId: string, userId: string): Promise<Sight> {
  const sight = await sightOf(db, workspaceId, userId);
  if (sight === null) throw notFound();
  return sight;
}

/** A private project is its people's; an open one is everybody's but a guest's, who has only the ones listing them. */
export function seesProject(sight: Sight, project: { id: string; access: string }): boolean {
  return sight.listed.has(project.id) || (project.access === "workspace" && !guest(sight));
}

/** SQL over `projects` under `alias`, appending what it needs to `params`. */
export function projectCondition(sight: Sight, params: unknown[], alias: string): string {
  params.push([...sight.listed]);
  const listed = `${alias}.id = ANY($${params.length})`;
  return guest(sight) ? listed : `(${alias}.access = 'workspace' OR ${listed})`;
}

/** SQL over a task's project column; a task in no project is every member's but a guest's. */
export function taskCondition(sight: Sight, params: unknown[], column: string): string {
  const inside = `EXISTS (SELECT 1 FROM projects seen WHERE seen.id = ${column} AND ${projectCondition(sight, params, "seen")})`;
  return guest(sight) ? inside : `(${column} IS NULL OR ${inside})`;
}

export async function visibleProjects(db: pg.PoolClient | pg.Pool, sight: Sight): Promise<Set<string>> {
  const params: unknown[] = [sight.workspaceId];
  const { rows } = await db.query(`SELECT p.id FROM projects p WHERE p.workspace_id = $1 AND ${projectCondition(sight, params, "p")}`, params);
  return new Set(rows.map((row) => row.id as string));
}

/** Of somebody's list of projects, what `sight` is shown: a guest nobody's, anybody else those they see. */
export function seenProjects(sight: Sight | null, visible: ReadonlySet<string>, ids: string[]): string[] | undefined {
  return sight === null || guest(sight) ? undefined : ids.filter((id) => visible.has(id));
}

/** Which of `users` are members who see a task of that project. */
export async function seenByWhom(db: pg.PoolClient, workspaceId: string, projectId: string | null, users: string[]): Promise<string[]> {
  const { rows } = await db.query(
    "SELECT m.user_id FROM members m WHERE m.workspace_id = $1 AND m.user_id = ANY($3) AND CASE WHEN $2::text IS NULL THEN m.role <> 'guest' " +
      "ELSE EXISTS (SELECT 1 FROM projects j WHERE j.id = $2 AND ((j.access = 'workspace' AND m.role <> 'guest') " +
      "OR EXISTS (SELECT 1 FROM project_people pp WHERE pp.project_id = j.id AND pp.user_id = m.user_id))) END",
    [workspaceId, projectId, users],
  );
  return rows.map((row) => row.user_id as string);
}

/** A guest is told that a line of the server's is there, not what went wrong. */
export function seenComment<T extends { system: { detail?: unknown } | null }>(sight: Sight, comment: T): T {
  if (!guest(sight) || comment.system === null) return comment;
  const { detail: _detail, ...system } = comment.system;
  return { ...comment, system };
}

/** Whether `sight` sees a task of that project; `projects` is what `visibleProjects` answered. */
export function taskSeer(sight: Sight, projects: ReadonlySet<string>): (project: string | null) => boolean {
  return (project) => (project === null ? !guest(sight) : projects.has(project));
}

/** A project or a task the reader does not see is left out of an event; `named` says which tasks they see. */
export function seenEntry<T extends { kind: string; data: Record<string, unknown> }>(projects: ReadonlySet<string>, entry: T, named: (taskId: string) => boolean): T {
  const only = (seen: (id: string) => boolean): T => ({
    ...entry,
    data: Object.fromEntries(
      Object.entries(entry.data).flatMap(([key, value]): [string, unknown][] => {
        if (Array.isArray(value)) return [[key, value.filter((id) => seen(String(id)))]];
        return typeof value === "string" && seen(value) ? [[key, value]] : [];
      }),
    ),
  });
  if (entry.kind === "project") return only((id) => projects.has(id));
  return ["parent", "blockers", "duplicate"].includes(entry.kind) ? only(named) : entry;
}

/** A guest is told how a run went and when, not what it said. */
export function seenRun<T>(sight: Sight, run: T): T {
  return guest(sight) && run !== null ? { ...run, squadId: null, given: null, text: null, error: null, sessionId: null, waiting: null, handover: null, repositories: null } : run;
}

export function seenTask<T extends { run: unknown }>(sight: Sight, task: T): T {
  return { ...task, ...(guest(sight) ? { squadId: null, wakeup: null } : {}), run: seenRun(sight, task.run) };
}

export function seenWorkspace<T extends { description: string; context: string }>(sight: Sight, workspace: T): Omit<T, "description" | "context"> | T {
  if (!guest(sight)) return workspace;
  const { description: _description, context: _context, quiet: _quiet, repos: _repos, github, ...rest } = workspace as T & { quiet?: unknown; repos?: unknown; github?: GithubSettings };
  const switches = github === undefined ? {} : { repos: [], github: { enabled: github.enabled, autoLink: github.autoLink, sidebar: github.sidebar } };
  return { ...rest, ...switches } as unknown as Omit<T, "description" | "context">;
}

/** What a feed row keeps so that it can be judged when it is sent. */
export interface Scope {
  /** The folder a run waits for, and the one person it is told to. */
  folder?: { to: string; path: string | null };
  /** The project of the task it speaks of. */
  project?: string | null;
  /** The projects that use a process, which is all a guest hears of. */
  using?: string[];
  /** Where a moved task came from. */
  from?: string | null;
  /** Who could see a project before the change. */
  before?: { access: string; people: string[] };
  /** What a task's row names, to be shown to each reader as far as they see. */
  links?: Links;
  /** The projects of the tasks a history entry names. */
  tasks?: Record<string, string | null>;
  /** Never a guest's, whatever project it names. */
  staff?: boolean;
  /** The one person a personal row is for. */
  to?: string;
  /** Whose a view is, and whether it is or was shared. */
  view?: { owner: string; shared: boolean };
}

export interface Seen {
  kind: string;
  data?: unknown;
}

const HIDDEN: Seen = { kind: "hidden" };

const PERSONAL = new Set(["messenger.linked", "inbox.changed", "unread.changed", "preferences.changed", "pins.changed", "view_preferences.changed"]);

/** Who may read an agent in full, as it is when the row is sent. */
export interface AgentReaders {
  ownerId: string;
  mode: string;
  targets: AccessTarget[];
}

export type WhyNot = "archived" | "machine_removed" | "not_admitted";

/** Why the reader may not start an agent; null where they may. */
export const whyNotOf = (archived: boolean, removed: boolean, admitted: boolean): WhyNot | null => (archived ? "archived" : removed ? "machine_removed" : admitted ? null : "not_admitted");

/** An agent's row, which holds no arguments: whole for who may see it so, else the brief. */
function seenAgent(sight: Sight, now: AgentReaders, data: any): unknown {
  const owner = now.ownerId === sight.userId;
  const administers = sight.role === "owner" || sight.role === "admin";
  const admitted = admits(now, sight.userId);
  const whyNot = whyNotOf(data.archived === true, data.ready?.reason === "agent_runtime_required", admitted);
  const may = { start: whyNot === null, edit: owner || administers, access: owner, secrets: owner, words: owner };
  if (owner || administers || admitted) {
    const { args: _args, ...full } = data;
    return { ...full, cwd: owner ? full.cwd : null, ownFolder: full.ownFolder ?? full.cwd != null, whyNot, may };
  }
  const { id, name, description = "", avatar = null, machineId, online, busy, archived, offlineSince = null, givesUpAt = null, held = null } = data;
  return { id, name, description, avatar, machineId, online, busy, archived, offlineSince, givesUpAt, held, whyNot, may };
}

/** One feed row as `sight` may read it; `projects` is what `visibleProjects` answered. */
export function seenEvent(sight: Sight, projects: ReadonlySet<string>, kind: string, data: any, scope: Scope, agents: ReadonlyMap<string, AgentReaders> = new Map()): Seen {
  const outsider = guest(sight);
  const seesTask = taskSeer(sight, projects);
  // Before anything else of the row is looked at: nobody, an owner included, hears of another's.
  if (PERSONAL.has(kind) || scope.to !== undefined) {
    // A chat's rows go with being a member who may have chats.
    if (scope.to !== sight.userId || (outsider && !PERSONAL.has(kind))) return HIDDEN;
    return scope.project === undefined || seesTask(scope.project) ? { kind, data } : HIDDEN;
  }
  if (scope.staff === true && outsider) return HIDDEN;
  const sawBefore = (): boolean => scope.before !== undefined && (scope.before.people.includes(sight.userId) || (scope.before.access === "workspace" && !outsider));
  switch (kind) {
    case "workspace.changed":
      return { kind, data: seenWorkspace(sight, data) };
    case "agent.created": {
      const now = agents.get(data.id);
      return outsider || now === undefined ? HIDDEN : { kind, data: seenAgent(sight, now, data) };
    }
    case "member.added":
    case "member.changed":
    case "member.removed":
      if (outsider) return HIDDEN;
      return { kind, data: data.projects === undefined ? data : { ...data, projects: (data.projects as string[]).filter((id) => projects.has(id)) } };
    case "project.created":
    case "project.changed":
    case "project.people": {
      if (!projects.has(data.id)) return sawBefore() ? { kind: "project.gone", data: { id: data.id } } : HIDDEN;
      const mine = sight.listed.has(data.id);
      if (!outsider) return { kind, data: { ...data, mine } };
      const { people: _people, description: _description, folderId: _folderId, ...project } = data;
      return { kind: kind === "project.people" ? "project.changed" : kind, data: { ...project, mine } };
    }
    case "task.created":
    case "task.changed": {
      const project = scope.project ?? null;
      if (seesTask(project)) return { kind, data: { ...seenTask(sight, data), ...(scope.links === undefined ? {} : shownLinks(scope.links, seesTask)) } };
      return scope.from !== undefined && seesTask(scope.from) ? { kind: "task.gone", data: { id: data.id } } : HIDDEN;
    }
    case "run.changed":
      if (data.waiting != null) data = { ...data, waiting: { ...data.waiting, folder: scope.folder?.to === sight.userId ? scope.folder.path : null } };
      return seesTask(scope.project ?? null) ? { kind, data: seenRun(sight, data) } : HIDDEN;
    case "run.events":
      return !outsider && seesTask(scope.project ?? null) ? { kind, data } : HIDDEN;
    case "comment.created":
    case "comment.changed":
      return seesTask(scope.project ?? null) ? { kind, data: seenComment(sight, data) } : HIDDEN;
    case "comment.deleted":
      return seesTask(scope.project ?? null) ? { kind, data } : HIDDEN;
    case "skill.changed":
    case "skill.deleted":
    case "extensions.changed":
    case "server.changed":
    case "server.deleted":
      return outsider ? HIDDEN : { kind, data };
    case "autopilot.changed":
    case "autopilot.deleted":
    case "autopilot.firing":
    case "wakeups.changed":
    case "squad.changed":
    case "squad.deleted":
      return !outsider && seesTask(scope.project ?? null) ? { kind, data } : HIDDEN;
    case "history.added": {
      if (outsider && /^(wakeup_|squad|launch$)/.test(String(data.entry.kind))) return HIDDEN;
      const named = (id: string): boolean => scope.tasks?.[id] !== undefined && seesTask(scope.tasks[id] as string | null);
      return seesTask(scope.project ?? null) ? { kind, data: { ...data, entry: seenEntry(projects, data.entry, named) } } : HIDDEN;
    }
    case "subscribers.changed":
    case "project.gone":
      return sawBefore() ? { kind, data } : HIDDEN;
    case "launch.changed":
      return !outsider && seesTask(scope.project ?? null) ? { kind, data } : HIDDEN;
    case "pulls.changed":
      return seesTask(scope.project ?? null) ? { kind, data } : HIDDEN;
    case "folder.changed":
    case "folder.deleted":
    case "plan.changed":
    case "limits.changed":
    case "git.changed":
    case "messenger.changed":
      return outsider ? HIDDEN : { kind, data };
    case "task.deleted":
      return seesTask(scope.project ?? null) ? { kind, data } : HIDDEN;
    case "doc.changed":
    case "doc.deleted":
    case "docs.tree":
    case "doc.comments":
      return outsider ? HIDDEN : { kind, data };
    case "view.changed":
    case "view.deleted": {
      if (scope.view?.owner === sight.userId) return { kind, data };
      const project = scope.project ?? null;
      return scope.view?.shared === true && !outsider && (project === null || projects.has(project) || sawBefore()) ? { kind, data } : HIDDEN;
    }
    case "process.changed":
    case "process.deleted":
      return !outsider || (scope.using ?? []).some((id) => projects.has(id)) ? { kind, data } : HIDDEN;
    case "status.changed":
    case "label.created":
    case "label.changed":
    case "label.deleted":
    case "property.created":
    case "property.changed":
    case "property.deleted":
      return { kind, data };
    default:
      return HIDDEN;
  }
}

/** A project the writer sees, or a task in none. */
export async function requireOpenProject(db: pg.PoolClient, sight: Sight, projectId: string | null): Promise<void> {
  if (projectId === null) return;
  const row = (await db.query("SELECT id, access, archived FROM projects WHERE id = $1 AND workspace_id = $2", [projectId, sight.workspaceId])).rows[0];
  if (row === undefined || !seesProject(sight, { id: row.id, access: row.access })) throw notFound();
  if (row.archived) throw new Refusal(409, "project_archived", "that project is archived");
}
