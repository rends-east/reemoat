import type pg from "pg";
import { admits } from "./access.js";
import type { Unit } from "./feed.js";
import type { Tell } from "./members.js";
import type { Mention } from "./mentions.js";
import { route, type Chosen } from "./routing.js";
import { announceRun, queueRun, runOf } from "./runs.js";
import { guest, seesProject, sightOf } from "./sight.js";
import { commentRow, systemLine } from "./thread.js";

/** Starting agents on a task: who a comment reaches, what folds into what, and the limit on chains of agents. */

export interface Outcome {
  type: "agent";
  id: string;
  status: "queued" | "coalesced" | "deferred" | "blocked";
  reason: string | null;
  runId: string | null;
}

export const blocked = (id: string, reason: string): Outcome => ({ type: "agent", id, status: "blocked", reason, runId: null });

/** A person's comment, status or agent change, or retry: chains of agents on the task start over. */
export async function personActed(db: pg.PoolClient, taskId: string): Promise<void> {
  await db.query("UPDATE tasks SET person_mark = nextval(pg_get_serial_sequence('runs', 'ord')) WHERE id = $1", [taskId]);
  await db.query("DELETE FROM wakes WHERE task_id = $1", [taskId]);
}

/** The chain of what an agent causes from inside the run. */
export async function chainAfter(db: pg.PoolClient, runId: string): Promise<number> {
  const { rows } = await db.query(
    "SELECT r.chain, r.ord < COALESCE(t.person_mark, d.person_mark) AS acted FROM runs r LEFT JOIN tasks t ON t.id = r.task_id LEFT JOIN docs d ON d.id = r.doc_id " +
      "WHERE r.id = $1 AND (t.id IS NOT NULL OR d.id IS NOT NULL OR r.fire_id IS NOT NULL)",
    [runId],
  );
  const row = rows[0];
  return row === undefined || row.acted ? 1 : row.chain + 1;
}

export async function overChain(db: pg.PoolClient, workspaceId: string, chain: number): Promise<boolean> {
  return chain > (await db.query("SELECT chain_limit FROM workspaces WHERE id = $1", [workspaceId])).rows[0].chain_limit;
}

export const chainLine = (unit: Unit, workspaceId: string, taskId: string, parent: pg.QueryResultRow | null): Promise<unknown> =>
  systemLine(unit, workspaceId, taskId, parent, "Agents have called each other too many times in a row. A person has to carry this on.", { code: "chain_limit" });

export type Placed = { id: string; machineId: string };

/** The agent, if `initiator` may start it on a task of `projectId`; else why not. With `access` false no project is asked about. */
export async function mayStart(
  db: pg.PoolClient,
  workspaceId: string,
  agentId: string,
  initiator: string,
  projectId: string | null,
  access = true,
): Promise<{ agent: Placed } | { reason: string }> {
  if (!/^g_[0-9a-f]+$/.test(agentId)) return { reason: "target_unavailable" };
  const row = (
    await db.query("SELECT a.machine_id, a.archived, a.access_mode, a.access_targets, h.owner_id, h.removed_at FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1 AND a.workspace_id = $2", [agentId, workspaceId])
  ).rows[0];
  if (row === undefined) return { reason: "invocation_not_allowed" };
  if (row.archived) return { reason: "target_unavailable" };
  if (row.removed_at !== null) return { reason: "agent_runtime_required" };
  const listed = admits({ ownerId: row.owner_id, mode: row.access_mode, targets: row.access_targets }, initiator);
  const project = projectId === null ? null : (await db.query("SELECT id, access FROM projects WHERE id = $1", [projectId])).rows[0];
  for (const person of [initiator, row.owner_id as string]) {
    const sight = await sightOf(db, workspaceId, person);
    if (sight === null || (person === initiator && (guest(sight) || !listed))) return { reason: "invocation_not_allowed" };
    if (access && !(project === null ? !guest(sight) : seesProject(sight, { id: project.id, access: project.access }))) return { reason: "project_access_blocked" };
  }
  return { agent: { id: agentId, machineId: row.machine_id } };
}

interface Wanted {
  agent: Placed;
  /** The comment that asks. */
  comment: pg.QueryResultRow;
  initiator: string;
  chain: number;
  byRun: string | null;
  wake?: boolean;
  dry?: boolean;
}

