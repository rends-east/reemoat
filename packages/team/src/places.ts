import type pg from "pg";
import { TEAM_PLACES_MAX, type TeamAgentMode, type TeamPlace, type TeamPlaceId, type TeamProjectPlace } from "@reemoat/protocol";
import { transaction } from "./db.js";
import { enter, type Feed, type Unit } from "./feed.js";
import { announceProject, seenHeldProject } from "./projects.js";
import { badRequest, clean, newId, notFound, Refusal } from "./refusal.js";
import { guest, need, requireSight, type Sight } from "./sight.js";
import { isFinal } from "./statuses.js";

/** Projects' folders on machines, and what a machine asks about the folders it made for tasks. */

const PATH_MAX = 4_096;
const LABEL_MAX = 80;
const MODES: readonly string[] = ["in_place", "worktree"];

function pathGiven(value: unknown): string {
  const path = typeof value === "string" ? clean(value) : "";
  if (path.length > PATH_MAX || !/^(\/|[A-Za-z]:[\\/])/.test(path) || /\p{Cc}/u.test(path)) throw badRequest("path is the absolute path of a folder on that machine");
  return path;
}

function modeGiven(value: unknown): TeamAgentMode {
  if (typeof value !== "string" || !MODES.includes(value)) throw badRequest(`mode must be one of ${MODES.join(", ")}`);
  return value as TeamAgentMode;
}

/** Null where none is given: the folder's own name then. */
function labelGiven(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length > LABEL_MAX) throw badRequest(`label is at most ${LABEL_MAX} characters`);
  return clean(value).trim() || null;
}

const nameOf = (path: string): string => (path.split(/[\\/]/).filter((part) => part !== "").at(-1) ?? path).slice(0, LABEL_MAX);

const SELECT = "SELECT p.*, m.name AS machine_name, m.owner_id FROM project_places p JOIN machines m ON m.id = p.machine_id";

/** `reader` is told the path only of their own machine. */
const placeOf = (row: pg.QueryResultRow, reader: string): TeamProjectPlace => ({
  id: row.id,
  machineId: row.machine_id,
  machineName: row.machine_name,
  label: row.label,
  path: row.owner_id === reader ? row.path : null,
  mode: row.mode,
});

async function seen(db: pg.PoolClient, sight: Sight, projectId: string): Promise<void> {
  need(sight, "owner", "admin", "member");
  if (guest(sight)) throw notFound();
  await seenHeldProject(db, sight, projectId);
}

export async function listPlaces(pool: pg.Pool, workspaceId: string, userId: string, projectId: string): Promise<{ places: TeamProjectPlace[] }> {
  return transaction(
    pool,
    async (db) => {
      const sight = await requireSight(db, workspaceId, userId);
      await seen(db, sight, projectId);
      const { rows } = await db.query(`${SELECT} WHERE p.project_id = $1 ORDER BY p.ord`, [projectId]);
      return { places: rows.map((row) => placeOf(row, userId)) };
    },
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
  );
}

/** A folder is on somebody's disk: only that person puts it on a project. */
async function inserted(unit: Unit, sight: Sight, projectId: string, body: Record<string, unknown>): Promise<TeamProjectPlace> {
  const machineId = body["machineId"];
  if (typeof machineId !== "string" || !/^\w{1,100}$/.test(machineId)) throw badRequest("machineId names one of your machines");
  const path = pathGiven(body["path"]);
  const mode = modeGiven(body["mode"] ?? "in_place");
  const label = labelGiven(body["label"]) ?? nameOf(path);
  const machine = (await unit.db.query("SELECT owner_id FROM machines WHERE id = $1 AND removed_at IS NULL", [machineId])).rows[0];
  if (machine === undefined) throw new Refusal(404, "machine_not_found", "no such machine has connected here");
  if (machine.owner_id !== sight.userId) throw new Refusal(403, "machine_not_yours", "only the machine's owner puts a folder of it on a project");
  const id = newId("pl");
  const made = await unit.db.query(
    "INSERT INTO project_places (id, workspace_id, project_id, machine_id, path, mode, label, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (project_id, machine_id) DO NOTHING",
    [id, sight.workspaceId, projectId, machineId, path, mode, label, unit.now()],
  );
  if (made.rowCount === 0) throw new Refusal(409, "place_exists", "the project has a folder on that machine already");
  return placeOf((await unit.db.query(`${SELECT} WHERE p.id = $1`, [id])).rows[0], sight.userId);
}

/** Inside the write that makes the project. */
export async function placeGiven(unit: Unit, sight: Sight, projectId: string, body: Record<string, unknown>): Promise<void> {
  await seen(unit.db, sight, projectId);
  await inserted(unit, sight, projectId, body);
}

