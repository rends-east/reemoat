import type pg from "pg";
import { aboutSection } from "./about.js";
import { leadPrompt } from "./checkins.js";
import { TEAM_MAX_MESSAGE_BYTES, type TeamClaimedRun, type TeamEvent, type TeamHandover, type TeamRecovered, type TeamRefusal, type TeamRunError, type TeamRunGiven, type TeamRunRepository, type TeamRunSettings, type TeamRunUsage } from "@reemoat/protocol";
import type { Git } from "./gitconnections.js";
import { runTargets } from "./gitkeys.js";
import { portless } from "./gitservers.js";
import { runPlace } from "./runplace.js";
import { admits } from "./access.js";
import { actorSight, newRunToken, type Actor } from "./actor.js";
import { claimedSkills } from "./agentskills.js";
import { builderPrompt } from "./builder.js";
import { boardHasOwn } from "./boards.js";
import { answer } from "./answer.js";
import { transaction } from "./db.js";
import { mayStart, release } from "./dispatch.js";
import { dropped, type DropReason } from "./drop.js";
import { heldAfter } from "./hold.js";
import { rehome, WRITERS } from "./rehome.js";
import { enter, lockWorkspaces, type Feed, type Unit } from "./feed.js";
import type { Identity } from "./identity.js";
import { cancelChatRun, chatClaimed, chatEnded, chatPrompt } from "./chats.js";
import { channelBarred } from "./messengers/hooks.js";
import { record } from "./history.js";
import { docAnswer, docPrompt } from "./discussions.js";
import { personSees } from "./docsight.js";
import { runEnded } from "./notify.js";
import type { Tell } from "./members.js";
import { promptFor } from "./prompt.js";
import { linkRun, stampHead } from "./gitpulls.js";
import { firePrompt, runSettled } from "./firings.js";
import { happened } from "./wakeevents.js";
import { wakeAnswer, wakeBarred, wakeEnded, wakePrompt, wakeStarted } from "./wakeups.js";
import { clean, cleanJson, newId, notFound, Refusal } from "./refusal.js";
import { failed } from "./retry.js";
import { quickEnded, quickPrompt, type Quick } from "./quick.js";
import type { Vault } from "./secrets.js";
import { NOW_MS } from "./chatqueue.js";
import { leadBarred } from "./leadchat.js";
import { DAILY_MESSAGE, dayLeft, freed } from "./limits.js";
import { systemLine, commentRow } from "./thread.js";
import { storedUsage, usageRead } from "./usage.js";
import { claimedServers } from "./servers.js";
import { connectNote } from "./connects.js";
import { importLines, importRight } from "./squadimport.js";
import { judgeRole, roleIn, taskSquad, type SquadRole } from "./squads.js";
import { guest, need, requireSight, seenRun, seesProject, sightOf, taskCondition, type Scope, type Sight } from "./sight.js";

export interface Run {
  id: string;
  /** A run is of a task, a chat or a document: one of the three ids. */
  taskId: string | null;
  chatId: string | null;
  docId: string | null;
  /** The occasion of an autopilot; a run of it with no task has no chat or document either. */
  fireId: string | null;
  wakeupId: string | null;
  squadId: string | null;
  /** What the machine says the agent was given; null until it starts. */
  given: TeamRunGiven | null;
  agentId: string;
  machineId: string;
  status: string;
  attempt: number;
  startedBy: string;
  cancelling: boolean;
  queuedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  text: string | null;
  error: TeamRunError | null;
  sessionId: string | null;
  lastEvent: number;
  /** The folder is filled in for the machine's owner alone, by `stampStop`. */
  waiting: { folder: string | null; by: string | null } | null;
  handover: TeamHandover | null;
  /** What stood in the run's folder at its end. */
  repositories: TeamRunRepository[] | null;
  triggerCommentId: string | null;
  commentIds: string[];
  try: number;
  retryOf: string | null;
  chain: number;
  cause: string;
  /** The cause of the first try, whatever tried it again. */
  firstCause: string;
  /** The status a task's run was queued for. */
  step: string | null;
  usage: TeamRunUsage | null;
  /** The run this one was handed over to. */
  movedTo: string | null;
  logCleared: { at: number; by: string } | null;
  /** Told per reader, on an answer only: never in the feed. */
  canStop?: boolean;
}

/** What the server says back to a machine about a write. */
export interface Ack {
  refused?: TeamRefusal;
  last?: number;
}

const EVENTS_PAGE = 500;
/** From the first claim: past it a run that keeps missing its machine is given up on. */
const DELIVERY_MS = 10 * 60_000;
const FINAL = new Set(["succeeded", "failed", "cancelled"]);

const time = (value: unknown): number | null => (value === null ? null : Number(value));

export function runOf(row: pg.QueryResultRow): Run {
  return {
    id: row.id,
    taskId: row.task_id,
    chatId: row.chat_id,
    docId: row.doc_id,
    fireId: row.fire_id,
    wakeupId: row.wakeup_id,
    squadId: row.squad_id,
    agentId: row.agent_id,
    machineId: row.machine_id,
    status: row.status,
    attempt: row.attempt,
    startedBy: row.started_by,
    cancelling: row.cancelling,
    queuedAt: Number(row.queued_at),
    startedAt: time(row.started_at),
    finishedAt: time(row.finished_at),
    text: row.text,
    error: row.error_code === null ? null : { code: row.error_code, message: row.error_message },
    sessionId: row.session_id,
    lastEvent: row.last_event,
    waiting: row.status === "waiting_folder" ? { folder: null, by: row.waiting_by } : null,
    handover: row.handover,
    repositories: row.repositories,
    triggerCommentId: row.trigger_id,
    commentIds: row.plan,
    try: row.try,
    retryOf: row.retry_of,
    chain: row.chain,
    cause: row.cause,
    firstCause: row.first_cause ?? row.cause,
    step: row.step,
    usage: usageRead(row.usage),
    given: row.given ?? null,
    movedTo: row.moved_to,
    logCleared: row.log_cleared_at === null ? null : { at: Number(row.log_cleared_at), by: row.log_cleared_by },
  };
}

export interface Queued {
  trigger?: string | null;
  plan?: string[];
  thread?: string | null;
  chain?: number;
  byRun?: string | null;
  wake?: boolean;
  try?: number;
  retryOf?: string | null;
  /** How many times a plan's limit has been waited out. */
  limitWaits?: number;
  resumeFrom?: string | null;
  fresh?: boolean;
  notBefore?: number | null;
  cause?: string;
  chatId?: string;
  messageId?: string;
  docId?: string;
  fireId?: string;
  wakeupId?: string;
  rules?: string[];
  /** Left out, the task's own squad when the agent is in it. */
  squadId?: string | null;
  squadRole?: SquadRole | null;
  /** Left out, the status the task is in. */
  step?: string | null;
  /** Who wrote the step that hands this on, asked again at the claim. */
  setBy?: string | null;
  /** The project whose lead this run is of its own accord: it only advises. */
  leadProject?: string | null;
  /** A request to file a task: a run of no task, chat or document. */
  quick?: Quick;
}