/** Folds the comment into what the slot (agent, task, thread) holds, or queues a run for it. */
export async function startOn(unit: Unit, workspaceId: string, wanted: Wanted, tell: Tell): Promise<Outcome> {
  const { agent, comment } = wanted;
  const said = (status: Outcome["status"], reason: string | null, runId: string | null): Outcome => ({ type: "agent", id: agent.id, status, reason, runId });
  const slot = "SELECT * FROM runs WHERE task_id = $1 AND agent_id = $2 AND thread = $3";
  const at = [comment.task_id, agent.id, comment.top_id];
  const queued = (await unit.db.query(`${slot} AND status = 'queued' ORDER BY ord DESC LIMIT 1`, at)).rows[0];
  if (queued !== undefined) {
    if (wanted.dry) return said("coalesced", null, queued.id);
    const plan = [...(queued.plan as string[]).filter((id) => id !== comment.id), comment.id];
    const people = await unit.db.query("SELECT 1 FROM comments WHERE id = ANY($1) AND author_type = 'person' LIMIT 1", [plan]);
    const chain = people.rowCount === 0 ? Math.max(queued.chain, wanted.chain) : 1;
    const { rows } = await unit.db.query("UPDATE runs SET plan = $2, trigger_id = $3, started_by = $4, chain = $5 WHERE id = $1 RETURNING *", [queued.id, plan, comment.id, wanted.initiator, chain]);
    await announceRun(unit, workspaceId, runOf(rows[0]));
    return said("coalesced", null, queued.id);
  }
  const claimed = (await unit.db.query(`${slot} AND status = 'claimed' AND NOT cancelling ORDER BY ord DESC LIMIT 1`, at)).rows[0];
  if (claimed !== undefined) {
    if (!wanted.dry) {
      await unit.db.query("INSERT INTO held (workspace_id, run_id, agent_id, comment_id) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", [workspaceId, claimed.id, agent.id, comment.id]);
    }
    return said("deferred", "already_active", claimed.id);
  }
  if (wanted.dry) return said("queued", null, null);
  const run = await queueRun(unit, workspaceId, comment.task_id, agent, wanted.initiator, tell.notify, {
    trigger: comment.id,
    plan: [comment.id],
    thread: comment.top_id,
    chain: wanted.chain,
    byRun: wanted.byRun,
    wake: wanted.wake ?? false,
    cause: "comment",
  });
  await announceRun(unit, workspaceId, run);
  return said("queued", null, run.id);
}

export interface Routing {
  /** Agents to leave out, on any line. */
  suppress?: string[];
  /** Nobody but these: a comment handed on again. */
  only?: string[];
  /** Says what would happen and writes nothing. */
  dry?: boolean;
}

/** Who a comment reaches, before anything is asked about them. */
export async function chosenFor(db: pg.PoolClient, comment: pg.QueryResultRow): Promise<Chosen[]> {
  const task = (await db.query("SELECT agent_id FROM tasks WHERE id = $1", [comment.task_id])).rows[0];
  const parent = comment.parent_id === null ? undefined : await commentRow(db, comment.parent_id);
  const top = parent === undefined ? undefined : await commentRow(db, comment.top_id);
  const ran = top === undefined ? [] : (await db.query("SELECT agent_id FROM runs WHERE task_id = $1 AND $2 = ANY(plan) ORDER BY ord", [comment.task_id, top.id])).rows;
  return route({
    text: comment.text,
    mentions: comment.mentions as Mention[],
    byAgent: comment.author_type === "agent",
    assignee: task.agent_id,
    parent: parent === undefined ? null : { author: parent.author_type, authorId: parent.author_id, deleted: parent.deleted },
    top: top === undefined ? null : { author: top.author_type, mentions: top.mentions as Mention[], ran: [...new Set(ran.map((row) => row.agent_id as string))] },
  });
}

