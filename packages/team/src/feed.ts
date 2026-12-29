import type pg from "pg";
import { WebSocket } from "ws";
import { transaction } from "./db.js";
import { notFound } from "./refusal.js";
import { requireSight, seenEvent, sightOf, visibleProjects, type AgentReaders, type Role, type Scope, type Sight } from "./sight.js";

export type FeedKind =
  | "workspace.changed"
  | "member.added"
  | "member.changed"
  | "member.removed"
  | "project.created"
  | "project.changed"
  | "project.people"
  | "project.gone"
  | "folder.changed"
  | "folder.deleted"
  | "agent.created"
  | "task.created"
  | "task.changed"
  | "run.changed"
  | "run.events"
  | "comment.created"
  | "comment.changed"
  | "comment.deleted"
  | "history.added"
  | "task.deleted"
  | "status.changed"
  | "process.changed"
  | "process.deleted"
  | "label.created"
  | "label.changed"
  | "label.deleted"
  | "property.created"
  | "property.changed"
  | "property.deleted"
  | "subscribers.changed"
  | "inbox.changed"
  | "unread.changed"
  | "preferences.changed"
  | "chat.changed"
  | "checkin.changed"
  | "chat.deleted"
  | "doc.changed"
  | "doc.deleted"
  | "docs.tree"
  | "doc.comments"
  | "view.changed"
  | "view.deleted"
  | "pins.changed"
  | "view_preferences.changed"
  | "autopilot.changed"
  | "autopilot.deleted"
  | "autopilot.firing"
  | "wakeups.changed"
  | "git.changed"
  | "pulls.changed"
  | "squad.changed"
  | "squad.deleted"
  | "skill.changed"
  | "skill.deleted"
  | "extensions.changed"
  | "server.changed"
  | "server.deleted"
  | "account.changed"
  | "messenger.changed"
  | "messenger.linked"
  | "limits.changed"
  | "plan.changed"
  | "launch.changed"
  | "agent_builder.draft";

/** Close codes of a feed: gone from the workspace, the workspace gone, and a role that changed. */
export const FEED_LEFT = 4403;
export const FEED_DELETED = 4404;
export const FEED_ROLE = 4409;
/** Rows after the reader's number are gone: everything is to be read again. */
export const FEED_BEHIND = 4410;
export const FEED_KEPT_MS = 7 * 24 * 60 * 60_000;

/** By number, not by time alone: what is kept of a workspace stays without gaps. */
export async function sweepFeed(pool: pg.Pool, now: number): Promise<void> {
  await pool.query(
    "DELETE FROM feed f USING (SELECT workspace_id, max(seq) AS seq FROM feed WHERE at < $1 GROUP BY workspace_id) old WHERE f.workspace_id = old.workspace_id AND f.seq <= old.seq",
    [now - FEED_KEPT_MS],
  );
}

/** A transaction that writes feed rows. Lock its workspaces before anything else in it, or two writers deadlock. */
/** A chat's answers are the one place its words are in the feed; a deleted chat takes them out of it. */
export async function unsayChat(db: pg.PoolClient, workspaceId: string, chatId: string): Promise<void> {
  await db.query("UPDATE feed SET data = (data::jsonb || '{\"text\":null}')::json WHERE workspace_id = $1 AND kind = 'run.changed' AND data->>'chatId' = $2", [workspaceId, chatId]);
}

export interface Unit {
  db: pg.PoolClient;
  emit(workspaceId: string, kind: FeedKind, data: unknown, scope?: Scope): Promise<void>;
  /** One personal row for each of `users`, in one query. */
  emitTo(workspaceId: string, kind: FeedKind, data: unknown, users: string[], scope: Scope): Promise<void>;
  /** One row for each of `datas`, in one query. */
  emitAll(workspaceId: string, kind: FeedKind, datas: unknown[], scope: Scope): Promise<void>;
  /** Runs at the end of the write, still inside it; a key is taken once. */
  defer(key: string, work: () => Promise<void>): void;
  /** Runs once the write is committed. */
  after(then: () => void): void;
  /** The server's clock, by which everything that falls due is judged. */
  now(): number;
  /** Something may be due already: the timers look once this is committed. */
  due(): void;
  /** Tells a machine there may be work for it, once the write is committed. */
  work(machineId: string): void;
}