export async function queueRun(
  unit: Unit,
  workspaceId: string,
  taskId: string | null,
  agent: { id: string; machineId: string },
  startedBy: string,
  notify: (machineId: string) => void,
  more: Queued = {},
): Promise<Run> {
  let squadId = more.squadId ?? null;
  if (squadId === null && taskId !== null) {
    const own = await taskSquad(unit.db, taskId);
    if (own !== undefined && (await roleIn(unit.db, own.id, agent.id)) !== null) squadId = own.id;
  }
  const squadRole = squadId === null ? null : more.squadRole !== undefined ? more.squadRole : await roleIn(unit.db, squadId, agent.id);
  const { rows } = await unit.db.query(
    "INSERT INTO runs (id, workspace_id, task_id, agent_id, machine_id, status, started_by, queued_at, trigger_id, plan, thread, chain, by_run, wake, try, retry_of, resume_from, fresh, not_before, cause, chat_id, message_id, doc_id, fire_id, wakeup_id, rules, squad_id, squad_role, step, set_by, lead_project, quick, stoppers, first_cause, limit_waits) " +
      "VALUES ($1, $2, $3, $4, $5, 'queued', $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, COALESCE($28, (SELECT status FROM tasks WHERE id = $3)), $29, $30, $31, ARRAY[$6], COALESCE((SELECT COALESCE(first_cause, cause) FROM runs WHERE id = $15), $20), $32) RETURNING *",
    [
      newId("r"),
      workspaceId,
      taskId,
      agent.id,
      agent.machineId,
      startedBy,
      Date.now(),
      more.trigger ?? null,
      more.plan ?? [],
      more.thread ?? null,
      more.chain ?? 1,
      more.byRun ?? null,
      more.wake ?? false,
      more.try ?? 1,
      more.retryOf ?? null,
      more.resumeFrom ?? null,
      more.fresh ?? false,
      more.notBefore ?? null,
      more.cause ?? "assign",
      more.chatId ?? null,
      more.messageId ?? null,
      more.docId ?? null,
      more.fireId ?? null,
      more.wakeupId ?? null,
      more.rules ?? [],
      squadId,
      squadRole,
      more.step ?? null,
      more.setBy ?? null,
      more.leadProject ?? null,
      more.quick === undefined ? null : JSON.stringify(more.quick),
      more.limitWaits ?? 0,
    ],
  );
  if (taskId !== null) await stampHead(unit.db, rows[0].id, taskId);
  unit.after(() => notify(agent.machineId));
  return runOf(rows[0]);
}

/** The row alone, with nothing that follows from how the run stands. */
export async function showRun(unit: Unit, workspaceId: string, run: Run): Promise<void> {
  // Of a document the row is a hint: an old row of the feed outlives who could see the document then.
  const said = run.docId === null ? run : { ...run, text: null, sessionId: null, handover: null, repositories: null, usage: null };
  const scope = await readers(unit.db, run.taskId, run.chatId, run.docId, run.startedBy, run.fireId);
  if (run.waiting !== null) {
    const held = (await unit.db.query("SELECT r.waiting_folder, h.owner_id FROM runs r JOIN machines h ON h.id = r.machine_id WHERE r.id = $1", [run.id])).rows[0];
    if (held !== undefined) scope.folder = { to: held.owner_id, path: held.waiting_folder };
  }
  await unit.emit(workspaceId, "run.changed", said, scope);
}

/** A run's row in the feed is read by who sees what it is of. */
export async function announceRun(unit: Unit, workspaceId: string, run: Run): Promise<void> {
  await showRun(unit, workspaceId, run);
  if (run.taskId !== null) {
    const moved = await unit.db.query("UPDATE runs SET woke_status = $2 WHERE id = $1 AND woke_status IS DISTINCT FROM $2", [run.id, run.status]);
    if (moved.rowCount !== 0) {
      happened(unit, { workspaceId, taskId: run.taskId, kind: `run.${run.status}`, actor: { type: "agent", id: run.agentId }, runId: run.id, ref: run.id });
      unit.due();
    }
  }
  if (FINAL.has(run.status) || run.status === "queued") freed(unit, workspaceId);
  if (FINAL.has(run.status)) {
    if (run.fireId !== null) unit.defer(`fire ${run.id}`, () => runSettled(unit, run.id));
    if (run.taskId !== null) unit.defer(`wake ${run.id}`, () => wakeEnded(unit, run.id));
  }
  if (FINAL.has(run.status) && run.docId === null) unit.defer(`run ${run.id}`, () => (run.chatId === null ? runEnded(unit, run.id) : chatEnded(unit, run.id)));
  if (FINAL.has(run.status) && ofNothing(run.taskId, run.chatId, run.docId, run.fireId)) unit.defer(`quick ${run.id}`, async () => {
    if ((await unit.db.query("SELECT 1 FROM runs WHERE retry_of = $1", [run.id])).rowCount === 0) await quickEnded(unit, run.id);
  });
}

const ofNothing = (...about: (string | null)[]): boolean => about.every((one) => one === null);

/** Who a run's rows are for: who sees its task or its document, or the one person of its chat. */
async function readers(db: pg.PoolClient, taskId: string | null, chatId: string | null, docId: string | null, startedBy: string, fireId: string | null): Promise<Scope> {
  if (ofNothing(taskId, chatId, docId, fireId)) return { to: startedBy };
  if (taskId === null && chatId === null && docId === null) {
    const found = await db.query("SELECT a.project_id FROM firings f JOIN autopilots a ON a.id = f.autopilot_id WHERE f.id = $1", [fireId]);
    return { project: found.rows[0]?.project_id ?? null, staff: true };
  }
  if (chatId !== null) return { to: (await db.query("SELECT user_id FROM chats WHERE id = $1", [chatId])).rows[0]?.user_id ?? "" };
  if (docId !== null) {
    const doc = (await db.query("SELECT visibility, owner_id FROM docs WHERE id = $1", [docId])).rows[0];
    // Of a document that is gone, its initiator's alone.
    if (doc === undefined) return { to: startedBy };
    return doc.visibility === "workspace" ? {} : { to: doc.owner_id };
  }
  return { project: (await db.query("SELECT project_id FROM tasks WHERE id = $1", [taskId])).rows[0]?.project_id ?? null };
}

/** The run, if `sight` sees its task or document, or it is of their own chat. */
export async function heldRun(db: pg.PoolClient, sight: Sight, runId: string): Promise<pg.QueryResultRow> {
  const params: unknown[] = [runId, sight.workspaceId];
  const task = `(r.task_id IS NOT NULL AND ${taskCondition(sight, params, "t.project_id")})`;
  const person = `$${params.push(sight.userId)}`;
  const inside = `$${params.push(!guest(sight))}::boolean`;
  const fired = `(r.task_id IS NULL AND ${inside} AND EXISTS (SELECT 1 FROM firings f JOIN autopilots a ON a.id = f.autopilot_id WHERE f.id = r.fire_id AND ${taskCondition(sight, params, "a.project_id")}))`;
  const { rows } = await db.query(
    "SELECT r.*, d.visibility AS doc_visibility FROM runs r LEFT JOIN tasks t ON t.id = r.task_id LEFT JOIN chats h ON h.id = r.chat_id LEFT JOIN docs d ON d.id = r.doc_id " +
      `WHERE r.id = $1 AND r.workspace_id = $2 AND (${task} OR ${fired} OR (h.user_id = ${person} AND ${inside}) OR (r.quick IS NOT NULL AND r.started_by = ${person} AND ${inside}) OR ` +
      `(r.doc_id IS NOT NULL AND ${inside} AND CASE WHEN d.id IS NULL THEN r.started_by = ${person} ELSE d.visibility = 'workspace' OR d.owner_id = ${person} END))`,
    params,
  );
  if (rows[0] === undefined) throw notFound();
  return rows[0];
}