/** Starts whoever a comment reaches; answers an outcome for each agent it mentions. */
export async function dispatch(unit: Unit, workspaceId: string, comment: pg.QueryResultRow, tell: Tell, routing: Routing = {}): Promise<Outcome[]> {
  if (comment.deleted || comment.author_type === "system") return [];
  let initiator = comment.author_id as string;
  let chain = 1;
  let byRun: string | null = null;
  if (comment.author_type === "agent") {
    const run = (await unit.db.query("SELECT id, started_by FROM runs WHERE id = $1", [comment.run_id])).rows[0];
    if (run === undefined) return [];
    initiator = run.started_by;
    byRun = run.id;
    chain = await chainAfter(unit.db, run.id);
  } else {
    const sight = await sightOf(unit.db, workspaceId, initiator);
    if (sight === null || guest(sight)) return [];
  }
  const task = (await unit.db.query("SELECT project_id FROM tasks WHERE id = $1", [comment.task_id])).rows[0];
  const mentions = comment.mentions as Mention[];
  const outcomes: Outcome[] = [];
  const refused: string[] = [];
  let limited = false;
  for (const { agentId, reason } of await chosenFor(unit.db, comment)) {
    if (routing.suppress?.includes(agentId) || (routing.only !== undefined && !routing.only.includes(agentId))) continue;
    const named = reason === "mention_agent";
    const report = (outcome: Outcome): void => void (named && outcomes.push(outcome));
    if (comment.author_type === "agent" && agentId === comment.author_id) {
      const live = await unit.db.query("SELECT id FROM runs WHERE task_id = $1 AND agent_id = $2 AND status IN ('queued', 'claimed', 'waiting_folder', 'running') LIMIT 1", [comment.task_id, agentId]);
      report(live.rows[0] === undefined ? blocked(agentId, "self_trigger_suppressed") : { type: "agent", id: agentId, status: "deferred", reason: "already_active", runId: live.rows[0].id });
      continue;
    }
    // A preview says nothing of who may see the project.
    const may = await mayStart(unit.db, workspaceId, agentId, initiator, task.project_id, !routing.dry);
    if ("reason" in may) {
      report(blocked(agentId, may.reason));
      if (named && may.reason !== "project_access_blocked") refused.push(mentions.find((one) => one.type === "agent" && one.id === agentId)?.name ?? agentId);
      continue;
    }
    if (await overChain(unit.db, workspaceId, chain)) {
      limited = true;
      report(blocked(agentId, "chain_limit"));
      continue;
    }
    report(await startOn(unit, workspaceId, { agent: may.agent, comment, initiator, chain, byRun, dry: routing.dry ?? false }, tell));
  }
  if (routing.dry) return outcomes;
  if (refused.length > 0) {
    const text = `Could not call: ${refused.join(", ")}.`;
    await systemLine(unit, workspaceId, comment.task_id, comment, text, { code: "mention_refused", targets: refused });
  }
  if (limited) await chainLine(unit, workspaceId, comment.task_id, comment);
  return outcomes;
}

/** What was held behind a claimed run goes through the table again, oldest first. */
export async function release(unit: Unit, workspaceId: string, runId: string, tell: Tell): Promise<void> {
  const { rows } = await unit.db.query("DELETE FROM held WHERE run_id = $1 RETURNING *", [runId]);
  rows.sort((a, b) => Number(a.ord) - Number(b.ord));
  for (const row of rows) {
    const comment = await commentRow(unit.db, row.comment_id);
    if (comment !== undefined) await dispatch(unit, workspaceId, comment, tell, { only: [row.agent_id] });
  }
}

/** Takes back live runs; what else they carried is handed to the same agents again. */
export async function withdraw(unit: Unit, workspaceId: string, runs: pg.QueryResultRow[], gone: string, tell: Tell): Promise<void> {
  for (const run of runs) {
    const { rows } = await unit.db.query(
      run.status === "queued" ? "UPDATE runs SET status = 'cancelled', finished_at = $2 WHERE id = $1 RETURNING *" : "UPDATE runs SET cancelling = true WHERE id = $1 AND $2::bigint > 0 RETURNING *",
      [run.id, Date.now()],
    );
    await announceRun(unit, workspaceId, runOf(rows[0]));
    if (run.status !== "queued") unit.after(() => tell.cancel(run.machine_id, run.id));
  }
  for (const run of runs) {
    for (const id of run.plan as string[]) {
      const comment = id === gone ? undefined : await commentRow(unit.db, id);
      if (comment !== undefined) await dispatch(unit, workspaceId, comment, tell, { only: [run.agent_id] });
    }
    await release(unit, workspaceId, run.id, tell);
  }
}
