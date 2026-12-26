import { chainAfter } from "./dispatch.js";
import type { Unit } from "./feed.js";
import { closeTask, lapsed } from "./wakeups.js";
import { closed } from "./ties.js";

/** What happened on a task, written for each rule that waits for it, in the transaction of the cause. */

export const EVENTS = [
  "run.queued",
  "run.claimed",
  "run.running",
  "run.waiting_folder",
  "run.succeeded",
  "run.failed",
  "run.cancelled",
  "task.changed",
  "task.status",
  "task.agent",
  "task.parent",
  "task.project",
  "task.labels",
  "comment.created",
  "comment.edited",
  "comment.deleted",
  "comment.resolved",
  "comment.unresolved",
  "file.added",
  "file.removed",
];

export interface Happened {
  workspaceId: string;
  taskId: string;
  kind: string;
  actor: { type: "person" | "agent" | "system"; id: string };
  /** The run that did it, none for a person or the server. */
  runId: string | null;
  ref: string | null;
  /** The agent this change gives the task to. */
  givenTo?: string;
  /** The status the task goes to. */
  status?: string;
}

const causes = new WeakMap<Unit, string>();
const gathered = new WeakMap<Unit, Happened[]>();
let flushes = 0;

/** The agent's run this write is made from. */
export const causedBy = (unit: Unit, runId: string): void => void causes.set(unit, runId);
export const causeOf = (unit: Unit): string | null => causes.get(unit) ?? null;

/** Kept until the write ends, so that everything one write did is known together. */
export function happened(unit: Unit, event: Happened): void {
  let held = gathered.get(unit);
  if (held === undefined || held.length === 0) {
    gathered.set(unit, (held = []));
    const batch = held;
    unit.defer(`wakeups ${++flushes}`, () => flush(unit, batch.splice(0)));
  }
  held.push(event);
}

/** A change of a task as its history names it. */
export function historyHappened(unit: Unit, workspaceId: string, taskId: string, actor: Happened["actor"], kind: string, data: Record<string, unknown>): void {
  const specific = ["status", "agent", "parent", "project", "labels"].includes(kind) ? `task.${kind}` : null;
  if (specific === null && !["title", "description", "priority", "person", "stage", "blockers", "dates", "duplicate"].includes(kind)) return;
  const base = { workspaceId, taskId, actor, runId: actor.type === "agent" ? causeOf(unit) : null, ref: null };
  const given = kind === "agent" && typeof data["to"] === "string" ? { givenTo: data["to"] } : {};
  if (specific !== null) happened(unit, { ...base, ...given, kind: specific, ...(kind === "status" ? { status: String(data["to"]) } : {}) });
  happened(unit, { ...base, ...given, kind: "task.changed" });
}

interface Waiting {
  id: string;
  agent_id: string;
  by_run: string | null;
  events: string[];
  filter: { actor?: string; runId?: string; agentId?: string } | null;
}

function wants(rule: Waiting, event: Happened): boolean {
  const filter = rule.filter ?? {};
  if (filter.runId !== undefined && !(event.kind.startsWith("run.") && event.ref === filter.runId)) return false;
  const who = filter.actor ?? filter.agentId;
  if (who !== undefined && event.actor.id !== who) return false;
  if (!event.kind.startsWith("run.") && event.actor.type === "agent" && event.actor.id === rule.agent_id && who !== rule.agent_id) return false;
  return true;
}

/** One row of a kind for a rule: the last occasion, counted. */
export async function keep(unit: Unit, wakeupId: string, event: { kind: string; actor: Happened["actor"]; ref: string | null; chain: number; rules: string[] }): Promise<void> {
  const values = [wakeupId, event.kind, unit.now(), event.actor.type, event.actor.id, event.ref, event.chain, event.rules];
  const merged = await unit.db.query(
    "UPDATE wakeup_events SET n = n + 1, at = $3, actor_type = $4, actor_id = $5, ref = $6, chain = GREATEST(chain, $7), " +
      "rules = CASE WHEN cardinality(rules) >= cardinality($8::text[]) THEN rules ELSE $8 END WHERE wakeup_id = $1 AND kind = $2 AND run_id IS NULL",
    values,
  );
  if (merged.rowCount === 0) await unit.db.query("INSERT INTO wakeup_events (wakeup_id, kind, at, actor_type, actor_id, ref, chain, rules) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)", values);
  unit.due();
}

async function flush(unit: Unit, events: Happened[]): Promise<void> {
  const tasks = [...new Set(events.map((one) => one.taskId))];
  await lapsed(unit, tasks);
  const held = await unit.db.query("SELECT 1 FROM wakeups WHERE task_id = ANY($1) OR condition->>'task' = ANY($1) LIMIT 1", [tasks]);
  if (held.rowCount === 0) return;
  // A change may have made a condition true.
  unit.due();
  for (const event of events) if (event.status !== undefined && closed(event.status)) await closeTask(unit, event.workspaceId, event.taskId);
  const given = new Map(events.flatMap((one) => (one.givenTo === undefined ? [] : [[one.taskId, one.givenTo] as const])));
  const seen = new Set<string>();
  for (const event of events) {
    const once = `${event.taskId} ${event.kind} ${event.ref} ${event.runId} ${event.actor.id}`;
    if (seen.has(once)) continue;
    seen.add(once);
    const { rows } = await unit.db.query("SELECT id, agent_id, by_run, events, filter FROM wakeups WHERE task_id = $1 AND enabled AND kind = 'event' AND $2 = ANY(events)", [event.taskId, event.kind]);
    if (rows.length === 0) continue;
    const cause = event.runId === null ? undefined : (await unit.db.query("SELECT rules FROM runs WHERE id = $1", [event.runId])).rows[0];
    const chain = cause === undefined ? 1 : await chainAfter(unit.db, event.runId as string);
    const rules = cause === undefined || chain === 1 ? [] : (cause.rules as string[]);
    const startedBy = new Set(
      cause === undefined
        ? []
        : (await unit.db.query("SELECT wakeup_id FROM runs WHERE id = $1 AND wakeup_id IS NOT NULL UNION SELECT wakeup_id FROM wakeup_runs WHERE run_id = $1", [event.runId])).rows.map((row) => row.wakeup_id as string),
    );
    for (const rule of rows as Waiting[]) {
      if (event.runId !== null && (rule.by_run === event.runId || startedBy.has(rule.id))) continue;
      if ((event.kind === "task.agent" || event.kind === "task.changed") && given.get(event.taskId) === rule.agent_id) continue;
      if (wants(rule, event)) await keep(unit, rule.id, { kind: event.kind, actor: event.actor, ref: event.ref, chain, rules });
    }
  }
}