/** A chat's run is its reader's to stop. */
function mayStop(sight: Sight, run: Run, held: pg.QueryResultRow | undefined): boolean {
  if (run.chatId !== null) return true;
  return !guest(sight) && (sight.role === "owner" || sight.role === "admin" || held?.owner_id === sight.userId || ((held?.stoppers ?? []) as string[]).includes(sight.userId));
}

export async function stampStop<T extends Run>(db: pg.PoolClient, sight: Sight, runs: T[]): Promise<T[]> {
  const { rows } = await db.query("SELECT r.id, r.stoppers, r.waiting_folder, h.owner_id FROM runs r JOIN agents a ON a.id = r.agent_id JOIN machines h ON h.id = a.machine_id WHERE r.id = ANY($1)", [runs.map((run) => run.id)]);
  const held = new Map(rows.map((row) => [row.id as string, row]));
  const folder = (run: Run): Run["waiting"] => (run.waiting !== null && held.get(run.id)?.owner_id === sight.userId ? { ...run.waiting, folder: held.get(run.id)?.waiting_folder ?? null } : run.waiting);
  return runs.map((run) => ({ ...run, waiting: folder(run), canStop: !FINAL.has(run.status) && mayStop(sight, run, held.get(run.id)) }));
}

const stampOne = async (db: pg.PoolClient, sight: Sight, run: Run): Promise<Run> => (await stampStop(db, sight, [run]))[0]!;

/** Throws unless every one of the rows is this person's to stop. */
export async function needStop(db: pg.PoolClient, sight: Sight, rows: pg.QueryResultRow[]): Promise<void> {
  const runs = await stampStop(db, sight, rows.map(runOf));
  if (runs.some((run) => run.canStop === false && !FINAL.has(run.status))) throw new Refusal(403, "run_stop_forbidden", "you may not stop this run");
}

const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";

export async function readRun(pool: pg.Pool, workspaceId: string, actor: Actor, runId: string): Promise<Run> {
  return transaction(
    pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      const row = await heldRun(db, sight, runId);
      if (row.chat_id !== null && actor.run !== null && actor.run.chatId !== row.chat_id) throw notFound();
      // A private document's run is closed to an agent whose person's private documents are.
      if (row.doc_id !== null && row.doc_visibility !== "workspace" && actor.run !== null && actor.run.ownerId !== actor.userId) throw notFound();
      return stampOne(db, sight, seenRun(sight, runOf(row)));
    },
    reading,
  );
}

/** Whoever reads the tools' details of a run, and staff, may also clear its log. */
const seesAll = (sight: Sight, agent: pg.QueryResultRow | undefined): boolean =>
  agent?.tool_details === "everyone" || agent?.owner_id === sight.userId || sight.role === "owner" || sight.role === "admin";

const agentOfRun = async (db: pg.PoolClient, agentId: string): Promise<pg.QueryResultRow | undefined> =>
  (await db.query("SELECT a.tool_details, h.owner_id FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1", [agentId])).rows[0];

export async function clearEvents(feed: Feed, workspaceId: string, userId: string, runId: string): Promise<Run> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    need(sight, "owner", "admin", "member");
    const row = await heldRun(unit.db, sight, runId);
    if (!seesAll(sight, await agentOfRun(unit.db, row.agent_id))) throw new Refusal(403, "forbidden", "only staff, or who reads all of this run, clears its log");
    if (!FINAL.has(row.status)) throw new Refusal(409, "run_not_finished", "this run has not finished");
    await unit.db.query("DELETE FROM run_events WHERE run_id = $1", [runId]);
    const { rows } = await unit.db.query("UPDATE runs SET log_cleared_at = $2, log_cleared_by = $3 WHERE id = $1 RETURNING *", [runId, Date.now(), userId]);
    const run = runOf(rows[0]);
    await announceRun(unit, workspaceId, run);
    return run;
  });
}

/** A tool event with its input and output blanked: its name and that it happened stay. */
function withheld(kind: string, data: any): unknown {
  if (kind === "tool_call") return { ...data, rawInput: null, locations: [], title: data?.kind === "execute" ? "Run a command" : data?.title };
  if (kind === "tool_call_update") return { ...data, rawInput: null, locations: [], content: null, images: null, title: null };
  if (kind === "file_change") return { ...data, oldText: null, newText: "" };
  // Their title is the command asked about.
  if (kind === "permission_request" || kind === "permission_resolved") return { ...data, title: "" };
  return data;
}

export async function readEvents(pool: pg.Pool, workspaceId: string, userId: string, runId: string, after: number): Promise<{ events: TeamEvent[]; last: number }> {
  return transaction(
    pool,
    async (db) => {
      const sight = await requireSight(db, workspaceId, userId);
      const run = runOf(await heldRun(db, sight, runId));
      need(sight, "owner", "admin", "member");
      const { rows } = await db.query("SELECT seq, at, kind, data FROM run_events WHERE run_id = $1 AND seq > $2 ORDER BY seq LIMIT $3", [runId, after, EVENTS_PAGE]);
      const open = seesAll(sight, await agentOfRun(db, run.agentId));
      return { events: rows.map((row) => ({ seq: row.seq, at: Number(row.at), kind: row.kind, data: open ? row.data : withheld(row.kind, row.data) })), last: run.lastEvent };
    },
    reading,
  );
}

/** What the machine's owner is answered of a run they stop and may not read. */
export const unread = (run: Run): Run => ({ ...run, taskId: null, chatId: null, docId: null, fireId: null, wakeupId: null, squadId: null, given: null, text: null, sessionId: null, waiting: null, handover: null, repositories: null, triggerCommentId: null, commentIds: [] });

export async function ownsMachine(db: pg.PoolClient, agentId: string, userId: string): Promise<boolean> {
  return (await db.query("SELECT 1 FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1 AND h.owner_id = $2", [agentId, userId])).rowCount !== 0;
}

