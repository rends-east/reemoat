import type pg from "pg";
import { maskArgs, type TeamDeclaredLaunch, type TeamLaunch, type TeamMachineMessage, type TeamServerMessage } from "@reemoat/protocol";
import { actorSight, authorOf, type Actor } from "./actor.js";
import { masked } from "./answer.js";
import { transaction } from "./db.js";
import { mayStart } from "./dispatch.js";
import { lockWorkspaces, type Feed, type Unit } from "./feed.js";
import { record } from "./history.js";
import { clean, newId, notFound, Refusal } from "./refusal.js";
import { guest, type Sight } from "./sight.js";
import { heldTask } from "./tasks.js";
import { projectOf } from "./thread.js";

/** Servers and previews a task's run brought up: the machine says what they are, the server keeps it and carries commands. */

const UNTAKEN_MS = 30_000;
const SILENT_MS = 2 * 60_000;
const LOG_KEPT_MS = 10 * 60_000;
const FAILED_SHOWN_MS = 60 * 60_000;
const ENDED_KEPT_MS = 7 * 24 * 60 * 60_000;
const LISTED_MAX = 50;
const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";

export type LaunchAction = "start" | "stop" | "restart" | "logs";

export interface LaunchLinks {
  online(machineId: string): boolean;
  command(machineId: string, message: Extract<TeamServerMessage, { type: "launch_command" }>): void;
}

