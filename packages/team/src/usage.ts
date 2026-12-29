import type pg from "pg";
import type { TeamModelUse, TeamRunUsage } from "@reemoat/protocol";
import { admits } from "./access.js";
import { BUILDER_NAME } from "./builder.js";
import { transaction } from "./db.js";
import { Refusal, clean } from "./refusal.js";
import { guest, requireSight, visibleProjects, type Sight } from "./sight.js";
import { heldTask } from "./tasks.js";

/** What runs used, of one task and of the workspace over days. Unknown is null, never zero. */

interface Tokens {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

const FIELDS = ["input", "output", "cacheRead", "cacheWrite"] as const;
const DAYS = [1, 7, 30, 90, 180, 365];
const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";

const zero = (): Tokens => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
const add = (to: Tokens, more: Tokens): void => FIELDS.forEach((field) => (to[field] += more[field]));

/** A finish's usage as it is kept: rows with no tokens and a cost of nothing are not numbers. */
export function storedUsage(usage: TeamRunUsage | undefined): string | null {
  if (usage === undefined) return null;
  const models: TeamModelUse[] = usage.models.filter((one) => FIELDS.some((field) => one[field] > 0)).map((one) => ({ ...one, model: clean(one.model) }));
  const costUsd = usage.costUsd !== null && usage.costUsd > 0 ? usage.costUsd : null;
  return models.length === 0 && costUsd === null ? null : JSON.stringify({ models, costUsd });
}

/** jsonb keeps its keys in an order of its own. */
export function usageRead(held: TeamRunUsage | null): TeamRunUsage | null {
  if (held === null) return null;
  return { models: held.models.map(({ model, input, output, cacheRead, cacheWrite }) => ({ model, input, output, cacheRead, cacheWrite })), costUsd: held.costUsd };
}

const forbidden = (): Refusal => new Refusal(403, "forbidden", "your role does not allow this");

async function member(db: pg.PoolClient, workspaceId: string, userId: string): Promise<Sight> {
  const sight = await requireSight(db, workspaceId, userId);
  if (guest(sight)) throw forbidden();
  return sight;
}

export async function taskUsage(pool: pg.Pool, workspaceId: string, userId: string, taskId: string): Promise<object> {
  return transaction(
    pool,
    async (db) => {
      await heldTask(db, await member(db, workspaceId, userId), taskId);
      const { rows } = await db.query("SELECT status, started_at, finished_at, usage FROM runs WHERE task_id = $1", [taskId]);
      let finished = 0;
      let reported = 0;
      let priced = 0;
      let ms = 0;
      let micro = 0;
      const tokens = zero();
      const models = new Map<string, Tokens>();
      for (const row of rows) {
        // One taken back before it began had nothing to use.
        if (row.started_at === null || !["succeeded", "failed", "cancelled"].includes(row.status)) continue;
        finished += 1;
        ms += Math.max(Number(row.finished_at) - Number(row.started_at), 0);
        const usage = row.usage as TeamRunUsage | null;
        if (usage === null) continue;
        if (usage.costUsd !== null) {
          priced += 1;
          micro += Math.round(usage.costUsd * 1e6);
        }
        if (usage.models.length === 0) continue;
        reported += 1;
        for (const one of usage.models) {
          let held = models.get(one.model);
          if (held === undefined) models.set(one.model, (held = zero()));
          add(held, one);
          add(tokens, one);
        }
      }
      return {
        runs: rows.length,
        finished,
        reported,
        priced,
        seconds: Math.round(ms / 1_000),
        tokens: reported === 0 ? null : tokens,
        costUsd: priced === 0 ? null : micro / 1e6,
        models: [...models].map(([model, held]) => ({ model, tokens: held })),
      };
    },
    reading,
  );
}

interface Sum extends Tokens {
  succeeded: number;
  failed: number;
  cancelled: number;
  runs: number;
  ms: number;
  reported: number;
  priced: number;
  micro: number;
}

const COUNTS = ["runs", "succeeded", "failed", "cancelled", "ms", "reported", "priced", "micro", ...FIELDS] as const;
const sumOf = (row: pg.QueryResultRow | undefined): Sum => Object.fromEntries(COUNTS.map((field) => [field, Number(row?.[field] ?? 0)])) as unknown as Sum;

function numbers(sum: Sum): object {
  const { runs, succeeded, failed, cancelled, reported, priced, input, output, cacheRead, cacheWrite } = sum;
  return {
    runs,
    succeeded,
    failed,
    cancelled,
    seconds: Math.round(sum.ms / 1_000),
    reported,
    priced,
    tokens: reported === 0 ? null : { input, output, cacheRead, cacheWrite },
    costUsd: priced === 0 ? null : sum.micro / 1e6,
  };
}

/** Read once: the database builds the list anew at every ask, which is slow. */
let zones: Promise<Set<string>> | null = null;

async function zoneOf(db: pg.PoolClient, sent: string | undefined): Promise<string> {
  zones ??= db.query("SELECT name FROM pg_timezone_names").then((found) => new Set(found.rows.map((row) => row.name as string)));
  const known = await zones.catch((error: unknown) => {
    zones = null;
    throw error;
  });
  return sent !== undefined && known.has(sent) ? sent : "UTC";
}

export interface Asked {
  days: string | undefined;
  tz: string | undefined;
  projectId: string | undefined;
  machineId: string | undefined;
}

// Which columns a row of the grouping sets is grouped by: a bit is set for each it is not.
const ALL = 31;
const BY = { day: 15, agent: 23, model: 27, failure: 29, hour: 30 };

export async function analytics(pool: pg.Pool, workspaceId: string, userId: string, asked: Asked, now: number): Promise<object> {
  return transaction(
    pool,
    async (db) => {
      const sight = await member(db, workspaceId, userId);
      const administers = sight.role === "owner" || sight.role === "admin";
      if (asked.machineId !== undefined && !administers) {
        const owned = await db.query("SELECT 1 FROM machines WHERE id = $1 AND owner_id = $2", [asked.machineId, userId]);
        if (owned.rowCount === 0) throw forbidden();
      }
      const days = DAYS.includes(Number(asked.days)) ? Number(asked.days) : 30;
      const tz = await zoneOf(db, asked.tz);
      const from = (
        await db.query("SELECT (extract(epoch FROM (((to_timestamp($1::bigint / 1000) AT TIME ZONE $2)::date - $3::int)::timestamp AT TIME ZONE $2)) * 1000)::bigint AS at", [now, tz, days - 1])
      ).rows[0].at;
      const params: unknown[] = [workspaceId, tz, from];
      let where = "workspace_id = $1 AND bin >= $3";
      if (asked.projectId !== undefined) {
        // One the reader does not see has nothing in it for them.
        if (!(await visibleProjects(db, sight)).has(asked.projectId)) where += " AND false";
        else where += ` AND project_id = $${params.push(asked.projectId)}`;
      }
      if (asked.machineId !== undefined) where += ` AND machine_id = $${params.push(asked.machineId)}`;
      const { rows } = await db.query(
        `SELECT GROUPING(day, agent_id, used, failure, hour) AS by, day, agent_id, used_by, used, failure, hour,
           sum(started) AS runs, sum(runs) FILTER (WHERE outcome = 'succeeded') AS succeeded, sum(runs) FILTER (WHERE outcome = 'failed') AS failed,
           sum(runs) FILTER (WHERE outcome = 'cancelled') AS cancelled, sum(runs) AS ended, sum(ms) AS ms, sum(reported) AS reported, sum(priced) AS priced, sum(cost_micro) AS micro,
           sum(input) AS input, sum(output) AS output, sum(cache_read) AS "cacheRead", sum(cache_write) AS "cacheWrite"
         FROM (
           SELECT *, to_char(at, 'YYYY-MM-DD') AS day, extract(hour FROM at)::int AS hour, CASE WHEN outcome = '' THEN model END AS used,
             CASE WHEN outcome = '' THEN harness END AS used_by, CASE WHEN outcome = 'failed' THEN code END AS failure
           FROM (SELECT *, to_timestamp(bin / 1000) AT TIME ZONE $2 AS at FROM usage_bins WHERE ${where}) local
         ) b
         GROUP BY GROUPING SETS ((), (day), (agent_id), (used_by, used), (failure), (hour))`,
        params,
      );
      const by = (set: number): pg.QueryResultRow[] => rows.filter((row) => Number(row.by) === set);
      const agentRows = by(BY.agent);
      const named = new Set<string>();
      if (agentRows.length > 0) {
        const found = await db.query("SELECT a.id, h.owner_id, a.access_mode, a.access_targets FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.workspace_id = $1 AND a.id = ANY($2)", [
          workspaceId,
          agentRows.map((row) => row.agent_id),
        ]);
        for (const row of found.rows) {
          if (asked.machineId !== undefined || administers || admits({ ownerId: row.owner_id, mode: row.access_mode, targets: row.access_targets }, userId)) named.add(row.id);
        }
      }
      const agents = new Map<string | null, Sum>();
      for (const row of agentRows) {
        // The helper that drafts agents is one row whoever's it was, and outlives its sessions here.
        const key = String(row.agent_id).startsWith("gb_") ? "builder" : named.has(row.agent_id) ? (row.agent_id as string) : null;
        const sum = sumOf(row);
        const held = agents.get(key);
        if (held === undefined) agents.set(key, sum);
        else COUNTS.forEach((field) => (held[field] += sum[field]));
      }
      const hours = new Array<number>(24).fill(0);
      for (const row of by(BY.hour)) hours[row.hour as number] = Number(row.ended);
      return {
        days,
        tz,
        totals: numbers(sumOf(by(ALL)[0])),
        series: by(BY.day)
          .sort((a, b) => String(a.day).localeCompare(String(b.day)))
          .map((row) => ({ date: row.day, ...numbers(sumOf(row)) })),
        agents: [...agents].sort(([, a], [, b]) => b.runs - a.runs).map(([agentId, sum]) => ({ agentId, ...(agentId === "builder" ? { name: BUILDER_NAME } : {}), ...numbers(sum) })),
        models: by(BY.model)
          .filter((row) => row.used !== null)
          .map((row) => ({ harness: row.used_by, model: row.used, input: Number(row.input), output: Number(row.output), cacheRead: Number(row.cacheRead), cacheWrite: Number(row.cacheWrite) }))
          .sort((a, b) => b.input + b.output + b.cacheRead + b.cacheWrite - (a.input + a.output + a.cacheRead + a.cacheWrite)),
        failures: by(BY.failure)
          .filter((row) => row.failure !== null)
          .map((row) => ({ code: row.failure === "" ? "unclassified" : row.failure, runs: Number(row.failed) }))
          .sort((a, b) => b.runs - a.runs),
        hours,
      };
    },
    reading,
  );
}