export async function cancelRun(feed: Feed, workspaceId: string, userId: string, runId: string, tell: (machineId: string, runId: string) => void): Promise<Run> {
  const stopped = await cancelChatRun(feed, workspaceId, userId, runId, tell);
  if (stopped !== null) return { ...stopped, canStop: !FINAL.has(stopped.status) };
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    // The machine's owner may stop whatever runs there, seen or not.
    const own = (await unit.db.query("SELECT * FROM runs WHERE id = $1 AND workspace_id = $2", [runId, workspaceId])).rows[0];
    const owner = own !== undefined && !guest(sight) && (await ownsMachine(unit.db, own.agent_id, userId));
    let row: pg.QueryResultRow;
    let seen = true;
    try {
      row = await heldRun(unit.db, sight, runId);
    } catch (error) {
      if (!owner) throw error;
      [row, seen] = [own as pg.QueryResultRow, false];
    }
    if (!owner) await needStop(unit.db, sight, [row]);
    if (FINAL.has(row.status)) throw new Refusal(409, "run_finished", "this run has already finished");
    const queued = row.status === "queued";
    const changed = await unit.db.query(
      queued ? "UPDATE runs SET status = 'cancelled', finished_at = $2 WHERE id = $1 RETURNING *" : "UPDATE runs SET cancelling = true WHERE id = $1 AND $2::bigint > 0 RETURNING *",
      [runId, Date.now()],
    );
    const run = runOf(changed.rows[0]);
    if (queued || row.cancelling === false) await announceRun(unit, workspaceId, run);
    if (!queued) unit.after(() => tell(run.machineId, run.id));
    if (run.taskId !== null && (queued || row.cancelling === false)) await record(unit, workspaceId, run.taskId, { type: "person", id: userId }, "run_cancelled", { runId });
    // What waits behind a run that never went out goes on.
    if (queued) await release(unit, workspaceId, runId, { cancel: tell, notify: (machineId) => unit.work(machineId) });
    const said = await stampOne(unit.db, sight, run);
    return seen ? said : { ...unread(said), canStop: !FINAL.has(said.status) };
  });
}

/** The line's word for why a claim refused. */
function reasonOf(code: string | null): DropReason {
  if (code === null) return "owner_left";
  return code === "project_access_revoked" || code === "access_revoked" ? "project_access_revoked" : "invocation_not_allowed";
}

/** Why a run may no longer be handed out: asked in the claiming transaction, under the workspace's lock. */
async function barred(unit: Unit, row: pg.QueryResultRow, live: Set<string>): Promise<{ code: string | null; message: string | null } | null> {
  if (!live.has(row.started_by)) return { code: "invocation_not_allowed", message: "whoever started this no longer has an account that is switched on" };
  if (!admits({ ownerId: row.owner_id, mode: row.access_mode, targets: row.access_targets }, row.started_by)) {
    return { code: "invocation_not_allowed", message: "whoever started this may no longer start the agent" };
  }
  if (row.set_by !== null) {
    const mover = await mayStart(unit.db, row.workspace_id, row.agent_id, row.started_by, row.project_id);
    const writer = await mayStart(unit.db, row.workspace_id, row.agent_id, row.set_by, null, false);
    if ("reason" in mover || "reason" in writer) return { code: "invocation_not_allowed", message: "whoever handed this on may no longer start the agent" };
  }
  if (row.lead_project !== null && "reason" in (await mayStart(unit.db, row.workspace_id, row.agent_id, row.started_by, row.lead_project))) {
    return { code: "invocation_not_allowed", message: "whoever this is for may no longer start the lead on this project" };
  }
  if (row.chat_id !== null) {
    const asked = await channelBarred(unit.db, row, unit.now());
    if (asked !== null) return asked;
    const lead = await leadBarred(unit.db, row);
    if (lead !== null) return lead;
  }
  if (row.doc_id !== null) {
    const doc = { visibility: row.doc_visibility, owner_id: row.doc_owner };
    for (const person of [row.started_by, row.owner_id]) {
      if (row.doc_visibility === null || !(await personSees(unit.db, row.workspace_id, person, doc))) {
        return { code: "access_revoked", message: "somebody behind this run no longer sees its document" };
      }
    }
    return null;
  }
  const sights: Sight[] = [];
  for (const person of [row.started_by, row.owner_id]) {
    const sight = await sightOf(unit.db, row.workspace_id, person);
    if (sight === null) return { code: null, message: null };
    sights.push(sight);
  }
  const sees = (sight: Sight): boolean => (row.project_id === null ? sight.role !== "guest" : seesProject(sight, { id: row.project_id, access: row.access }));
  if (row.task_id === null && row.fire_id !== null) {
    // Words that are another's since this was started, or meant for another agent, are not said.
    const moved = await unit.db.query(
      "SELECT 1 FROM firings f JOIN autopilots a ON a.id = f.autopilot_id LEFT JOIN triggers t ON t.id = f.trigger_id WHERE f.id = $1 AND ((a.squad_id IS NULL AND a.agent_id <> $2) OR (NOT f.by_person AND t.created_by <> f.initiator))",
      [row.fire_id, row.agent_id],
    );
    if (moved.rowCount !== 0) return { code: "access_revoked", message: "the autopilot has been rewritten since this was started" };
    return sights.every(sees) ? null : { code: "access_revoked", message: "somebody behind this run no longer sees the autopilot's project" };
  }
  if (!sights.every(sees)) return { code: "project_access_revoked", message: "somebody behind this run no longer sees its project" };
  return row.task_id === null ? null : wakeBarred(unit, row);
}

/** The newest session of this agent on the task and machine that can still be gone on from; a retry asks for its source's first. */
async function session(db: pg.PoolClient, run: pg.QueryResultRow): Promise<string | null> {
  if (run.fresh) return null;
  const { rows } = await db.query(
    "SELECT session_id FROM (SELECT DISTINCT ON (session_id) session_id, id, ord, status, error_code FROM runs " +
      "WHERE COALESCE(task_id, chat_id, doc_id, fire_id) = $1 AND agent_id = $2 AND machine_id = $3 AND session_id IS NOT NULL AND status IN ('succeeded', 'failed', 'cancelled') ORDER BY session_id, ord DESC) s " +
      "WHERE NOT (status = 'failed' AND COALESCE(error_code, '') IN ('context_overflow', 'iteration_limit', 'api_invalid_request')) " +
      // After `/clear` a chat's earlier sessions are not gone on in.
      "AND NOT EXISTS (SELECT 1 FROM runs k JOIN messages km ON km.id = k.message_id WHERE k.id = s.id AND km.kind = 'project_checkin') " +
      "AND NOT EXISTS (SELECT 1 FROM chats c JOIN messages mine ON mine.chat_id = c.id AND mine.id = $5 AND mine.ord > c.context_from JOIN runs was ON was.id = s.id JOIN messages old ON old.id = was.message_id WHERE old.ord <= c.context_from) " +
      "AND NOT EXISTS (SELECT 1 FROM chats c JOIN runs was ON was.id = s.id JOIN messages old ON old.id = was.message_id WHERE c.id = $1 AND old.ord <= c.session_from) " +
      // A session that read a personal account is gone on in for its initiator alone.
      "AND NOT EXISTS (SELECT 1 FROM runs p WHERE p.session_id = s.session_id AND p.personal AND p.started_by <> $6) " +
      "ORDER BY (id = $4) DESC NULLS LAST, ord DESC LIMIT 1",
    [run.task_id ?? run.chat_id ?? run.doc_id ?? run.fire_id, run.agent_id, run.machine_id, run.resume_from, run.message_id, run.started_by],
  );
  return rows[0]?.session_id ?? null;
}

