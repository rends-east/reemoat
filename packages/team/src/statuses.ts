import type pg from "pg";
import { TEAM_STATUS_ICONS, type TeamStatusIcon } from "@reemoat/protocol";
import { actorSight, type Actor } from "./actor.js";
import { transaction } from "./db.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { badRequest, notFound, Refusal } from "./refusal.js";
import { need } from "./sight.js";

/** A workspace's statuses: the seven every one has, and its own. */

export const CATEGORIES = ["unstarted", "started", "done", "closed"] as const;
export type Category = (typeof CATEGORIES)[number];

export const isFinal = (category: string): boolean => category === "done" || category === "closed";

export interface Status {
  key: string;
  name: string;
  description: string;
  category: Category;
  color: string;
  icon: TeamStatusIcon | null;
  parking: boolean;
  archived: boolean;
}

type Placed = Status & { position: number };

export function statusIcon(value: unknown): TeamStatusIcon | null {
  if (value === undefined || value === null) return null;
  const found = TEAM_STATUS_ICONS.find((one) => one === value);
  if (found === undefined) throw badRequest(`icon is one of ${TEAM_STATUS_ICONS.join(", ")}, or null`);
  return found;
}

const GAP = 1_000;
const OWN_MAX = 40;

const system = (key: string, name: string, category: Category, color: string, place: number): Placed => ({
  key,
  name,
  description: "",
  category,
  color,
  icon: null,
  parking: key === "backlog",
  archived: false,
  position: place * GAP,
});

const SYSTEM: readonly Placed[] = [
  system("backlog", "Backlog", "unstarted", "gray", 1),
  system("todo", "To do", "unstarted", "gray", 2),
  system("in_progress", "In progress", "started", "yellow", 1),
  system("in_review", "In review", "started", "blue", 2),
  system("blocked", "Blocked", "started", "red", 3),
  system("done", "Done", "done", "green", 1),
  system("cancelled", "Cancelled", "closed", "gray", 1),
];

const isSystem = (key: string): boolean => SYSTEM.some((one) => one.key === key);

const rank = (a: Placed, b: Placed): number => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) || a.position - b.position || (a.key < b.key ? -1 : 1);

async function placed(db: pg.PoolClient, workspaceId: string): Promise<Placed[]> {
  const { rows } = await db.query("SELECT key, name, description, category, color, icon, parking, archived, position FROM statuses WHERE workspace_id = $1", [workspaceId]);
  const held = (await db.query("SELECT backlog_parking FROM workspaces WHERE id = $1", [workspaceId])).rows[0];
  const system = SYSTEM.map((one) => (one.key === "backlog" ? { ...one, parking: held?.backlog_parking !== false } : one));
  return [...system, ...(rows as Placed[])].sort(rank);
}

const shown = ({ position: _position, ...status }: Placed): Status => status;

/** By category, then position; archived ones too, for what still names them. */
export const catalogue = async (db: pg.PoolClient, workspaceId: string): Promise<Status[]> => (await placed(db, workspaceId)).map(shown);

export const liveStatuses = async (db: pg.PoolClient, workspaceId: string): Promise<Status[]> => (await catalogue(db, workspaceId)).filter((one) => !one.archived);

/** The status a task may be written into; asked under the workspace's lock, so no archive passes beside it. */
export async function requireStatus(db: pg.PoolClient, workspaceId: string, key: string): Promise<Status> {
  const live = await liveStatuses(db, workspaceId);
  const found = live.find((one) => one.key === key);
  if (found === undefined) throw badRequest(`status must be one of ${live.map((one) => one.key).join(", ")}`);
  return found;
}

export async function ownStatuses(db: pg.PoolClient, workspaceId: string): Promise<Status[]> {
  return (await liveStatuses(db, workspaceId)).filter((one) => !isSystem(one.key));
}

export async function listStatuses(pool: pg.Pool, workspaceId: string, actor: Actor): Promise<Status[]> {
  return transaction(pool, async (db) => {
    await actorSight(db, workspaceId, actor);
    return catalogue(db, workspaceId);
  });
}

async function managing<T>(feed: Feed, workspaceId: string, userId: string, work: (unit: Unit, all: Placed[]) => Promise<T>): Promise<T> {
  return feed.write(async (unit) => {
    need(await enter(unit, workspaceId, userId), "owner", "admin");
    return work(unit, await placed(unit.db, workspaceId));
  });
}

function requireName(all: Placed[], name: string, except: string | null): void {
  const folded = name.toLowerCase();
  if (all.some((one) => !one.archived && one.key !== except && one.name.toLowerCase() === folded)) throw new Refusal(409, "status_taken", "there is a status of that name");
}

const noParking = (category: Category): void => {
  if (isFinal(category)) throw badRequest("parking is not for a status that is done or closed");
};