/** Answers the ids that were there to lock. */
export async function lockWorkspaces(db: pg.PoolClient, ids: string[]): Promise<string[]> {
  const { rows } = await db.query("SELECT id FROM workspaces WHERE id = ANY($1) ORDER BY id FOR NO KEY UPDATE", [ids]);
  return rows.map((row) => row.id as string);
}

/** A person's write: the workspace row first, then who they are in it as of that lock. */
export async function enter(unit: Unit, workspaceId: string, userId: string): Promise<Sight> {
  if ((await lockWorkspaces(unit.db, [workspaceId])).length === 0) throw notFound();
  return requireSight(unit.db, workspaceId, userId);
}

interface Watcher {
  socket: WebSocket;
  workspaceId: string;
  userId: string;
  role: Role;
  sent: number;
  busy: boolean;
  dirty: boolean;
  quiet?: NodeJS.Timeout;
}

const PAGE = 200;
/** A page cannot see protocol pings, so silence is broken in words. */
const ALIVE_MS = 25_000;

export class Feed {
  private readonly watchers = new Map<string, Set<Watcher>>();

  /** Told after a write that left something due. */
  onDue: () => void = () => {};
  onWork: (machineId: string) => void = () => {};

  private constructor(
    private readonly pool: pg.Pool,
    private readonly onWarning: (message: string) => void,
    readonly now: () => number,
  ) {}

  static create(pool: pg.Pool, onWarning: (message: string) => void, now: () => number = Date.now): Feed {
    return new Feed(pool, onWarning, now);
  }

  async write<T>(work: (unit: Unit) => Promise<T>): Promise<T> {
    const touched = new Set<string>();
    const later: (() => void)[] = [];
    let due = false;
    const deferred = new Map<string, () => Promise<void>>();
    const result = await transaction(this.pool, async (db) => {
      const done = await work({
        db,
        emitTo: async (workspaceId, kind, data, users, scope) => {
          const insert =
            "WITH n AS (UPDATE workspaces SET feed_seq = feed_seq + $2 WHERE id = $1 RETURNING feed_seq) " +
            "INSERT INTO feed (workspace_id, seq, kind, data, meta) SELECT $1, n.feed_seq - $2 + u.i, $3, $4::json, ($5::jsonb || jsonb_build_object('to', u.id))::json " +
            "FROM n, unnest($6::text[]) WITH ORDINALITY u(id, i)";
          await db.query(insert, [workspaceId, users.length, kind, JSON.stringify(data), JSON.stringify(scope), users]);
          touched.add(workspaceId);
        },
        emitAll: async (workspaceId, kind, datas, scope) => {
          if (datas.length === 0) return;
          const insert =
            "WITH n AS (UPDATE workspaces SET feed_seq = feed_seq + $2 WHERE id = $1 RETURNING feed_seq) " +
            "INSERT INTO feed (workspace_id, seq, kind, data, meta) SELECT $1, n.feed_seq - $2 + u.i, $3, u.data, $4::json " +
            "FROM n, json_array_elements($5::json) WITH ORDINALITY u(data, i)";
          await db.query(insert, [workspaceId, datas.length, kind, JSON.stringify(scope), JSON.stringify(datas)]);
          touched.add(workspaceId);
        },
        defer: (key, then) => void deferred.set(key, then),
        emit: async (workspaceId, kind, data, scope = {}) => {
          const { rows } = await db.query("UPDATE workspaces SET feed_seq = feed_seq + 1 WHERE id = $1 RETURNING feed_seq", [workspaceId]);
          const insert = "INSERT INTO feed (workspace_id, seq, kind, data, meta) VALUES ($1, $2, $3, $4, $5)";
          await db.query(insert, [workspaceId, rows[0].feed_seq, kind, JSON.stringify(data), JSON.stringify(scope)]);
          touched.add(workspaceId);
        },
        after: (then) => later.push(then),
        now: this.now,
        due: () => (due = true),
        work: (machineId) => later.push(() => this.onWork(machineId)),
      });
      // What one of these defers runs in turn.
      for (const then of deferred.values()) await then();
      return done;
    });
    // Before the pumps: whoever is put out reads nothing more.
    for (const then of later) then();
    if (due) this.onDue();
    for (const id of touched) for (const watcher of this.watchers.get(id) ?? []) this.pump(watcher);
    return result;
  }

  /** Closes a person's feeds of a workspace, or everybody's. */
  kick(workspaceId: string, userId: string | null, code: number): void {
    for (const watcher of this.watchers.get(workspaceId) ?? []) {
      if (userId === null || watcher.userId === userId) watcher.socket.close(code);
    }
  }