/** What the claim carries of the agent's own settings, or why the run cannot be given out. */
function settingsFor(row: pg.QueryResultRow, vault: Vault): { settings: TeamRunSettings | null } | { code: string; message: string } {
  const args = vault.args(row.workspace_id, row.agent_id, row.args);
  const env = vault.env(row.workspace_id, row.agent_id, row.env);
  if (args === null || env === null) return { code: "secret_unreadable", message: "the server cannot open this agent's stored environment or arguments" };
  if (row.model === null && row.effort === null && args.length === 0 && Object.keys(env).length === 0) return { settings: null };
  if (!row.takes_settings) return { code: "machine_outdated", message: "that machine has to be updated before it can run an agent with settings of its own" };
  return { settings: { model: row.model, effort: row.effort, args, env } };
}

/** What the workspace's owner or admins wrote for every agent in it. */
const contextSection = (context: string): string => (context.trim() === "" ? "" : `About this workspace, for every agent in it:\n${context.trim()}`);

async function promptOf(db: pg.PoolClient, row: pg.QueryResultRow, resume: string | null): Promise<string> {
  if (row.chat_builder === true) return builderPrompt(db, row, resume);
  if (row.chat_id !== null) return chatPrompt(db, row, resume);
  if (row.doc_id !== null) return docPrompt(db, row);
  if (row.quick !== null) return quickPrompt(db, row);
  if (row.task_id === null) return firePrompt(db, row);
  return [await promptFor(db, row), await wakePrompt(db, row.id), await connectNote(db, row.id)].filter((part) => part !== "").join("\n\n");
}

/**
 * Only runs of agents placed on this machine, at most one of an agent on a task at a time,
 * and no more of one agent's at once than it may.
 */