/** From the name's Latin letters, else from the category and a number; one that is taken gets a number. */
function madeKey(all: Placed[], name: string, category: Category): string {
  const taken = new Set(all.map((one) => one.key));
  const cut = (text: string, length: number): string => text.slice(0, length).replace(/_+$/, "");
  const slug = cut(
    name
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+/, ""),
    32,
  );
  const latin = /[a-z]/.test(slug);
  if (latin && !taken.has(slug)) return slug;
  for (let n = latin ? 2 : 1; ; n += 1) {
    const key = latin ? `${cut(slug, 31 - String(n).length)}_${n}` : `${category}_${n}`;
    if (!taken.has(key)) return key;
  }
}

export interface NewStatus {
  name: string;
  category: Category;
  key?: string;
  description: string;
  color: string;
  icon: TeamStatusIcon | null;
  parking: boolean;
}

/** Inside a write already begun, under the workspace's lock; the writer's right is the caller's to judge. */
export async function createStatusIn(unit: Unit, workspaceId: string, wanted: NewStatus): Promise<Status> {
  const all = await placed(unit.db, workspaceId);
  if (wanted.parking) noParking(wanted.category);
  if (wanted.key !== undefined && all.some((one) => one.key === wanted.key)) throw new Refusal(409, "status_taken", "that key is taken");
  requireName(all, wanted.name, null);
  if (all.filter((one) => !one.archived && !isSystem(one.key)).length >= OWN_MAX) throw new Refusal(409, "too_many_statuses", `at most ${OWN_MAX} statuses of your own`);
  const position = Math.max(0, ...all.filter((one) => one.category === wanted.category).map((one) => one.position)) + GAP;
  const made: Status = {
    key: wanted.key ?? madeKey(all, wanted.name, wanted.category),
    name: wanted.name,
    description: wanted.description,
    category: wanted.category,
    color: wanted.color,
    icon: wanted.icon,
    parking: wanted.parking,
    archived: false,
  };
  await unit.db.query(
    "INSERT INTO statuses (workspace_id, key, name, folded, description, category, color, parking, position, icon) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
    [workspaceId, made.key, made.name, made.name.toLowerCase(), made.description, made.category, made.color, made.parking, position, made.icon],
  );
  await unit.emit(workspaceId, "status.changed", {});
  return made;
}

export const createStatus = (feed: Feed, workspaceId: string, userId: string, wanted: NewStatus): Promise<Status> =>
  managing(feed, workspaceId, userId, (unit) => createStatusIn(unit, workspaceId, wanted));

function own(all: Placed[], key: string): Placed {
  if (isSystem(key)) throw new Refusal(403, "forbidden", "the built-in statuses are not changed");
  const found = all.find((one) => one.key === key);
  if (found === undefined) throw notFound();
  return found;
}

/** Puts it at `index` among its category's live ones; the built-in ones stay where they are and the own ones are spread between. */
async function reorder(db: pg.PoolClient, workspaceId: string, all: Placed[], moved: Placed, index: number): Promise<void> {
  const list = all.filter((one) => !one.archived && one.category === moved.category && one.key !== moved.key);
  list.splice(index, 0, moved);
  let low: number | null = null;
  for (let i = 0; i < list.length; ) {
    let end = i;
    while (end < list.length && !isSystem((list[end] as Placed).key)) end += 1;
    const count = end - i;
    const high: number = list[end]?.position ?? (low ?? 0) + GAP * (count + 1);
    const from: number = low ?? high - GAP * (count + 1);
    for (let n = 0; n < count; n += 1) {
      await db.query("UPDATE statuses SET position = $3 WHERE workspace_id = $1 AND key = $2", [workspaceId, (list[i + n] as Placed).key, from + ((high - from) * (n + 1)) / (count + 1)]);
    }
    low = list[end]?.position ?? low;
    i = end + 1;
  }
}

export interface StatusChange {
  name?: string;
  description?: string;
  color?: string;
  icon?: TeamStatusIcon | null;
  parking?: boolean;
  position?: number;
  /** Only `false`: an archived one is brought back. */
  archived?: false;
}

/** The processes holding that status: every named one, or every one that hands on there. */
async function holding(db: pg.PoolClient, workspaceId: string, key: string, handoff: boolean): Promise<{ id: string; name: string }[]> {
  const { rows } = await db.query(
    "SELECT p.id, p.name FROM processes p WHERE p.workspace_id = $1 AND ($3 OR p.id <> 'default') AND EXISTS " +
      "(SELECT 1 FROM jsonb_array_elements(p.steps) s WHERE s->>'status' = $2 AND (NOT $3 OR s->'handler'->>'type' <> 'none')) ORDER BY p.ord",
    [workspaceId, key, handoff],
  );
  return rows.map((row) => ({ id: row.id as string, name: row.name as string }));
}