/** The machine knows its own secrets; here only what has a shape of one. */
const ASSIGNED = /((?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?)["']?\s*[=:]\s*["']?)[^\s"']+/gi;
const covered = (text: string): string => masked(clean(text).split("\n").map((line) => maskArgs([line])[0]!.replace(ASSIGNED, "$1****")).join("\n"));

/** A page opens it as a link, so a machine's word is not taken for its scheme. */
const page = (url: string): string => (/^https?:\/\//i.test(url) ? covered(url) : "");

const announce = async (unit: Unit, workspaceId: string, taskId: string): Promise<void> =>
  unit.emit(workspaceId, "launch.changed", { taskId }, { project: await projectOf(unit.db, taskId), staff: true });

/** The task runs among `ids` that were this machine's. */
async function ownRuns(db: pg.PoolClient, machineId: string, ids: string[]): Promise<Map<string, { workspace: string; task: string }>> {
  const { rows } = await db.query("SELECT id, workspace_id, task_id FROM runs WHERE machine_id = $1 AND id = ANY($2) AND task_id IS NOT NULL", [machineId, ids]);
  return new Map(rows.map((row) => [row.id as string, { workspace: row.workspace_id as string, task: row.task_id as string }]));
}

const COLUMNS = ["run_id", "source", "kind", "repo", "name", "label", "url", "port", "state", "detail", "excerpt", "started_at", "expires_at", "ended_at"] as const;

/** The machine's full list: what it no longer names and was live is over. */
export async function toldLaunches(feed: Feed, machineId: string, items: TeamLaunch[]): Promise<void> {
  await feed.write(async (unit) => {
    const runs = await ownRuns(unit.db, machineId, items.map((one) => clean(one.runId)));
    const gone = await unit.db.query("SELECT workspace_id, task_id, key FROM launches WHERE machine_id = $1 AND state IN ('starting', 'running')", [machineId]);
    const named = new Set(items.map((one) => clean(one.key)));
    const lost = gone.rows.filter((row) => !named.has(row.key));
    await lockWorkspaces(unit.db, [...new Set([...[...runs.values()].map((one) => one.workspace), ...lost.map((row) => row.workspace_id as string)])]);
    const changed = new Map<string, string>();
    for (const one of items) {
      const run = runs.get(one.runId);
      if (run === undefined) continue;
      const values = [clean(one.runId), one.source, one.kind, clean(one.repo), clean(one.name), covered(one.label), page(one.url), one.port, one.state, covered(one.detail), covered(one.excerpt), one.startedAt, one.expiresAt, one.endedAt];
      const at = (i: number): string => `$${i + 6}`;
      const written = await unit.db.query(
        `INSERT INTO launches (id, machine_id, key, workspace_id, task_id, ${COLUMNS.join(", ")}) VALUES ($1, $2, $3, $4, $5, ${COLUMNS.map((_, i) => at(i)).join(", ")}) ` +
          `ON CONFLICT (machine_id, key) DO UPDATE SET ${COLUMNS.map((column, i) => `${column} = ${at(i)}`).join(", ")} ` +
          `WHERE launches.task_id = $5 AND (${COLUMNS.map((column) => `launches.${column}`).join(", ")}) IS DISTINCT FROM (${COLUMNS.map((column) => `EXCLUDED.${column}`).join(", ")})`,
        [newId("la"), machineId, clean(one.key), run.workspace, run.task, ...values],
      );
      if (written.rowCount !== 0) changed.set(run.task, run.workspace);
    }
    for (const row of lost) {
      await unit.db.query("UPDATE launches SET state = 'stopped', ended_at = $3 WHERE machine_id = $1 AND key = $2", [machineId, row.key, unit.now()]);
      changed.set(row.task_id, row.workspace_id);
    }
    for (const [task, workspace] of changed) await announce(unit, workspace, task);
  });
}

export async function toldDeclared(feed: Feed, machineId: string, runId: string, items: TeamDeclaredLaunch[]): Promise<void> {
  await feed.write(async (unit) => {
    const run = (await ownRuns(unit.db, machineId, [clean(runId)])).get(runId);
    if (run === undefined) return;
    await lockWorkspaces(unit.db, [run.workspace]);
    const kept = JSON.stringify(items.map((one) => ({ repo: clean(one.repo), name: one.name, label: covered(one.label), start: clean(one.start), ...(one.stop === undefined ? {} : { stop: clean(one.stop) }) })));
    // An older run of the task says nothing over a newer one.
    const written = await unit.db.query(
      "INSERT INTO launch_declared (task_id, machine_id, workspace_id, run_id, items, reported_at) VALUES ($1, $2, $3, $4, $5, $6) " +
        "ON CONFLICT (task_id, machine_id) DO UPDATE SET run_id = $4, items = $5, reported_at = $6 " +
        "WHERE (launch_declared.run_id <> $4 OR launch_declared.items::text <> $5::text) AND (SELECT ord FROM runs WHERE id = $4) >= COALESCE((SELECT ord FROM runs WHERE id = launch_declared.run_id), 0)",
      [run.task, machineId, run.workspace, clean(runId), kept, unit.now()],
    );
    if (written.rowCount !== 0) await announce(unit, run.workspace, run.task);
  });
}

export async function commandTaken(pool: pg.Pool, machineId: string, id: string, now: number): Promise<void> {
  await pool.query("UPDATE launch_commands SET taken_at = $3 WHERE id = $1 AND machine_id = $2 AND taken_at IS NULL AND created_at > $4", [clean(id), machineId, now, now - UNTAKEN_MS]);
}

/** A late answer still counts, of a command that was taken. */
export async function commandDone(feed: Feed, machineId: string, result: Extract<TeamMachineMessage, { type: "launch_result" }>): Promise<void> {
  await feed.write(async (unit) => {
    const found = (await unit.db.query("SELECT * FROM launch_commands WHERE id = $1 AND machine_id = $2", [clean(result.id), machineId])).rows[0];
    if (found === undefined) return;
    await lockWorkspaces(unit.db, [found.workspace_id]);
    const output = found.action === "logs" && result.ok ? covered(result.output ?? "") : null;
    const done = await unit.db.query("UPDATE launch_commands SET completed_at = $2, ok = $3, error = $4, output = $5, code = $6 WHERE id = $1 AND completed_at IS NULL AND taken_at IS NOT NULL", [found.id, unit.now(), result.ok, covered(result.error), output, result.ok ? null : (result.code ?? null)]);
    if (done.rowCount === 0 || found.action === "logs") return;
    if (result.ok) await record(unit, found.workspace_id, found.task_id, { type: found.actor_type, id: found.actor_id }, "launch", { action: found.action, name: found.name }, true);
    await announce(unit, found.workspace_id, found.task_id);
  });
}

type Status = "pending" | "succeeded" | "failed" | "expired";

const statusOf = (row: pg.QueryResultRow, now: number): Status => {
  if (row.completed_at !== null) return row.ok ? "succeeded" : "failed";
  const waits = row.taken_at === null ? now - Number(row.created_at) < UNTAKEN_MS : now - Number(row.taken_at) < SILENT_MS;
  return waits ? "pending" : "expired";
};

const commandOf = (row: pg.QueryResultRow, now: number) => ({
  id: row.id as string,
  action: row.action as LaunchAction,
  status: statusOf(row, now),
  error: row.error as string,
  ...(row.code === null ? {} : { code: row.code as string }),
  taskId: row.task_id as string,
  launchId: row.launch_id as string | null,
  machineId: row.machine_id as string,
  runId: row.run_id as string,
  repo: row.repo as string,
  name: row.name as string,
  actor: { type: row.actor_type as "person" | "agent", id: row.actor_id as string },
  createdAt: Number(row.created_at),
  completedAt: row.completed_at === null ? null : Number(row.completed_at),
});

/** The task, to somebody who may read its launches: whoever sees it and is no guest. */
async function seenTaskOf(db: pg.PoolClient, workspaceId: string, actor: Actor, taskId: string): Promise<{ sight: Sight; task: pg.QueryResultRow }> {
  const sight = await actorSight(db, workspaceId, actor);
  const task = await heldTask(db, sight, taskId);
  if (guest(sight)) throw new Refusal(403, "forbidden", "your role does not allow this");
  return { sight, task };
}

/** Running a repository's code as the machine's owner takes the right to start that agent there. */
async function mayControl(db: pg.PoolClient, sight: Sight, projectId: string | null, runId: string, machineId: string): Promise<boolean> {
  const run = (await db.query("SELECT agent_id FROM runs WHERE id = $1", [runId])).rows[0];
  if (run === undefined) return false;
  const may = await mayStart(db, sight.workspaceId, run.agent_id, sight.userId, projectId);
  return !("reason" in may) && may.agent.machineId === machineId;
}

export async function listLaunches(pool: pg.Pool, workspaceId: string, actor: Actor, taskId: string, links: Pick<LaunchLinks, "online">, now: number) {
  return transaction(
    pool,
    async (db) => {
      const { sight, task } = await seenTaskOf(db, workspaceId, actor, taskId);
      const names = new Map(
        (await db.query("SELECT id, name, launches FROM machines WHERE id IN (SELECT machine_id FROM launches WHERE task_id = $1 UNION SELECT machine_id FROM launch_declared WHERE task_id = $1 UNION SELECT machine_id FROM launch_commands WHERE task_id = $1)", [taskId])).rows.map((row) => [row.id as string, row]),
      );
      const rights = new Map<string, boolean>();
      const can = async (runId: string, machineId: string): Promise<boolean> => {
        const key = `${runId} ${machineId}`;
        if (!rights.has(key)) rights.set(key, actor.run === null && (await mayControl(db, sight, task.project_id, runId, machineId)));
        return rights.get(key)!;
      };
      const commands = (await db.query("SELECT * FROM launch_commands WHERE task_id = $1 AND action <> 'logs' AND created_at > $2 ORDER BY created_at DESC, id LIMIT $3", [taskId, now - FAILED_SHOWN_MS, LISTED_MAX * 2])).rows.map((row) => commandOf(row, now));
      const pending = commands.filter((one) => one.status === "pending");
      // Only the last word about each counts.
      const last = new Map<string, (typeof commands)[number]>();
      for (const one of commands) {
        const key = `${one.machineId}\n${one.repo}\n${one.name}`;
        if (!last.has(key)) last.set(key, one);
      }
      const failed = [...last.values()].filter((one) => one.status === "failed" || one.status === "expired");
      const rows = (await db.query("SELECT * FROM launches WHERE task_id = $1 AND (ended_at IS NULL OR ended_at > $2) ORDER BY ended_at DESC NULLS FIRST, started_at DESC, id LIMIT $3", [taskId, now - ENDED_KEPT_MS, LISTED_MAX])).rows;
      const launches = [];
      for (const row of rows) {
        const online = links.online(row.machine_id);
        const live = row.state === "starting" || row.state === "running";
        const declared = row.source === "config";
        launches.push({
          id: row.id as string,
          machineId: row.machine_id as string,
          machineName: (names.get(row.machine_id)?.name ?? "") as string,
          runId: row.run_id as string,
          source: row.source as "config" | "detected",
          kind: row.kind as "server" | "app",
          repo: row.repo as string,
          name: row.name as string,
          label: row.label as string,
          url: row.url as string,
          port: row.port as number | null,
          state: (live && !online ? "unreachable" : row.state) as TeamLaunch["state"] | "unreachable",
          detail: row.detail as string,
          excerpt: row.excerpt as string,
          startedAt: Number(row.started_at),
          expiresAt: row.expires_at === null ? null : Number(row.expires_at),
          endedAt: row.ended_at === null ? null : Number(row.ended_at),
          controllable: declared && online && names.get(row.machine_id)?.launches === true,
          canControl: declared && (await can(row.run_id, row.machine_id)),
          pending: pending.find((one) => one.launchId === row.id || (declared && one.machineId === row.machine_id && one.repo === row.repo && one.name === row.name))?.action ?? null,
        });
      }
      const declared = [];
      for (const row of (await db.query("SELECT * FROM launch_declared WHERE task_id = $1 ORDER BY reported_at DESC, machine_id", [taskId])).rows) {
        const items = row.items as TeamDeclaredLaunch[];
        if (items.length === 0) continue;
        declared.push({
          machineId: row.machine_id as string,
          machineName: (names.get(row.machine_id)?.name ?? "") as string,
          runId: row.run_id as string,
          reportedAt: Number(row.reported_at),
          online: links.online(row.machine_id) && names.get(row.machine_id)?.launches === true,
          canControl: await can(row.run_id, row.machine_id),
          items,
        });
      }
      return { launches, declared, pending, failed };
    },
    reading,
  );
}

const offline = (): Refusal => new Refusal(409, "machine_offline", "the machine is not connected");

interface Asked {
  action: LaunchAction;
  machineId: string;
  launchId: string | null;
  runId: string;
  repo: string;
  name: string;
  key?: string;
  start?: string;
  stop?: string;
}

/** One waiting command a launch; written under the workspace's lock, and said to the machine after it is kept. */
async function queue(unit: Unit, sight: Sight, actor: Actor, taskId: string, wanted: Asked, links: LaunchLinks) {
  const machine = (await unit.db.query("SELECT launches, removed_at FROM machines WHERE id = $1", [wanted.machineId])).rows[0];
  if (machine === undefined || machine.removed_at !== null || !links.online(wanted.machineId)) throw offline();
  if (!machine.launches) throw new Refusal(409, "machine_outdated", "the machine's reemoat is too old for this");
  const now = unit.now();
  const waiting = await unit.db.query("SELECT * FROM launch_commands WHERE task_id = $1 AND machine_id = $2 AND repo = $3 AND name = $4 AND completed_at IS NULL", [taskId, wanted.machineId, wanted.repo, wanted.name]);
  if (waiting.rows.some((row) => statusOf(row, now) === "pending")) throw new Refusal(409, "command_pending", "a command for this is still waiting");
  const by = authorOf(actor);
  const row = (
    await unit.db.query(
      "INSERT INTO launch_commands (id, workspace_id, task_id, machine_id, action, launch_id, run_id, repo, name, actor_type, actor_id, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *",
      [newId("lc"), sight.workspaceId, taskId, wanted.machineId, wanted.action, wanted.launchId, wanted.runId, wanted.repo, wanted.name, by.type, by.id, now],
    )
  ).rows[0];
  unit.after(() =>
    links.command(wanted.machineId, { type: "launch_command", id: row.id, action: wanted.action, runId: wanted.runId, repo: wanted.repo, name: wanted.name, ...(wanted.key === undefined ? {} : { key: wanted.key }), ...(wanted.start === undefined ? {} : { start: wanted.start }), ...(wanted.stop === undefined ? {} : { stop: wanted.stop }) }),
  );
  if (wanted.action !== "logs") await announce(unit, sight.workspaceId, taskId);
  return commandOf(row, now);
}

const forbidden = (): Refusal => new Refusal(403, "forbidden", "you may not start that agent on that machine");

export async function startLaunch(feed: Feed, workspaceId: string, actor: Actor, taskId: string, wanted: { runId: string; repo: string; name: string }, links: LaunchLinks) {
  return feed.write(async (unit) => {
    await lockWorkspaces(unit.db, [workspaceId]);
    const { sight, task } = await seenTaskOf(unit.db, workspaceId, actor, taskId);
    const declared = (await unit.db.query("SELECT machine_id, items FROM launch_declared WHERE task_id = $1 AND run_id = $2", [taskId, clean(wanted.runId)])).rows[0];
    const item = (declared?.items as TeamDeclaredLaunch[] | undefined)?.find((one) => one.repo === wanted.repo && one.name === wanted.name);
    if (item === undefined) throw notFound();
    if (actor.run !== null || !(await mayControl(unit.db, sight, task.project_id, wanted.runId, declared.machine_id))) throw forbidden();
    return queue(unit, sight, actor, taskId, { action: "start", machineId: declared.machine_id, launchId: null, runId: wanted.runId, repo: item.repo, name: item.name, start: item.start, stop: item.stop ?? "" }, links);
  });
}

export async function commandLaunch(feed: Feed, workspaceId: string, actor: Actor, taskId: string, launchId: string, action: "stop" | "restart" | "logs", links: LaunchLinks) {
  return feed.write(async (unit) => {
    await lockWorkspaces(unit.db, [workspaceId]);
    const { sight, task } = await seenTaskOf(unit.db, workspaceId, actor, taskId);
    const row = (await unit.db.query("SELECT * FROM launches WHERE id = $1 AND task_id = $2", [launchId, taskId])).rows[0];
    if (row === undefined) throw notFound();
    if (action !== "logs" && (actor.run !== null || !(await mayControl(unit.db, sight, task.project_id, row.run_id, row.machine_id)))) throw forbidden();
    if (row.source !== "config") throw new Refusal(409, "not_declared", "only what the repository declares can be controlled from here");
    if (action === "stop" && row.state !== "starting" && row.state !== "running") throw new Refusal(409, "already_stopped", "it is already stopped");
    return queue(unit, sight, actor, taskId, { action, machineId: row.machine_id, launchId: row.id, runId: row.run_id, repo: row.repo, name: row.name, key: row.key }, links);
  });
}

export async function readLaunchCommand(pool: pg.Pool, workspaceId: string, actor: Actor, id: string, now: number) {
  return transaction(
    pool,
    async (db) => {
      const row = (await db.query("SELECT * FROM launch_commands WHERE id = $1 AND workspace_id = $2", [id, workspaceId])).rows[0];
      if (row === undefined) throw notFound();
      await seenTaskOf(db, workspaceId, actor, row.task_id);
      const kept = row.completed_at !== null && now - Number(row.completed_at) < LOG_KEPT_MS;
      return { ...commandOf(row, now), output: kept ? (row.output as string | null) : null };
    },
    reading,
  );
}

export async function sweepLaunches(pool: pg.Pool, now: number): Promise<void> {
  await pool.query("DELETE FROM launches WHERE ended_at < $1", [now - ENDED_KEPT_MS]);
  await pool.query("UPDATE launch_commands SET output = NULL WHERE output IS NOT NULL AND completed_at < $1", [now - LOG_KEPT_MS]);
  await pool.query("DELETE FROM launch_commands WHERE created_at < $1", [now - ENDED_KEPT_MS]);
}