export async function claimRuns(feed: Feed, machineId: string, max: number, tell: Tell, vault: Vault, accounts: Pick<Identity, "live">, git: Git | null = null): Promise<TeamClaimedRun[]> {
  // Asked before the transaction, so no lock is held over the network; a run of somebody not asked about waits for the next claim.
  const starters = await feed.write(async ({ db }) => {
    const found = await db.query(`SELECT started_by AS id FROM runs WHERE machine_id = $1 AND status = 'queued' UNION ${WRITERS}`, [machineId]);
    return found.rows.map((row) => row.id as string).filter((id) => id !== null);
  });
  if (starters.length === 0) return [];
  const asked = new Set(starters);
  const live = await accounts.live(starters);
  return feed.write(async (unit) => {
    const waiting = await unit.db.query("SELECT DISTINCT workspace_id FROM runs WHERE machine_id = $1 AND status = 'queued'", [machineId]);
    const workspaces = waiting.rows.map((row) => row.workspace_id as string);
    if (workspaces.length === 0) return [];
    await lockWorkspaces(unit.db, workspaces);
    const now = unit.now();
    const taken = await unit.db.query(
      "UPDATE runs SET status = 'claimed', claimed_at = COALESCE(claimed_at, $4) WHERE id IN (" +
        "SELECT p.id FROM (SELECT q.id, q.ord, q.workspace_id, row_number() OVER (PARTITION BY q.workspace_id ORDER BY q.ord) AS turn FROM (SELECT r.id, r.ord, r.agent_id, r.workspace_id, row_number() OVER (PARTITION BY r.agent_id ORDER BY COALESCE(r.retry_of = x.held_run, false) DESC, r.ord) AS place FROM runs r JOIN agents x ON x.id = r.agent_id " +
        "WHERE r.machine_id = $1 AND r.status = 'queued' AND r.workspace_id = ANY($2) AND r.started_by = ANY($6) AND (r.not_before IS NULL OR r.not_before <= $5) " +
        "AND NOT EXISTS (SELECT 1 FROM agents held WHERE held.id = r.agent_id AND held.held_code IS NOT NULL AND held.held_until > $4) " +
        "AND (r.chat_id IS NULL OR (SELECT chats FROM machines WHERE id = $1)) " +
        "AND (r.doc_id IS NULL OR (SELECT docs FROM machines WHERE id = $1)) " +
        "AND (r.fire_id IS NULL OR r.task_id IS NOT NULL OR (SELECT automations FROM machines WHERE id = $1)) " +
        // One turn of a task, a chat or a document at a time; a chat's go in the order their messages were sent.
        "AND NOT EXISTS (SELECT 1 FROM runs o WHERE COALESCE(o.task_id, o.chat_id, o.doc_id, o.fire_id) = COALESCE(r.task_id, r.chat_id, r.doc_id, r.fire_id) AND o.agent_id = r.agent_id " +
        "AND (o.status IN ('claimed', 'waiting_folder', 'running') OR (o.status = 'queued' AND " +
        "(COALESCE((SELECT COALESCE(turn, ord) FROM messages WHERE id = o.message_id), o.ord), o.ord) < (COALESCE((SELECT COALESCE(turn, ord) FROM messages WHERE id = r.message_id), r.ord), r.ord)))) " +
        // One being passed into the turn before waits for the machine's word, a minute at most.
        "AND NOT EXISTS (SELECT 1 FROM messages n WHERE n.id = r.message_id AND n.now_run IS NOT NULL AND n.now_at > $7)) q " +
        "JOIN agents a ON a.id = q.agent_id " +
        "WHERE q.place + (SELECT count(*) FROM runs b WHERE b.agent_id = q.agent_id AND b.status IN ('claimed', 'waiting_folder', 'running')) <= CASE WHEN a.held_code IS NULL THEN a.max_runs ELSE 1 END) p " +
        "LEFT JOIN workspace_limits l ON l.workspace_id = p.workspace_id WHERE l.at_once IS NULL " +
        "OR p.turn + (SELECT count(*) FROM runs w WHERE w.workspace_id = p.workspace_id AND w.status IN ('claimed', 'waiting_folder', 'running')) <= l.at_once " +
        "ORDER BY p.ord LIMIT $3) RETURNING id",
      [machineId, workspaces, max, now, now, starters, now - NOW_MS],
    );
    const { rows } = await unit.db.query(
      "SELECT r.*, a.name AS agent_name, a.cwd, a.mode, COALESCE(c.bot_group, false) AS chat_group, COALESCE(c.builder, false) AS chat_builder, h.builder AS takes_builder, (SELECT b.id FROM builder_sessions b WHERE b.chat_id = r.chat_id) AS builder_session, COALESCE(c.project_id, (SELECT k.project_id FROM checkins k WHERE k.chat_id = c.id)) AS chat_project, h.places AS takes_places, a.harness, a.instructions, a.model, a.effort, a.args, a.env, a.access_mode, a.access_targets, w.context AS workspace_context, h.settings AS takes_settings, h.extensions, h.processes, t.status AS task_status, t.number, t.title, t.description, COALESCE(t.project_id, p.project_id) AS project_id, j.access, f.number AS fire_number, p.title AS fire_title, h.owner_id, c.number AS chat_number, c.title AS chat_title, EXISTS (SELECT 1 FROM bot_talks k WHERE k.chat_id = r.chat_id) AS chat_channel, " +
        "d.number AS doc_number, d.title AS doc_title, d.visibility AS doc_visibility, d.owner_id AS doc_owner, st.git_name AS starter_git_name, st.git_email AS starter_git_email, " +
        "(r.limit_waits > 0 OR EXISTS (SELECT 1 FROM runs src WHERE src.id = r.retry_of AND src.error_code IN ('machine_lost', 'daemon_shutdown', 'delivery_timeout'))) AS cut_off " +
        "FROM runs r LEFT JOIN tasks t ON t.id = r.task_id LEFT JOIN chats c ON c.id = r.chat_id LEFT JOIN docs d ON d.id = r.doc_id LEFT JOIN firings f ON f.id = r.fire_id AND r.task_id IS NULL LEFT JOIN autopilots p ON p.id = f.autopilot_id JOIN agents a ON a.id = r.agent_id JOIN machines h ON h.id = r.machine_id JOIN workspaces w ON w.id = r.workspace_id " +
        "LEFT JOIN projects j ON j.id = COALESCE(t.project_id, p.project_id) LEFT JOIN people st ON st.id = r.started_by WHERE r.id = ANY($1) ORDER BY r.ord",
      [taken.rows.map((row) => row.id)],
    );
    const runs: TeamClaimedRun[] = [];
    let bytes = 1024;
    const left = await dayLeft(unit.db, rows, now);
    for (const row of rows) {
      const places = row.attempt === 1 ? left.get(row.workspace_id) : undefined;
      if (places !== undefined && places <= 0) {
        await overDay(unit, row, tell);
        unit.after(() => tell.notify(machineId));
        continue;
      }
      if (places !== undefined) left.set(row.workspace_id, places - 1);
      const moved = await rehome(unit, row, (id) => !asked.has(id) || live.has(id), tell);
      if (moved !== null && moved !== "none") {
        Object.assign(row, { started_by: moved.started_by, plan: moved.plan, trigger_id: moved.trigger_id, stoppers: moved.stoppers });
        const signed = (await unit.db.query("SELECT git_name, git_email FROM people WHERE id = $1", [row.started_by])).rows[0];
        Object.assign(row, { starter_git_name: signed?.git_name ?? null, starter_git_email: signed?.git_email ?? null });
      }
      const refused =
        moved === "none"
          ? { code: "invocation_not_allowed", message: "nobody whose words this holds may still start the agent" }
          : await barred(unit, row, moved === null ? live : new Set([...live, row.started_by]));
      if (refused !== null) {
        // A wake-up says its own end.
        if (row.wakeup_id !== null || refused.code?.startsWith("wakeup_")) {
          const ended = await unit.db.query("UPDATE runs SET status = 'cancelled', error_code = $2, error_message = $3, finished_at = $4, cancelling = false WHERE id = $1 RETURNING *", [
            row.id,
            refused.code,
            refused.message,
            Date.now(),
          ]);
          await announceRun(unit, row.workspace_id, runOf(ended.rows[0]));
          await release(unit, row.workspace_id, row.id, tell);
          unit.after(() => tell.notify(machineId));
        } else await dropped(unit, row, reasonOf(refused.code), tell, { code: refused.code ?? "owner_left", ...(refused.message === null ? {} : { message: refused.message }), unsent: true });
        continue;
      }
      const own = settingsFor(row, vault);
      // The builder's run is given its one tool and nothing of the agent's or the workspace's.
      const builder = row.chat_builder === true;
      const extensions = "code" in own ? own : builder ? { skills: [], kept: [] } : await claimedSkills(unit.db, row);
      const tools = "code" in extensions ? extensions : builder ? { servers: [], notes: "" } : await claimedServers(unit.db, row, vault);
      const outdated = "skills" in extensions && "servers" in tools && extensions.skills.length + tools.servers.length > 0 && !row.extensions;
      // Before the prompt, which lists no repository the claim carries.
      await judgeRole(unit.db, row);
      const place = await runPlace(unit.db, row);
      const folderless = !builder && place.cwd === null && !row.takes_places;
      row.carries_repositories = place.repositories.length > 0;
      const unread = row.task_id !== null && !row.processes && (await boardHasOwn(unit.db, row.workspace_id, row.project_id, row.task_status));
      const checking = row.lead_project !== null && row.cause !== "intro";
      const lacking = builder && !row.takes_builder
        ? { code: "machine_outdated", message: "that machine has to be updated before it can help make an agent" }
        : checking && !row.processes
        ? { code: "machine_outdated", message: "that machine has to be updated before it can run a project's check-in" }
        : unread
        ? { code: "machine_outdated", message: "that machine has to be updated before it can work on a board with statuses of its own" }
        : folderless
          ? { code: "machine_outdated", message: "that machine has to be updated before it can give a task a folder of its own" }
          : outdated
          ? { code: "machine_outdated", message: "that machine has to be updated before it can run an agent with skills or tool servers" }
          : "code" in tools ? tools : null;
      if ("code" in own || lacking !== null || !("skills" in extensions) || !("servers" in tools)) {
        const why = lacking!;
        const ended = await unit.db.query("UPDATE runs SET status = 'failed', error_code = $2, error_message = $3, finished_at = $4, cancelling = false WHERE id = $1 RETURNING *", [
          row.id,
          why.code,
          why.message,
          Date.now(),
        ]);
        await announceRun(unit, row.workspace_id, runOf(ended.rows[0]));
        await failed(unit, ended.rows[0], tell);
        await release(unit, row.workspace_id, row.id, tell);
        unit.after(() => tell.notify(machineId));
        continue;
      }
      const credential = newRunToken();
      const resume = await session(unit.db, row);
      const importing = !builder && (await importRight(unit.db, row.id)) !== null;
      const asApp = !builder && git !== null && (await runTargets(unit.db, git, row.id)).some((one) => !one.failing);
      const run: TeamClaimedRun = {
        run: row.id,
        attempt: row.attempt,
        prompt: builder
          ? await promptOf(unit.db, row, resume)
          : [contextSection(row.workspace_context), row.lead_project === null ? await promptOf(unit.db, row, resume) : await leadPrompt(unit.db, row, unit.now()), await aboutSection(unit.db, row), tools.notes, importing ? await importLines(unit.db, row.started_by) : ""].filter((part) => part !== "").join("\n\n"),
        ...(builder ? { builder: { session: row.builder_session as string } } : {}),
        ...(checking ? { checkin: { project: row.lead_project } } : {}),
        cwd: place.cwd,
        mode: place.mode,
        ...(place.repositories.length === 0 ? {} : { repositories: place.repositories }),
        harness: row.harness,
        instructions: row.instructions,
        resume,
        token: credential.token,
        workspace: row.workspace_id,
        task: row.task_id !== null ? { id: row.task_id, number: row.number, title: row.title } : null,
        ...(row.doc_id === null ? {} : { doc: { id: row.doc_id, number: row.doc_number, title: row.doc_title } }),
        ...(row.chat_id === null ? {} : { chat: { id: row.chat_id, number: row.chat_number, title: row.chat_title, ...(row.chat_channel ? { channel: true } : {}) } }),
        agent: { id: row.agent_id, name: row.agent_name },
        ...(row.fire_number === null ? {} : { fire: { id: row.fire_id, number: row.fire_number, title: row.fire_title } }),
        // A machine lets through only a run of something: a filing run goes as an occasion of its own.
        ...(row.quick === null ? {} : { fire: { id: row.id, number: Number(row.ord), title: "Quick task" } }),
        ...(row.starter_git_name === null && row.starter_git_email === null ? {} : { author: { ...(row.starter_git_name && { name: row.starter_git_name }), ...(row.starter_git_email && { email: row.starter_git_email }) } }),
        ...(asApp ? { github: true as const } : {}),
        ...(importing ? { squadImport: true as const } : {}),
        ...(row.cut_off ? { cutOff: true as const } : {}),
        ...(own.settings === null ? {} : { settings: own.settings }),
        ...(extensions.skills.length === 0 ? {} : { skills: extensions.skills }),
        ...(tools.servers.length === 0 ? {} : { servers: tools.servers }),
      };
      bytes += Buffer.byteLength(JSON.stringify(run)) + 1;
      // What one message cannot carry waits for the next claim.
      if (bytes > TEAM_MAX_MESSAGE_BYTES && runs.length > 0) {
        await unit.db.query("UPDATE runs SET status = 'queued', claimed_at = CASE WHEN attempt = 1 THEN NULL ELSE claimed_at END WHERE id = $1", [row.id]);
        if (places !== undefined) left.set(row.workspace_id, places);
        await release(unit, row.workspace_id, row.id, tell);
        continue;
      }
      await unit.db.query("UPDATE runs SET token_hash = $2, skills = $3, read_mark = $4 WHERE id = $1", [row.id, credential.hash, JSON.stringify(extensions.kept), Date.now()]);
      runs.push(run);
      if (row.chat_id !== null) await chatClaimed(unit, row);
      await announceRun(unit, row.workspace_id, runOf(row));
    }
    return runs;
  });
}

