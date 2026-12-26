import { queueRevocations } from "./appdrop.js";
import type pg from "pg";
import { transaction } from "./db.js";
import { enter, FEED_DELETED, type Feed } from "./feed.js";
import type { Quiet } from "./autopilots.js";
import { discard } from "./files.js";
import { gitChanged } from "./gitconnections.js";
import type { GithubSettings, Repo } from "./gitrepos.js";
import { TOLD } from "./notify.js";
import { badRequest, newId, notFound, Refusal } from "./refusal.js";
import { need, seenWorkspace, sightOf } from "./sight.js";
import { defaultPrefix, slugsFor } from "./slugs.js";
import type { Store } from "./store.js";

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  prefix: string;
  description: string;
  context: string;
  chainLimit: number;
  childDone: boolean;
  role: string;
  pinned: boolean;
}

export interface WorkspaceChange {
  name?: string;
  description?: string;
  context?: string;
  prefix?: string;
  chainLimit?: number;
  childDone?: boolean;
  quiet?: Quiet | null;
  repos?: Repo[];
  github?: GithubSettings;
}

/** A given address is taken or refused; one made from the name takes the next free. */
export async function createWorkspace(pool: pg.Pool, userId: string, name: string, slug: string | null, prefix: string | null): Promise<Workspace> {
  const id = newId("w");
  const now = Date.now();
  return transaction(pool, async (db) => {
    const insert = async (wanted: string): Promise<boolean> => {
      const sql = "INSERT INTO workspaces (id, name, slug, prefix, created_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (slug) DO NOTHING";
      const made = await db.query(sql, [id, name, wanted, prefix ?? defaultPrefix(wanted), now]);
      return made.rowCount === 1;
    };
    let taken = slug ?? "";
    if (slug !== null) {
      if (!(await insert(slug))) throw new Refusal(409, "slug_taken", "that address is taken");
    } else {
      for (const wanted of slugsFor(name)) {
        taken = wanted;
        if (await insert(wanted)) break;
      }
    }
    await db.query("INSERT INTO members (workspace_id, user_id, role, created_at) VALUES ($1, $2, 'owner', $3)", [id, userId, now]);
    const github = { enabled: true, autoLink: true, sidebar: true, mergeStatus: "done" };
    return { id, name, slug: taken, prefix: prefix ?? defaultPrefix(taken), description: "", context: "", chainLimit: 10, childDone: true, role: "owner", pinned: false, repos: [], github };
  });
}

const SELECT = "SELECT w.id, w.name, w.slug, w.prefix, w.description, w.context, w.chain_limit AS \"chainLimit\", w.child_done AS \"childDone\", m.role, m.pinned_at IS NOT NULL AS pinned, w.quiet, w.repos, w.github FROM members m JOIN workspaces w ON w.id = m.workspace_id WHERE m.user_id = $1";

/** A member's workspace named by id or address, else 404 as for one that does not exist. */
export async function resolveWorkspace(pool: pg.Pool, ref: string, userId: string): Promise<string> {
  const { rows } = await pool.query(`${SELECT} AND (w.id = $2 OR w.slug = $2)`, [userId, ref]);
  if (rows[0] === undefined) throw notFound();
  return rows[0].id as string;
}

function seen({ quiet, ...row }: Workspace & { quiet: Quiet | null }): object {
  if (row.role === "guest") {
    const { github } = row as Workspace & { github: GithubSettings };
    const switches = { enabled: github.enabled, autoLink: github.autoLink, sidebar: github.sidebar };
    return { id: row.id, name: row.name, slug: row.slug, prefix: row.prefix, role: row.role, pinned: row.pinned, repos: [], github: switches };
  }
  return quiet === null ? row : { ...row, quiet };
}

export async function listWorkspaces(pool: pg.Pool, userId: string): Promise<object[]> {
  const { rows } = await pool.query(`${SELECT} ORDER BY m.pinned_at DESC NULLS LAST, w.created_at, w.id`, [userId]);
  return (rows as (Workspace & { quiet: Quiet | null })[]).map(seen);
}

export async function readWorkspace(pool: pg.Pool | pg.PoolClient, workspaceId: string, userId: string): Promise<object> {
  const { rows } = await pool.query(`${SELECT} AND w.id = $2`, [userId, workspaceId]);
  if (rows[0] === undefined) throw notFound();
  return seen(rows[0]);
}