const changing = <T>(feed: Feed, workspaceId: string, userId: string, projectId: string, work: (unit: Unit, sight: Sight) => Promise<T>): Promise<T> =>
  feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    await seen(unit.db, sight, projectId);
    const done = await work(unit, sight);
    await announceProject(unit, workspaceId, projectId, "project.changed");
    return done;
  });

export const addPlace = (feed: Feed, workspaceId: string, userId: string, projectId: string, body: Record<string, unknown>): Promise<TeamProjectPlace> =>
  changing(feed, workspaceId, userId, projectId, (unit, sight) => inserted(unit, sight, projectId, body));

export function changePlace(feed: Feed, workspaceId: string, userId: string, projectId: string, placeId: string, body: Record<string, unknown>): Promise<TeamProjectPlace> {
  return changing(feed, workspaceId, userId, projectId, async (unit) => {
    const row = (await unit.db.query(`${SELECT} WHERE p.id = $1 AND p.project_id = $2`, [placeId, projectId])).rows[0];
    if (row === undefined) throw notFound();
    if (row.owner_id !== userId) throw new Refusal(403, "forbidden", "only the machine's owner changes its folder");
    const path = body["path"] === undefined ? (row.path as string) : pathGiven(body["path"]);
    const mode = body["mode"] === undefined ? (row.mode as TeamAgentMode) : modeGiven(body["mode"]);
    // A label that was the folder's own name follows the folder.
    const label = body["label"] !== undefined ? (labelGiven(body["label"]) ?? nameOf(path)) : row.label === nameOf(row.path) ? nameOf(path) : (row.label as string);
    await unit.db.query("UPDATE project_places SET path = $2, mode = $3, label = $4 WHERE id = $1", [placeId, path, mode, label]);
    return placeOf((await unit.db.query(`${SELECT} WHERE p.id = $1`, [placeId])).rows[0], userId);
  });
}

export async function deletePlace(feed: Feed, workspaceId: string, userId: string, projectId: string, placeId: string): Promise<void> {
  await changing(feed, workspaceId, userId, projectId, async (unit) => {
    if ((await unit.db.query("DELETE FROM project_places WHERE id = $1 AND project_id = $2", [placeId, projectId])).rowCount === 0) throw notFound();
  });
}

const open: TeamPlace = { open: true, since: null, gone: false };
const gone: TeamPlace = { open: false, since: null, gone: true };

async function placed(pool: pg.Pool, workspaceId: string, { kind, id }: TeamPlaceId): Promise<TeamPlace> {
  if (kind === "task") {
    const { rows } = await pool.query(
      "SELECT category, COALESCE((SELECT max(at) FROM history h WHERE h.task_id = t.id AND h.kind = 'status'), t.updated_at) AS since FROM tasks t WHERE t.id = $1 AND t.workspace_id = $2",
      [id, workspaceId],
    );
    if (rows[0] === undefined) return gone;
    return isFinal(rows[0].category) ? { open: false, since: Number(rows[0].since), gone: false } : open;
  }
  // A filing run, which no firing made, asks by its own id.
  const sql = {
    chat: "SELECT 1 FROM chats WHERE id = $1 AND workspace_id = $2",
    doc: "SELECT 1 FROM docs WHERE id = $1 AND workspace_id = $2",
    fire: "SELECT 1 FROM firings f JOIN autopilots a ON a.id = f.autopilot_id WHERE f.id = $1 AND a.workspace_id = $2 UNION ALL SELECT 1 FROM runs WHERE id = $1 AND workspace_id = $2",
  }[kind];
  if ((await pool.query(sql, [id, workspaceId])).rowCount === 0) return gone;
  return kind === "fire" ? { open: false, since: null, gone: false } : open;
}

/** In the order asked. An agent that is nowhere is gone; one this machine never ran is null, which keeps the folder. */
export async function askedPlaces(pool: pg.Pool, machineId: string, ids: readonly TeamPlaceId[]): Promise<(TeamPlace | null)[]> {
  const asked = ids.slice(0, TEAM_PLACES_MAX);
  const { rows } = await pool.query(
    "SELECT a.id, a.workspace_id, a.machine_id = $1 OR EXISTS (SELECT 1 FROM runs r WHERE r.agent_id = a.id AND r.machine_id = $1) AS here FROM agents a WHERE a.id = ANY($2)",
    [machineId, asked.map((one) => one.agent)],
  );
  const agents = new Map(rows.map((row) => [row.id as string, row]));
  const out: (TeamPlace | null)[] = [];
  for (const one of asked) {
    const agent = agents.get(one.agent);
    out.push(agent === undefined ? gone : agent.here === true ? await placed(pool, agent.workspace_id, one) : null);
  }
  return out;
}