/** Not through `failed`: a retry or a squad's wake would only be refused the same way. */
async function overDay(unit: Unit, row: pg.QueryResultRow, tell: Tell): Promise<void> {
  const ended = await unit.db.query("UPDATE runs SET status = 'failed', error_code = 'daily_limit', error_message = $2, finished_at = $3, claimed_at = NULL, cancelling = false WHERE id = $1 RETURNING *", [
    row.id,
    DAILY_MESSAGE,
    unit.now(),
  ]);
  await announceRun(unit, row.workspace_id, runOf(ended.rows[0]));
  if (row.task_id !== null) {
    const trigger = row.trigger_id === null ? undefined : await commentRow(unit.db, row.trigger_id);
    const said = { code: "run_failed", runId: row.id, detail: { code: "daily_limit", message: DAILY_MESSAGE } };
    await systemLine(unit, row.workspace_id, row.task_id, trigger ?? null, "The agent's run failed.", said);
  }
  await release(unit, row.workspace_id, row.id, tell);
}

const isRunId = (id: string): boolean => /^\w+$/.test(id);

/** The run a machine speaks of, its workspace locked, or why it may not. */
async function spoken(unit: Unit, machineId: string, runId: string, attempt: number): Promise<pg.QueryResultRow | TeamRefusal> {
  // A machine's id goes into a query only if it could be one of ours.
  if (!isRunId(runId)) return "unknown_run";
  const found = (await unit.db.query("SELECT workspace_id, machine_id FROM runs WHERE id = $1", [runId])).rows[0];
  if (found === undefined) return "unknown_run";
  if (found.machine_id !== machineId) return "not_yours";
  await lockWorkspaces(unit.db, [found.workspace_id]);
  const row = (await unit.db.query("SELECT * FROM runs WHERE id = $1", [runId])).rows[0] as pg.QueryResultRow | undefined;
  if (row === undefined) return "unknown_run";
  return row.attempt !== attempt || row.status === "queued" ? "stale" : row;
}

/** The claim's clock starts again: a machine that says this has the run. */
export async function waitRun(feed: Feed, machineId: string, runId: string, attempt: number, folder: string, by: string | null): Promise<Ack> {
  const named = clean(folder);
  const holder = by === null ? null : clean(by);
  return feed.write(async (unit) => {
    const row = await spoken(unit, machineId, runId, attempt);
    if (typeof row === "string") return { refused: row };
    if (FINAL.has(row.status)) return { refused: "stale" };
    if (row.status === "running" || (row.status === "waiting_folder" && row.waiting_folder === named && row.waiting_by === holder)) return {};
    const { rows } = await unit.db.query("UPDATE runs SET status = 'waiting_folder', waiting_folder = $2, waiting_by = $3, claimed_at = $4 WHERE id = $1 RETURNING *", [
      runId,
      named,
      holder,
      unit.now(),
    ]);
    await announceRun(unit, row.workspace_id, runOf(rows[0]));
    return {};
  });
}

export async function startRun(feed: Feed, machineId: string, runId: string, attempt: number, session: string, tell: Tell, given: TeamRunGiven | null = null): Promise<Ack> {
  return feed.write(async (unit) => {
    const row = await spoken(unit, machineId, runId, attempt);
    if (typeof row === "string") return { refused: row };
    if (FINAL.has(row.status)) return { refused: "stale" };
    if (row.status === "running" && row.session_id === clean(session)) return {};
    const { rows } = await unit.db.query("UPDATE runs SET status = 'running', session_id = $2, started_at = COALESCE(started_at, $3), given = $4 WHERE id = $1 RETURNING *", [
      runId,
      clean(session),
      // By the same clock a wake-up's edits are, which a check-in compares with it.
      unit.now(),
      given === null ? null : JSON.stringify(cleanJson(given)),
    ]);
    await announceRun(unit, row.workspace_id, runOf(rows[0]));
    await wakeStarted(unit, rows[0], tell);
    await release(unit, row.workspace_id, runId, tell);
    return {};
  });
}

export async function appendEvents(feed: Feed, machineId: string, runId: string, attempt: number, events: TeamEvent[]): Promise<Ack> {
  return feed.write(async (unit) => {
    const row = await spoken(unit, machineId, runId, attempt);
    if (typeof row === "string") return { refused: row };
    let last = row.last_event as number;
    const fresh: TeamEvent[] = [];
    let gap = false;
    for (const event of events) {
      if (event.seq <= last) continue;
      if (event.seq !== last + 1) {
        gap = true;
        break;
      }
      fresh.push(event);
      last = event.seq;
    }
    if (FINAL.has(row.status)) return fresh.length === 0 && !gap ? {} : { refused: "stale" };
    if (fresh.length > 0) {
      await unit.db.query(
        "INSERT INTO run_events (run_id, seq, at, kind, data) SELECT $1, e.seq, e.at, e.kind, e.data FROM json_to_recordset($2::json) AS e(seq integer, at bigint, kind text, data json)",
        [runId, JSON.stringify(fresh.map((event) => ({ ...event, kind: clean(event.kind), data: cleanJson(event.data) })))],
      );
      await unit.db.query("UPDATE runs SET last_event = $2 WHERE id = $1", [runId, last]);
      await unit.emit(row.workspace_id, "run.events", { run: runId, last }, await readers(unit.db, row.task_id, row.chat_id, row.doc_id, row.started_by, row.fire_id));
    }
    return gap ? { refused: "gap", last } : {};
  });
}