export async function changeWorkspace(feed: Feed, workspaceId: string, userId: string, change: WorkspaceChange): Promise<object> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin");
    const { rows } = await unit.db.query(
      "UPDATE workspaces SET name = COALESCE($2, name), description = COALESCE($3, description), context = COALESCE($4, context), prefix = COALESCE($5, prefix), chain_limit = COALESCE($6, chain_limit), child_done = COALESCE($7, child_done), quiet = CASE WHEN $8 THEN $9::json ELSE quiet END, repos = COALESCE($10::json, repos), github = COALESCE($11::json, github) " +
        'WHERE id = $1 RETURNING id, name, slug, prefix, description, context, chain_limit AS "chainLimit", child_done AS "childDone", quiet, repos, github',
      [workspaceId, change.name ?? null, change.description ?? null, change.context ?? null, change.prefix ?? null, change.chainLimit ?? null, change.childDone ?? null, change.quiet !== undefined, change.quiet == null ? null : JSON.stringify(change.quiet), change.repos === undefined ? null : JSON.stringify(change.repos), change.github === undefined ? null : JSON.stringify(change.github)],
    );
    if (rows[0].quiet === null) delete rows[0].quiet;
    await unit.emit(workspaceId, "workspace.changed", rows[0]);
    if (change.repos !== undefined || change.github !== undefined) {
      await gitChanged(unit, workspaceId);
      unit.due();
    }
    const mine = await sightOf(unit.db, workspaceId, userId);
    return mine === null ? rows[0] : { ...seenWorkspace(mine, rows[0]), role: mine.role };
  });
}

export async function pinWorkspace(feed: Feed, workspaceId: string, userId: string, pinned: boolean): Promise<object> {
  return feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner", "admin", "member");
    await unit.db.query("UPDATE members SET pinned_at = CASE WHEN $3 THEN COALESCE(pinned_at, $4) END WHERE workspace_id = $1 AND user_id = $2", [workspaceId, userId, pinned, Date.now()]);
    return readWorkspace(unit.db, workspaceId, userId);
  });
}

/** Everything of it in one transaction; its runs are stopped on their machines and its feeds closed once that is in. */
export async function deleteWorkspace(feed: Feed, store: Store | null, workspaceId: string, userId: string, name: unknown, tell: (machineId: string, runId: string) => void): Promise<void> {
  await feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner");
    if (typeof name !== "string") throw badRequest("name is required");
    const held = (await unit.db.query("SELECT name FROM workspaces WHERE id = $1 FOR UPDATE", [workspaceId])).rows[0];
    if (held.name !== name) throw new Refusal(400, "name_mismatch", "that is not this workspace's name");
    const running = await unit.db.query("SELECT id, machine_id FROM runs WHERE workspace_id = $1 AND status IN ('claimed', 'waiting_folder', 'running')", [workspaceId]);
    await discard(unit, store, "workspace_id = $1", [workspaceId]);
    await queueRevocations(unit, workspaceId, "TRUE", []);
    for (const table of [
      ...[...TOLD, "preferences"].map((told) => `${told} WHERE workspace_id = $1`),
      "child_starts WHERE workspace_id = $1",
      "task_labels WHERE workspace_id = $1",
      "labels WHERE workspace_id = $1",
      "task_blockers WHERE workspace_id = $1",
      "comment_keys WHERE workspace_id = $1",
      "comments WHERE workspace_id = $1",
      "held WHERE workspace_id = $1",
      "wakes WHERE workspace_id = $1",
      "history WHERE workspace_id = $1",
      "run_events WHERE run_id IN (SELECT id FROM runs WHERE workspace_id = $1)",
      "runs WHERE workspace_id = $1",
      "doc_comments WHERE workspace_id = $1",
      "doc_versions WHERE doc_id IN (SELECT id FROM docs WHERE workspace_id = $1)",
      "docs WHERE workspace_id = $1",
      "doc_folders WHERE workspace_id = $1",
      "drafts WHERE workspace_id = $1",
      "messages WHERE workspace_id = $1",
      "chats WHERE workspace_id = $1",
      "tasks WHERE workspace_id = $1",
      "statuses WHERE workspace_id = $1",
      "processes WHERE workspace_id = $1",
      "agent_skills WHERE workspace_id = $1",
      "skills WHERE workspace_id = $1",
      "agent_servers WHERE workspace_id = $1",
      "servers WHERE workspace_id = $1",
      "usage_bins WHERE workspace_id = $1",
      "workspace_limits WHERE workspace_id = $1",
      "bots WHERE workspace_id = $1",
      "agents WHERE workspace_id = $1",
      "project_people WHERE project_id IN (SELECT id FROM projects WHERE workspace_id = $1)",
      "projects WHERE workspace_id = $1",
      "invitations WHERE workspace_id = $1",
      "links WHERE workspace_id = $1",
      "feed WHERE workspace_id = $1",
      "members WHERE workspace_id = $1",
      "workspaces WHERE id = $1",
    ]) {
      await unit.db.query(`DELETE FROM ${table}`, [workspaceId]);
    }
    unit.after(() => {
      for (const run of running.rows) tell(run.machine_id, run.id);
      feed.kick(workspaceId, null, FEED_DELETED);
    });
  });
}