/** Parked tasks are marked by the status, so they are written again when it changes. */
const marked = (unit: Unit, workspaceId: string, key: string): Promise<unknown> => unit.db.query("UPDATE tasks SET status = status WHERE workspace_id = $1 AND status = $2", [workspaceId, key]);

async function refuseHandoff(unit: Unit, workspaceId: string, key: string): Promise<void> {
  const processes = await holding(unit.db, workspaceId, key, true);
  if (processes.length > 0) throw new Refusal(409, "status_has_handoff", "a process hands tasks on in that status", { processes: processes.map((one) => one.name) });
}

/** Whether agents start in Backlog: the one thing of a built-in status a workspace says for itself. */
async function parkBacklog(unit: Unit, workspaceId: string, before: Placed, parking: boolean): Promise<Status> {
  if (parking !== before.parking) {
    if (parking) await refuseHandoff(unit, workspaceId, before.key);
    await unit.db.query("UPDATE workspaces SET backlog_parking = $2 WHERE id = $1", [workspaceId, parking]);
    await marked(unit, workspaceId, before.key);
    await unit.emit(workspaceId, "status.changed", {});
  }
  return shown({ ...before, parking });
}

/** Back among its kind, last. */
async function restore(unit: Unit, workspaceId: string, all: Placed[], before: Placed): Promise<Status> {
  requireName(all, before.name, before.key);
  if (all.filter((one) => !one.archived && !isSystem(one.key)).length >= OWN_MAX) throw new Refusal(409, "too_many_statuses", `at most ${OWN_MAX} statuses of your own`);
  const position = Math.max(0, ...all.filter((one) => !one.archived && one.category === before.category).map((one) => one.position)) + GAP;
  await unit.db.query("UPDATE statuses SET archived = false, position = $3 WHERE workspace_id = $1 AND key = $2", [workspaceId, before.key, position]);
  await unit.emit(workspaceId, "status.changed", {});
  return shown({ ...before, archived: false, position });
}

export async function changeStatus(feed: Feed, workspaceId: string, userId: string, key: string, change: StatusChange): Promise<Status> {
  return managing(feed, workspaceId, userId, async (unit, all) => {
    if (key === "backlog" && change.parking !== undefined && Object.keys(change).length === 1) {
      return parkBacklog(unit, workspaceId, all.find((one) => one.key === key) as Placed, change.parking);
    }
    const before = own(all, key);
    if (change.archived === false) {
      if (Object.keys(change).length !== 1) throw badRequest("archived is sent alone");
      return before.archived ? restore(unit, workspaceId, all, before) : shown(before);
    }
    if (before.archived) throw new Refusal(409, "status_archived", "that status is archived");
    if (change.parking === true) noParking(before.category);
    if (change.name !== undefined) requireName(all, change.name, key);
    if (change.parking === true && !before.parking) await refuseHandoff(unit, workspaceId, key);
    const after = {
      ...before,
      name: change.name ?? before.name,
      description: change.description ?? before.description,
      color: change.color ?? before.color,
      icon: change.icon === undefined ? before.icon : change.icon,
      parking: change.parking ?? before.parking,
    };
    await unit.db.query("UPDATE statuses SET name = $3, folded = $4, description = $5, color = $6, parking = $7, icon = $8 WHERE workspace_id = $1 AND key = $2", [
      workspaceId,
      key,
      after.name,
      after.name.toLowerCase(),
      after.description,
      after.color,
      after.parking,
      after.icon,
    ]);
    // Written again, so that the trigger marks its tasks anew.
    if (after.parking !== before.parking) await marked(unit, workspaceId, key);
    if (change.position !== undefined) await reorder(unit.db, workspaceId, all, after, change.position);
    await unit.emit(workspaceId, "status.changed", {});
    return shown(after);
  });
}

export async function deleteStatus(feed: Feed, workspaceId: string, userId: string, key: string): Promise<void> {
  await managing(feed, workspaceId, userId, async (unit, all) => {
    if (own(all, key).archived) return;
    const { rows } = await unit.db.query("SELECT count(*)::int AS n FROM tasks WHERE workspace_id = $1 AND status = $2", [workspaceId, key]);
    const processes = await holding(unit.db, workspaceId, key, false);
    if (rows[0].n > 0) throw new Refusal(409, "status_in_use", "tasks are in that status", { count: rows[0].n, processes });
    if (processes.length > 0) throw new Refusal(409, "status_in_process", "processes hold that status", { count: 0, processes });
    await unit.db.query("UPDATE statuses SET archived = true WHERE workspace_id = $1 AND key = $2", [workspaceId, key]);
    await unit.emit(workspaceId, "status.changed", {});
  });
}
