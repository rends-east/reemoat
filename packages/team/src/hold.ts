import type pg from "pg";
import type { Feed, Unit } from "./feed.js";
import type { Tell } from "./members.js";
import { limitResets } from "./plans.js";

/** An agent its provider holds back: nothing of its queue is handed out until the hold ends, then one run at a time. */

const AUTH_MS = 15 * 60_000;
const UNKNOWN_MS = 60 * 60_000;
const SLACK_MS = 60_000;
const FAR_MS = 8 * 24 * 60 * 60_000;
const WAITS = 24;

export type Held = { code: "provider_quota" | "provider_auth"; until: number };

/** By feed, so that two servers in one process keep their own. */
const servers = new WeakMap<Feed, { lostAfterMs: number; startedAt: number }>();

export function serving(feed: Feed, lostAfterMs: number): void {
  servers.set(feed, { lostAfterMs, startedAt: Date.now() });
}

export interface Presence {
  offlineSince: number | null;
  /** When the runs going on there are given up; null while the machine is linked. */
  givesUpAt: number | null;
  held: Held | null;
  waitLimit: boolean;
}

/** `row` is an agent's with its machine's `lost_at` and `seen_at`. */
export function agentPresence(feed: Feed, row: pg.QueryResultRow, online: boolean): Presence {
  const offlineSince = online ? null : Number(row.lost_at ?? row.seen_at);
  const server = servers.get(feed);
  // After a restart the machine's time starts with the server, as the sweep counts it.
  const givesUpAt = offlineSince === null || server === undefined ? null : Math.max(offlineSince, server.startedAt) + server.lostAfterMs;
  const held = row.held_code !== null && Number(row.held_until) > feed.now() ? { code: row.held_code as Held["code"], until: Number(row.held_until) } : null;
  return { offlineSince, givesUpAt, held, waitLimit: row.wait_limit === true };
}

const changed = (unit: Unit, agentId: string, machineId: string, tell: Tell): void =>
  unit.after(() => {
    tell.notify(machineId);
    tell.agentChanged?.(agentId);
  });

/** Takes the hold off, inside a write that holds the workspace's lock. The caller says the agent again where `tell` cannot. */
export async function unhold(unit: Unit, agentId: string, tell: Tell): Promise<boolean> {
  const { rows } = await unit.db.query("UPDATE agents SET held_code = NULL, held_until = NULL, held_run = NULL WHERE id = $1 AND held_code IS NOT NULL RETURNING machine_id", [agentId]);
  if (rows[0] === undefined) return false;
  changed(unit, agentId, rows[0].machine_id, tell);
  return true;
}

async function hold(unit: Unit, run: pg.QueryResultRow, code: Held["code"], until: number, tell: Tell): Promise<void> {
  const { rows } = await unit.db.query("UPDATE agents SET held_code = $2, held_until = $3, held_run = $4 WHERE id = $1 RETURNING machine_id", [run.agent_id, code, until, run.id]);
  if (rows[0] !== undefined) changed(unit, run.agent_id, rows[0].machine_id, tell);
}

/** Whether the run was handed out since the hold: one already going then says nothing of the limit or the sign-in. */
async function tried(unit: Unit, run: pg.QueryResultRow): Promise<boolean> {
  const since = await unit.db.query("SELECT 1 FROM agents a JOIN runs h ON h.id = a.held_run WHERE a.id = $1 AND h.finished_at > $2", [run.agent_id, run.claimed_at]);
  return since.rowCount === 0;
}

/** A run has ended on its machine: holds its agent or lets it go. True where a plan's limit is to be waited out. */
export async function heldAfter(unit: Unit, run: pg.QueryResultRow, tell: Tell, retryAt?: number): Promise<boolean> {
  const code = run.error_code as string | null;
  if (run.status === "succeeded") {
    if (await tried(unit, run)) await unhold(unit, run.agent_id, tell);
    return false;
  }
  if (run.status !== "failed" || code === null) return false;
  if (code === "provider_auth") {
    await hold(unit, run, code, unit.now() + AUTH_MS, tell);
    return false;
  }
  if (code !== "provider_quota") {
    if ((code.startsWith("provider_") || code === "agent_error") && (await tried(unit, run))) await unhold(unit, run.agent_id, tell);
    return false;
  }
  const agent = (await unit.db.query("SELECT wait_limit, harness FROM agents WHERE id = $1", [run.agent_id])).rows[0];
  if (agent?.wait_limit !== true) {
    await unhold(unit, run.agent_id, tell);
    return false;
  }
  const now = unit.now();
  const resets = retryAt ?? (await limitResets(unit.db, run.machine_id, agent.harness, now)) ?? now + UNKNOWN_MS;
  const until = Math.max(resets, now) + SLACK_MS;
  if (until - now > FAR_MS || run.limit_waits >= WAITS) return false;
  await hold(unit, run, code, until, tell);
  return true;
}