export interface Finish {
  outcome: string;
  text: string;
  error: TeamRunError | null;
  handover: TeamHandover | null;
  usage?: TeamRunUsage;
  repositories?: TeamRunRepository[];
}

function cleanRepositories(said: TeamRunRepository[] | undefined): string | null {
  if (said === undefined || said.length === 0) return null;
  return JSON.stringify(said.map((one) => ({ repository: clean(one.repository), branch: one.branch === null ? null : clean(one.branch), commits: one.commits, pushed: one.pushed, uncommitted: one.uncommitted })));
}

/** Keys in one order, so a finish said twice compares equal. */
function cleanHandover(handover: TeamHandover | null): string | null {
  if (handover === null) return null;
  const optional = (value: string | null): string | null => (value === null ? null : clean(value));
  const repo = handover.repo == null ? {} : { repo: clean(handover.repo) };
  return JSON.stringify({ branch: optional(handover.branch), commits: handover.commits, leftovers: optional(handover.leftovers), kept: optional(handover.kept), ...repo });
}

export async function finishRun(feed: Feed, machineId: string, runId: string, attempt: number, finish: Finish, tell: Tell): Promise<Ack> {
  const text = clean(finish.text);
  const code = finish.error === null ? null : clean(finish.error.code);
  const message = finish.error === null ? null : clean(finish.error.message);
  const handover = cleanHandover(finish.handover);
  const repositories = cleanRepositories(finish.repositories);
  return feed.write(async (unit) => {
    const row = await spoken(unit, machineId, runId, attempt);
    if (typeof row === "string") return { refused: row };
    if (FINAL.has(row.status)) {
      const kept = row.handover === null ? null : JSON.stringify(row.handover);
      const stood = row.repositories === null ? null : JSON.stringify(row.repositories);
      const same = row.status === finish.outcome && row.text === text && row.error_code === code && row.error_message === message && kept === handover && stood === repositories;
      return same ? {} : { refused: "stale" };
    }
    const { rows } = await unit.db.query(
      "UPDATE runs SET status = $2, text = $3, error_code = $4, error_message = $5, finished_at = $6, handover = $7, usage = $8, repositories = $9, cancelling = false WHERE id = $1 RETURNING *",
      [runId, finish.outcome, text, code, message, unit.now(), handover, storedUsage(finish.usage), repositories],
    );
    await announceRun(unit, row.workspace_id, runOf(rows[0]));
    const { branch, repo } = finish.handover ?? {};
    if (row.task_id !== null && branch != null && repo != null) await linkRun(unit, row.workspace_id, clean(repo), clean(branch), tell);
    for (const one of (rows[0].repositories ?? []) as TeamRunRepository[]) {
      // A branch with nothing of the run's own on it may be anybody's.
      if (row.task_id !== null && one.branch !== null && one.commits > 0) await linkRun(unit, row.workspace_id, portless(one.repository), one.branch, tell);
    }
    if (!row.cancelling) {
      const waits = await heldAfter(unit, rows[0], tell, finish.error?.retryAt);
      if (finish.outcome === "failed") await failed(unit, rows[0], tell, waits);
    }
    if (!row.cancelling && row.task_id !== null && finish.outcome === "succeeded" && !(await wakeAnswer(unit.db, rows[0])).silent) await answer(unit, rows[0], text, tell);
    if (!row.cancelling && row.doc_id !== null && finish.outcome === "succeeded") await docAnswer(unit, rows[0], text);
    await release(unit, row.workspace_id, runId, tell);
    // A run held back behind this one can be claimed now.
    unit.after(() => tell.notify(machineId));
    return {};
  });
}

/**
 * Settles what the server thinks the machine has and `holding` does not name: a running run is lost, one claimed or waiting had no agent yet.
 * With no `holding` the machine has been away too long, and all are lost.
 */
export async function settleRuns(feed: Feed, machineId: string, holding: { run: string; attempt: number }[] | null, tell: Tell): Promise<void> {
  const kept = new Set((holding ?? []).map((one) => `${one.run} ${one.attempt}`));
  await feed.write(async (unit) => {
    const open = "SELECT * FROM runs WHERE machine_id = $1 AND status IN ('claimed', 'waiting_folder', 'running') ORDER BY ord";
    const found = await unit.db.query(open, [machineId]);
    if (found.rows.every((row) => kept.has(`${row.id} ${row.attempt}`))) return;
    await lockWorkspaces(unit.db, found.rows.map((row) => row.workspace_id));
    const now = unit.now();
    for (const one of (await unit.db.query(open, [machineId])).rows) {
      if (kept.has(`${one.id} ${one.attempt}`)) continue;
      const undelivered = holding !== null && one.status !== "running";
      let rows: pg.QueryResultRow[];
      // One a person had stopped ends as stopped, however far it got.
      if (one.cancelling) {
        ({ rows } = await unit.db.query("UPDATE runs SET status = 'cancelled', finished_at = $2, cancelling = false WHERE id = $1 RETURNING *", [one.id, now]));
      } else if (undelivered && now - Number(one.claimed_at) < DELIVERY_MS) {
        ({ rows } = await unit.db.query("UPDATE runs SET status = 'queued', attempt = attempt + 1 WHERE id = $1 RETURNING *", [one.id]));
      } else {
        const [code, message] = undelivered ? ["delivery_timeout", "the run never reached the machine"] : ["machine_lost", "the machine stopped holding this run"];
        ({ rows } = await unit.db.query("UPDATE runs SET status = 'failed', error_code = $2, error_message = $3, finished_at = $4, cancelling = false WHERE id = $1 RETURNING *", [
          one.id,
          code,
          message,
          now,
        ]));
      }
      const settled = rows[0] as pg.QueryResultRow;
      await announceRun(unit, one.workspace_id, runOf(settled));
      if (settled.status === "failed" && !one.cancelling) await failed(unit, settled, tell);
      await release(unit, one.workspace_id, one.id, tell);
    }
  });
}

/** What a machine saved of runs it had lost: put on those that have none, and their branches linked as a finish's are. */
export async function recoverRuns(feed: Feed, machineId: string, recovered: TeamRecovered[], tell: Tell): Promise<void> {
  if (recovered.length === 0) return;
  await feed.write(async (unit) => {
    for (const one of recovered) {
      const row = await spoken(unit, machineId, one.run, one.attempt);
      if (typeof row === "string" || row.status !== "failed" || row.handover !== null) continue;
      const { rows } = await unit.db.query("UPDATE runs SET handover = $2 WHERE id = $1 RETURNING *", [one.run, cleanHandover(one.handover)]);
      await showRun(unit, row.workspace_id, runOf(rows[0]));
      const { branch, repo } = one.handover;
      if (row.task_id !== null && branch != null && repo != null) await linkRun(unit, row.workspace_id, clean(repo), clean(branch), tell);
    }
  });
}
