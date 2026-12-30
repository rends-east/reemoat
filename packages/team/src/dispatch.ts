import type pg from "pg";
import { admits } from "./access.js";
import type { Unit } from "./feed.js";
import type { Tell } from "./members.js";
import { isNote, type Mention } from "./mentions.js";
import { expanded, handedOff, handoffLimit, isMember, leaderStepped, roleIn, taskSquad, type Over } from "./squads.js";
import { route, type Chosen } from "./routing.js";
import { announceRun, queueRun, runOf } from "./runs.js";
import { headMoved } from "./gitpulls.js";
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
  builder = false,
): Promise<{ agent: Placed } | { reason: string }> {
  // The builder's hidden agent answers its own chat alone, so whoever does not ask for it finds nothing.
  if (!(builder ? /^gb_[0-9a-f]+$/ : /^g_[0-9a-f]+$/).test(agentId)) return { reason: "target_unavailable" };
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
  squadId?: string;
}

/** Folds the comment into what the slot (agent, task, thread) holds, or queues a run for it. */
export async function startOn(unit: Unit, workspaceId: string, wanted: Wanted, tell: Tell): Promise<Outcome> {
  const { agent, comment } = wanted;
  const said = (status: Outcome["status"], reason: string | null, runId: string | null): Outcome => ({ type: "agent", id: agent.id, status, reason, runId });
  const slot = "SELECT * FROM runs WHERE task_id = $1 AND agent_id = $2 AND thread = $3";
  const at = [comment.task_id, agent.id, comment.top_id];
  const queued = (await unit.db.query(`${slot} AND status = 'queued' ORDER BY ord DESC LIMIT 1`, at)).rows[0];
  if (queued !== undefined && (await headMoved(unit.db, queued))) {
    // The run waiting was queued for another head: this waits for it and gets its own.
    if (!wanted.dry) await unit.db.query("INSERT INTO held (workspace_id, run_id, agent_id, comment_id) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", [workspaceId, queued.id, agent.id, comment.id]);
    return said("deferred", "already_active", queued.id);
  }
  if (queued !== undefined) {
    if (wanted.dry) return said("coalesced", null, queued.id);
    const plan = [...(queued.plan as string[]).filter((id) => id !== comment.id), comment.id];
    const people = await unit.db.query("SELECT 1 FROM comments WHERE id = ANY($1) AND author_type = 'person' LIMIT 1", [plan]);
    const chain = people.rowCount === 0 ? Math.max(queued.chain, wanted.chain) : 1;
    if (wanted.squadId !== undefined && queued.squad_id === null) {
      await unit.db.query("UPDATE runs SET squad_id = $2, squad_role = $3 WHERE id = $1", [queued.id, wanted.squadId, await roleIn(unit.db, wanted.squadId, agent.id)]);
    }
    const { rows } = await unit.db.query("UPDATE runs SET plan = $2, trigger_id = $3, started_by = $4, stoppers = array_append(array_remove(stoppers, $4), $4), chain = $5 WHERE id = $1 RETURNING *", [queued.id, plan, comment.id, wanted.initiator, chain]);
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
    ...(wanted.squadId === undefined ? {} : { squadId: wanted.squadId }),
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

/** Who a comment reaches, before anything is asked about them; a squad is reached through its leader. */
export async function chosenFor(db: pg.PoolClient, comment: pg.QueryResultRow): Promise<(Chosen & { name?: string })[]> {
  const task = (await db.query("SELECT agent_id, workspace_id FROM tasks WHERE id = $1", [comment.task_id])).rows[0];
  const parent = comment.parent_id === null ? undefined : await commentRow(db, comment.parent_id);
  const top = parent === undefined ? undefined : await commentRow(db, comment.top_id);
  const ran = top === undefined ? [] : (await db.query("SELECT agent_id FROM runs WHERE task_id = $1 AND $2 = ANY(plan) ORDER BY ord", [comment.task_id, top.id])).rows;
  const own = await expanded(db, task.workspace_id, comment.mentions as Mention[]);
  const first = await expanded(db, task.workspace_id, (top?.mentions ?? []) as Mention[]);
  const chosen = route({
    text: comment.text,
    mentions: own.mentions,
    byAgent: comment.author_type === "agent",
    assignee: task.agent_id,
    parent: parent === undefined ? null : { author: parent.author_type, authorId: parent.author_id, deleted: parent.deleted },
    top: top === undefined ? null : { author: top.author_type, mentions: first.mentions, ran: [...new Set(ran.map((row) => row.agent_id as string))] },
  });
  const once = [...new Map(chosen.map((one) => [one.agentId, one])).values()];
  return Promise.all(
    once.map(async (one) => {
      let squadId = one.reason === "mention_agent" ? own.squads.get(one.agentId) : undefined;
      if (one.reason === "conversation_continuation") squadId = first.squads.get(one.agentId);
      // Going on with what it said as a leader keeps it a leader.
      const before =
        one.reason === "thread_parent"
          ? await db.query("SELECT squad_id FROM runs WHERE id = $1 AND agent_id = $2 AND squad_role = 'leader'", [parent?.run_id, one.agentId])
          : one.reason === "conversation_continuation" && squadId === undefined
            ? await db.query("SELECT squad_id FROM runs WHERE task_id = $1 AND $2 = ANY(plan) AND agent_id = $3 AND squad_role = 'leader' ORDER BY ord DESC LIMIT 1", [comment.task_id, top?.id, one.agentId])
            : null;
      squadId ??= before?.rows[0]?.squad_id;
      const name = own.mentions.find((said) => said.type === "agent" && said.id === one.agentId)?.name;
      return { ...one, ...(squadId === undefined ? {} : { squadId }), ...(name === undefined ? {} : { name }) };
    }),
  );
}

/** Starts whoever a comment reaches; answers for each agent it mentions, and for each other one it could not start. */
export async function dispatch(unit: Unit, workspaceId: string, comment: pg.QueryResultRow, tell: Tell, routing: Routing = {}): Promise<Outcome[]> {
  if (comment.deleted || comment.author_type === "system") return [];
  let initiator = comment.author_id as string;
  let chain = 1;
  let run: pg.QueryResultRow | undefined;
  if (comment.author_type === "agent") {
    run = (await unit.db.query("SELECT id, task_id, started_by, by_run, squad_id, squad_role FROM runs WHERE id = $1", [comment.run_id])).rows[0];
    if (run === undefined) return [];
    initiator = run.started_by;
    chain = await chainAfter(unit.db, run.id);
  } else {
    const sight = await sightOf(unit.db, workspaceId, initiator);
    if (sight === null || guest(sight)) return [];
  }
  const byRun: string | null = run?.id ?? null;
  const author = comment.author_type === "agent" ? (comment.author_id as string) : null;
  const task = (await unit.db.query("SELECT project_id FROM tasks WHERE id = $1", [comment.task_id])).rows[0];
  const squad = await taskSquad(unit.db, comment.task_id);
  // The squad whose leader the author is speaking as.
  const leads = run?.squad_role === "leader" && author !== null && (await roleIn(unit.db, run.squad_id, author)) === "leader" ? (run.squad_id as string) : null;
  if (!routing.dry && squad !== undefined && author === squad.leader_id) await leaderStepped(unit.db, comment.task_id);
  const direct = squad !== undefined && squad.routing === "direct" && author !== null && author !== squad.leader_id && (await isMember(unit.db, squad.id, author)) ? squad : undefined;
  const outcomes: Outcome[] = [];
  const refused: { id: string; name: string }[] = [];
  const wanted = await chosenFor(unit.db, comment);
  const taken = new Set<string>();
  let failed = 0;
  let limited = false;
  let over: Over | null = null;
  const left = (agentId: string): boolean => (routing.suppress?.includes(agentId) ?? false) || (routing.only !== undefined && !routing.only.includes(agentId));
  for (const one of wanted) {
    const { agentId, reason } = one;
    if (left(agentId)) continue;
    const named = reason === "mention_agent";
    const report = (outcome: Outcome): void => void ((named || outcome.status === "blocked") && outcomes.push(outcome));
    if (agentId === author) {
      if (!named) continue;
      const live = await unit.db.query("SELECT id FROM runs WHERE task_id = $1 AND agent_id = $2 AND status IN ('queued', 'claimed', 'waiting_folder', 'running') LIMIT 1", [comment.task_id, agentId]);
      report(live.rows[0] === undefined ? blocked(agentId, "self_trigger_suppressed") : { type: "agent", id: agentId, status: "deferred", reason: "already_active", runId: live.rows[0].id });
      continue;
    }
    const may = await mayStart(unit.db, workspaceId, agentId, initiator, task.project_id);
    if ("reason" in may) {
      report(blocked(agentId, may.reason));
      failed += 1;
      if (named) refused.push({ id: agentId, name: one.name ?? agentId });
      continue;
    }
    if (await overChain(unit.db, workspaceId, chain)) {
      limited = true;
      failed += 1;
      report(blocked(agentId, "chain_limit"));
      continue;
    }
    const passed = direct !== undefined && agentId !== direct.leader_id && (await isMember(unit.db, direct.id, agentId));
    if (passed) {
      const limit = await handoffLimit(unit.db, comment.task_id, comment.id, author as string, agentId, Date.now());
      if (limit !== null) {
        over = limit;
        report(blocked(agentId, "handed_to_leader"));
        continue;
      }
    }
    // What a leader hands out is its squad's work, unless it is the task's own squad's anyway.
    const delegated = leads !== null && leads !== squad?.id && (await isMember(unit.db, leads, agentId)) ? leads : undefined;
    const squadId = one.squadId ?? delegated;
    const outcome = await startOn(unit, workspaceId, { agent: may.agent, comment, initiator, chain, byRun, dry: routing.dry ?? false, ...(squadId === undefined ? {} : { squadId }) }, tell);
    taken.add(agentId);
    report(outcome);
    if (passed && !routing.dry) await handedOff(unit, workspaceId, comment.task_id, comment.id, author as string, agentId);
  }
  if (routing.dry) return outcomes;

  if (author !== null && run !== undefined && !isNote(comment.text)) {
    const answers = await leaderToWake(unit.db, comment, run, squad, wanted.length > 0 && failed === wanted.length, over !== null);
    if (over !== null) await systemLine(unit, workspaceId, comment.task_id, comment, "The squad's leader takes over.", { code: "squad_handoff", detail: { reason: over } });
    if (answers !== null && !left(answers.agentId) && !taken.has(answers.agentId)) {
      const may = await mayStart(unit.db, workspaceId, answers.agentId, initiator, task.project_id);
      if ("reason" in may) {
        if (!outcomes.some((one) => one.id === answers.agentId)) outcomes.push(blocked(answers.agentId, may.reason));
      } else {
        if (await overChain(unit.db, workspaceId, chain)) limited = true;
        else await startOn(unit, workspaceId, { agent: may.agent, comment, initiator, chain, byRun, squadId: answers.squadId }, tell);
      }
    }
  }
  if (refused.length > 0) {
    const text = `Could not call: ${refused.map((one) => one.name).join(", ")}.`;
    await systemLine(unit, workspaceId, comment.task_id, comment, text, { code: "mention_refused", targets: refused.map((one) => one.name) });
  }
  if (limited) await chainLine(unit, workspaceId, comment.task_id, comment);
  return outcomes;
}

/** Which leader an agent's comment calls besides whom it mentions. */
async function leaderToWake(
  db: pg.PoolClient,
  comment: pg.QueryResultRow,
  run: pg.QueryResultRow,
  squad: pg.QueryResultRow | undefined,
  allRefused: boolean,
  overLimit: boolean,
): Promise<{ agentId: string; squadId: string } | null> {
  const mentions = comment.mentions as Mention[];
  const nobody = mentions.length === 0 || allRefused;
  if (run.by_run !== null && nobody) {
    // Work another squad's leader handed out is answered to that leader.
    const from = (
      await db.query("SELECT r.agent_id, s.id FROM runs r JOIN squads s ON s.id = r.squad_id AND s.leader_id = r.agent_id AND s.archived_at IS NULL WHERE r.id = $1 AND r.task_id = $2 AND r.squad_role = 'leader'", [
        run.by_run,
        comment.task_id,
      ])
    ).rows[0];
    if (from !== undefined && from.id !== squad?.id && from.agent_id !== comment.author_id) return { agentId: from.agent_id, squadId: from.id };
  }
  if (squad === undefined || comment.author_id === squad.leader_id) return null;
  const onlyPeople = mentions.length > 0 && mentions.every((one) => one.type === "member" || one.type === "all");
  if (!overLimit && !nobody && !(onlyPeople && squad.routing === "leader")) return null;
  return { agentId: squad.leader_id, squadId: squad.id };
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