  /** `hello`, then every row after `after`, then what comes: all read from the table in number order. */
  async watch(socket: WebSocket, workspaceId: string, userId: string, after: number): Promise<void> {
    const sight = await sightOf(this.pool, workspaceId, userId);
    if (sight === null) return socket.close(FEED_LEFT);
    const watcher: Watcher = { socket, workspaceId, userId, role: sight.role, sent: after, busy: true, dirty: false };
    let set = this.watchers.get(workspaceId);
    if (set === undefined) this.watchers.set(workspaceId, (set = new Set()));
    set.add(watcher);
    watcher.quiet = setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "alive" }));
    }, ALIVE_MS);
    watcher.quiet.unref();
    socket.on("close", () => {
      clearInterval(watcher.quiet);
      set.delete(watcher);
      if (set.size === 0 && this.watchers.get(workspaceId) === set) this.watchers.delete(workspaceId);
    });
    const { rows } = await this.pool.query("SELECT w.feed_seq, (SELECT min(f.seq) FROM feed f WHERE f.workspace_id = w.id) AS oldest FROM workspaces w WHERE w.id = $1", [workspaceId]);
    const oldest = rows[0]?.oldest ?? null;
    if (rows[0] !== undefined && after < (oldest === null ? Number(rows[0].feed_seq) : Number(oldest) - 1)) return socket.close(FEED_BEHIND);
    socket.send(JSON.stringify({ type: "hello", seq: Number(rows[0]?.feed_seq ?? 0) }));
    watcher.busy = false;
    this.pump(watcher);
  }

  private pump(watcher: Watcher): void {
    if (watcher.busy) {
      watcher.dirty = true;
      return;
    }
    watcher.busy = true;
    this.drain(watcher).then(
      () => (watcher.busy = false),
      (error: unknown) => {
        this.onWarning(`feed: ${String(error)}`);
        // Closed rather than left behind: the reader comes back from its last number.
        watcher.socket.terminate();
      },
    );
  }

  /** A page of rows and what the reader sees now, in one snapshot. */
  private page(watcher: Watcher): Promise<{ rows: pg.QueryResultRow[]; sight: Sight | null; projects: Set<string>; agents: Map<string, AgentReaders>; gone: boolean }> {
    return transaction(
      this.pool,
      async (db) => {
        const { rows } = await db.query("SELECT seq, kind, data, meta FROM feed WHERE workspace_id = $1 AND seq > $2 ORDER BY seq LIMIT $3", [watcher.workspaceId, watcher.sent, PAGE]);
        const sight = await sightOf(db, watcher.workspaceId, watcher.userId);
        const projects = sight === null ? new Set<string>() : await visibleProjects(db, sight);
        const gone = sight === null && (await db.query("SELECT 1 FROM workspaces WHERE id = $1", [watcher.workspaceId])).rowCount === 0;
        const named = rows.filter((row) => row.kind === "agent.created").map((row) => String(row.data.id));
        const found =
          named.length === 0
            ? []
            : (await db.query("SELECT a.id, h.owner_id, a.access_mode, a.access_targets FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = ANY($1)", [named])).rows;
        const agents = new Map<string, AgentReaders>(found.map((row) => [row.id, { ownerId: row.owner_id, mode: row.access_mode, targets: row.access_targets }]));
        return { rows, sight, projects, agents, gone };
      },
      "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
    );
  }

  private async drain(watcher: Watcher): Promise<void> {
    do {
      watcher.dirty = false;
      for (;;) {
        if (watcher.socket.readyState !== WebSocket.OPEN) return;
        const { rows, sight, projects, agents, gone } = await this.page(watcher);
        if (sight === null) return watcher.socket.close(gone ? FEED_DELETED : FEED_LEFT);
        if (sight.role !== watcher.role) return watcher.socket.close(FEED_ROLE);
        let flushed: Promise<void> | null = null;
        for (const row of rows) {
          const seen = seenEvent(sight, projects, row.kind, row.data, row.meta ?? {}, agents);
          const message = JSON.stringify({ type: "event", seq: Number(row.seq), ...seen });
          flushed = new Promise((resolve) => watcher.socket.send(message, () => resolve()));
          watcher.sent = Number(row.seq);
          watcher.quiet?.refresh();
        }
        await flushed;
        if (rows.length < PAGE) break;
      }
    } while (watcher.dirty);
  }
}
