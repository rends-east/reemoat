import type pg from "pg";
import { inQuiet, quietOf, windowEnd, type Quiet } from "./autopilots.js";
import { changed, headRun, reply } from "./chats.js";
import { isZone, parse } from "./cron.js";
import { mayStart } from "./dispatch.js";
import { enter, type Feed, type Unit } from "./feed.js";
import type { Env } from "./firings.js";
import type { Tell } from "./members.js";
import { masked } from "./answer.js";
import { badRequest, clean, newId, notFound, Refusal } from "./refusal.js";
import { announceRun, queueRun } from "./runs.js";
import { need, seesProject, sightOf, type Sight } from "./sight.js";
import { longText } from "./text.js";
import type { Actor } from "./actor.js";

/** A project's lead looks at it on a schedule, in a chat of one person with it, and answers or stays silent. */

const LIVE = ["queued", "claimed", "waiting_folder", "running"];
const SECONDS = [1800, 3600, 14_400, 86_400];
const DAY = 24 * 60 * 60_000;
const IDLE_MS = 5 * DAY;
const STUCK_MS = 2 * 60 * 60_000;
const BUSY_MS = 2 * 60_000;
const TEXT_MAX = 4000;
const NOTE_MAX = 500;

interface Daily {
  time: string;
  timezone: string;
}

export interface Checkin {
  enabled: boolean;
  seconds: number;
  daily: Daily | null;
  quiet: Quiet | null;
  instructions: string;
  chatId: string | null;
  state: "off" | "on" | "paused";
  pauseReason: string | null;
  nextAt: number | null;
  lastAt: number | null;
  lastOutcome: string | null;
  lastNote: string | null;
}

export interface CheckinView {
  checkin: Checkin;
  status: string;
  summary?: string;
}

type Row = pg.QueryResultRow;

const time = (value: unknown): number | null => (value === null ? null : Number(value));
const forbidden = (): Refusal => new Refusal(403, "checkin_forbidden", "this project's check-ins are not yours");
const unavailable = (message: string): Refusal => new Refusal(409, "checkin_unavailable", message);

const rowOf = async (db: pg.PoolClient, projectId: string): Promise<Row | undefined> => (await db.query("SELECT * FROM checkins WHERE project_id = $1", [projectId])).rows[0];
const projectOf = async (db: pg.PoolClient, projectId: string): Promise<Row | undefined> => (await db.query("SELECT * FROM projects WHERE id = $1", [projectId])).rows[0];
const leadOf = (project: Row): string | null => (project.lead_type === "agent" ? (project.lead_id as string) : null);

const emit = (unit: Unit, row: Row): Promise<void> =>
  row.user_id === null ? Promise.resolve() : unit.emitTo(row.workspace_id, "checkin.changed", { projectId: row.project_id }, [row.user_id], {});

/** Why this person may not have the lead look at this project, the machine's owner seeing it too; an archived agent or a removed machine is not a right lost. */
async function lacks(db: pg.PoolClient, workspaceId: string, agentId: string, userId: string, projectId: string): Promise<boolean> {
  const may = await mayStart(db, workspaceId, agentId, userId, projectId);
  if ("agent" in may) return false;
  if (may.reason === "invocation_not_allowed" || may.reason === "project_access_blocked") return true;
  const sight = await sightOf(db, workspaceId, userId);
  return sight === null || !seesProject(sight, { id: projectId, access: (await projectOf(db, projectId))?.access });
}

/** Why a schedule that is on may not go on. */
async function reasonOf(db: pg.PoolClient, row: Row, project: Row): Promise<string | null> {
  const lead = leadOf(project);
  if (project.archived || ["completed", "cancelled"].includes(project.status) || lead === null || (row.agent_id !== null && lead !== row.agent_id)) return "project_closed";
  if (row.chat_id !== null && (await db.query("SELECT 1 FROM chats WHERE id = $1 AND status <> 'archived'", [row.chat_id])).rowCount === 0) return "session_archived";
  if (row.user_id !== null && (await lacks(db, row.workspace_id, lead, row.user_id, row.project_id))) return "permission_revoked";
  return null;
}

async function pause(unit: Unit, row: Row, reason: string): Promise<void> {
  await unit.db.query("UPDATE checkins SET pause_reason = $2, next_at = NULL WHERE project_id = $1", [row.project_id, reason]);
  await emit(unit, row);
}

/** Pauses what a change has just made impossible. */
export async function settleCheckin(unit: Unit, projectId: string): Promise<void> {
  const row = await rowOf(unit.db, projectId);
  if (row === undefined || !row.enabled || row.pause_reason !== null) return;
  const project = await projectOf(unit.db, projectId);
  if (project === undefined) return;
  const reason = await reasonOf(unit.db, row, project);
  if (reason !== null) await pause(unit, row, reason);
}

export async function settleChat(unit: Unit, chatId: string): Promise<void> {
  for (const row of (await unit.db.query("SELECT project_id FROM checkins WHERE chat_id = $1", [chatId])).rows) await settleCheckin(unit, row.project_id);
}

/** A person wrote in the chat: a schedule that fell silent for idleness goes on. */
export async function chatSpoken(unit: Unit, chatId: string): Promise<void> {
  const row = (await unit.db.query("SELECT * FROM checkins WHERE chat_id = $1 AND enabled AND pause_reason = 'idle_paused'", [chatId])).rows[0];
  if (row === undefined) return;
  const now = unit.now();
  await unit.db.query("UPDATE checkins SET pause_reason = NULL, active_at = $2, next_at = $3 WHERE project_id = $1", [row.project_id, now, following(row, now)]);
  await emit(unit, row);
}

export async function described(db: pg.PoolClient, projectId: string): Promise<void> {
  await db.query("UPDATE checkins SET described_at = $2 WHERE project_id = $1", [projectId, Date.now()]);
}

/** The next time after `now`; a daily one with a time of its own follows that zone's clock. */
function following(row: { seconds: number; daily: Daily | null }, now: number): number {
  if (row.seconds === 86_400 && row.daily !== null) {
    const [hour, minute] = row.daily.time.split(":").map(Number);
    return parse(`${minute} ${hour} * * *`).next(now, row.daily.timezone) as number;
  }
  return now + row.seconds * 1000;
}

async function quietAt(db: pg.PoolClient, row: Row, now: number): Promise<Quiet | null> {
  const quiet = (row.quiet ?? (await db.query("SELECT quiet FROM workspaces WHERE id = $1", [row.workspace_id])).rows[0]?.quiet) as Quiet | null | undefined;
  return quiet === null || quiet === undefined || quiet.off === true || !inQuiet(now, quiet) ? null : quiet;
}

async function lastRun(db: pg.PoolClient, row: Row): Promise<Row | undefined> {
  return row.last_message === null ? undefined : (await db.query("SELECT * FROM runs WHERE message_id = $1 ORDER BY ord DESC LIMIT 1", [row.last_message])).rows[0];
}

async function view(db: pg.PoolClient, row: Row | undefined): Promise<CheckinView> {
  const checkin: Checkin = {
    enabled: row?.enabled ?? false,
    seconds: row?.seconds ?? 14_400,
    daily: row?.daily ?? null,
    quiet: row?.quiet ?? null,
    instructions: row?.instructions ?? "",
    chatId: row?.chat_id ?? null,
    state: row?.enabled !== true ? "off" : row.pause_reason === null ? "on" : "paused",
    pauseReason: row?.pause_reason ?? null,
    nextAt: time(row?.next_at ?? null),
    lastAt: time(row?.last_at ?? null),
    lastOutcome: row?.last_outcome ?? null,
    lastNote: row?.last_note ?? null,
  };
  let status = "idle";
  if (row !== undefined) {
    const run = await lastRun(db, row);
    if (run !== undefined && LIVE.includes(run.status)) status = "running";
    else if (row.last_outcome === "skipped_offline") status = "offline";
    else if (run?.status === "succeeded") status = row.last_outcome === "silent" ? "silent" : "reported";
    else if (run?.status === "failed") status = String(run.error_code).includes("timeout") ? "timeout" : "failed";
    else if (run?.status === "cancelled") status = "cancelled";
  }
  return { checkin, status, ...(row?.summary == null ? {} : { summary: row.summary }) };
}

/** A project the person sees, for a member; its chat owner, or whoever may become one. */
async function entered(unit: Unit, workspaceId: string, userId: string, projectId: string): Promise<{ sight: Sight; project: Row; row: Row | undefined; mine: boolean }> {
  const sight = await enter(unit, workspaceId, userId);
  const project = await projectOf(unit.db, projectId);
  if (project === undefined || project.workspace_id !== workspaceId || !seesProject(sight, { id: project.id, access: project.access })) throw notFound();
  need(sight, "owner", "admin", "member");
  const row = await rowOf(unit.db, projectId);
  const held = (row?.user_id ?? null) as string | null;
  if (held === userId) return { sight, project, row, mine: true };
  const lead = leadOf(project);
  // Its owner keeps it for as long as they may have the lead look.
  if (held !== null && !(await lacks(unit.db, workspaceId, lead ?? (row?.agent_id as string), held, projectId))) throw forbidden();
  if (sight.role !== "owner" && sight.role !== "admin") throw forbidden();
  return { sight, project, row, mine: false };
}

export async function readCheckin(feed: Feed, workspaceId: string, userId: string, projectId: string): Promise<CheckinView> {
  return feed.write(async (unit) => {
    const { mine } = await entered(unit, workspaceId, userId, projectId);
    if (!mine) return view(unit.db, undefined);
    await settleCheckin(unit, projectId);
    return view(unit.db, await rowOf(unit.db, projectId));
  });
}

interface Change {
  enabled?: boolean;
  seconds?: number;
  daily?: Daily | null;
  quiet?: Quiet | null;
  instructions?: string;
}

function changeOf(body: Record<string, unknown>, before: string): Change {
  const change: Change = {};
  const { enabled, seconds, daily, quiet, instructions } = body;
  if (enabled !== undefined) {
    if (typeof enabled !== "boolean") throw badRequest("enabled must be true or false");
    change.enabled = enabled;
  }
  if (seconds !== undefined) {
    if (!SECONDS.includes(seconds as number)) throw badRequest("seconds is 1800, 3600, 14400 or 86400");
    change.seconds = seconds as number;
  }
  if (daily !== undefined) {
    const { time: at, timezone } = (daily ?? {}) as Partial<Daily>;
    if (daily !== null && (typeof at !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(at) || typeof timezone !== "string" || !isZone(timezone))) {
      throw badRequest("daily is null or {time, timezone}");
    }
    change.daily = daily === null ? null : { time: at as string, timezone: timezone as string };
  }
  if (quiet !== undefined) change.quiet = quietOf(quiet);
  if (instructions !== undefined) {
    const read = longText(instructions, "instructions", before);
    if (read.length > TEXT_MAX) throw badRequest("instructions are at most 4000 characters");
    change.instructions = read;
  }
  return change;
}

/** The chat of `userId` with the lead, named after the project. */
export async function newChat(unit: Unit, workspaceId: string, userId: string, agentId: string, title: string): Promise<string> {
  const number = (await unit.db.query("UPDATE workspaces SET chat_seq = chat_seq + 1 WHERE id = $1 RETURNING chat_seq", [workspaceId])).rows[0].chat_seq;
  const id = newId("h");
  const { rows } = await unit.db.query(
    "INSERT INTO chats (id, workspace_id, number, agent_id, user_id, title, created_at, last_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING *",
    [id, workspaceId, number, agentId, userId, title, Date.now()],
  );
  await changed(unit, rows[0]);
  return id;
}

export async function changeCheckin(feed: Feed, workspaceId: string, userId: string, projectId: string, body: Record<string, unknown>): Promise<CheckinView> {
  return feed.write(async (unit) => {
    const { project, row: found, mine } = await entered(unit, workspaceId, userId, projectId);
    const change = changeOf(body, mine ? (found?.instructions ?? "") : "");
    const lead = leadOf(project);
    if (lead === null && change.enabled !== false) throw badRequest("this project has no lead agent");
    await unit.db.query("INSERT INTO checkins (project_id, workspace_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [projectId, workspaceId]);
    // Another's settings are not carried over to whoever takes the schedule.
    if (!mine && found !== undefined && found.user_id !== null) {
      await unit.db.query("UPDATE checkins SET enabled = false, chat_id = NULL, user_id = NULL, agent_id = NULL, pause_reason = NULL, next_at = NULL, instructions = '', last_message = NULL, last_outcome = NULL, last_note = NULL, summary = NULL, ok_mark = NULL WHERE project_id = $1", [projectId]);
    }
    const row = (await rowOf(unit.db, projectId)) as Row;
    const next = {
      enabled: change.enabled ?? (row.enabled as boolean),
      seconds: change.seconds ?? (row.seconds as number),
      daily: change.daily === undefined ? (row.daily as Daily | null) : change.daily,
      quiet: change.quiet === undefined ? (row.quiet as Quiet | null) : change.quiet,
      instructions: change.instructions ?? (row.instructions as string),
    };
    const now = unit.now();
    let { chat_id: chatId, user_id: holder, agent_id: agentId, pause_reason: reason } = row;
    if (change.enabled === true) {
      const agent = (await unit.db.query("SELECT archived FROM agents WHERE id = $1", [lead])).rows[0];
      if (agent?.archived !== true && (await lacks(unit.db, workspaceId, lead as string, userId, projectId))) throw forbidden();
      const kept = chatId !== null && holder === userId && agentId === lead && (await unit.db.query("SELECT 1 FROM chats WHERE id = $1 AND status <> 'archived'", [chatId])).rowCount !== 0;
      if (!kept) [chatId, holder, agentId] = [await newChat(unit, workspaceId, userId, lead as string, project.name), userId, lead];
      reason = null;
    } else if (change.enabled === false) reason = null;
    const fresh = change.enabled === true && (!row.enabled || row.pause_reason !== null);
    const moved = next.seconds !== row.seconds || JSON.stringify(next.daily) !== JSON.stringify(row.daily);
    const nextAt = !next.enabled || reason !== null ? null : fresh || moved || row.next_at === null ? following(next, now) : Number(row.next_at);
    await unit.db.query(
      "UPDATE checkins SET enabled = $2, seconds = $3, daily = $4, quiet = $5, instructions = $6, chat_id = $7, user_id = $8, agent_id = $9, pause_reason = $10, next_at = $11, active_at = CASE WHEN $12 THEN $13 ELSE active_at END WHERE project_id = $1",
      [projectId, next.enabled, next.seconds, next.daily === null ? null : JSON.stringify(next.daily), next.quiet === null ? null : JSON.stringify(next.quiet), next.instructions, chatId, holder, agentId, reason, nextAt, change.enabled === true, now],
    );
    await settleCheckin(unit, projectId);
    await emit(unit, (await rowOf(unit.db, projectId)) as Row);
    unit.due();
    return view(unit.db, await rowOf(unit.db, projectId));
  });
}

/** A hidden message of the chat and the lead's run of it, in a session of its own. */
async function hidden(unit: Unit, at: { workspaceId: string; chatId: string; userId: string; projectId: string }, agent: { id: string; machineId: string }, kind: "project_checkin" | "project_intro", tell: Tell): Promise<string> {
  const id = newId("n");
  await unit.db.query("INSERT INTO messages (id, place, workspace_id, chat_id, author, kind, text, at) VALUES ($1, NULL, $2, $3, 'person', $4, '', $5)", [id, at.workspaceId, at.chatId, kind, Date.now()]);
  const run = await queueRun(unit, at.workspaceId, null, agent, at.userId, tell.notify, {
    chatId: at.chatId,
    messageId: id,
    cause: kind === "project_intro" ? "intro" : "checkin",
    fresh: true,
    leadProject: at.projectId,
  });
  await announceRun(unit, at.workspaceId, run);
  return id;
}

async function launch(unit: Unit, row: Row, machineId: string, tell: Tell): Promise<void> {
  const at = { workspaceId: row.workspace_id, chatId: row.chat_id, userId: row.user_id, projectId: row.project_id };
  const message = await hidden(unit, at, { id: row.agent_id, machineId }, "project_checkin", tell);
  await unit.db.query("UPDATE checkins SET last_message = $2, last_at = $3, last_outcome = 'triggered', last_note = NULL WHERE project_id = $1", [row.project_id, message, unit.now()]);
  await emit(unit, row);
}

const agentOf = async (db: pg.PoolClient, agentId: string): Promise<Row | undefined> =>
  (await db.query("SELECT a.machine_id, a.archived, h.removed_at, h.chats FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1", [agentId])).rows[0];

export async function runCheckinNow(feed: Feed, workspaceId: string, userId: string, projectId: string, env: Env): Promise<CheckinView> {
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    const project = await projectOf(unit.db, projectId);
    if (project === undefined || project.workspace_id !== workspaceId || !seesProject(sight, { id: project.id, access: project.access })) throw notFound();
    const row = await rowOf(unit.db, projectId);
    if (row === undefined || row.user_id !== userId) throw forbidden();
    const reason = await reasonOf(unit.db, row, project);
    if (reason === "permission_revoked") throw forbidden();
    if (reason !== null) throw unavailable(reason === "session_archived" ? "the check-in chat is gone or archived" : "the project is closed or has another lead");
    const agent = await agentOf(unit.db, row.agent_id);
    if (agent === undefined || agent.archived || agent.removed_at !== null || !agent.chats) throw unavailable("the lead cannot be started now");
    const running = await lastRun(unit.db, row);
    if (running !== undefined && LIVE.includes(running.status)) return view(unit.db, row);
    if ((await headRun(unit.db, row.chat_id)) !== undefined) throw new Refusal(409, "chat_busy", "the agent is busy in this chat");
    if (!env.online(agent.machine_id)) throw new Refusal(409, "lead_offline", "the lead's machine is offline");
    await launch(unit, row, agent.machine_id, env.tell);
    return view(unit.db, await rowOf(unit.db, projectId));
  });
}

export async function silentCheckin(feed: Feed, workspaceId: string, actor: Actor, projectId: string, body: Record<string, unknown>): Promise<void> {
  const note = typeof body["note"] === "string" ? clean(body["note"]).trim() : "";
  if (actor.run === null) throw badRequest("only a check-in's own run stays silent");
  if (note === "" || note.length > NOTE_MAX) throw badRequest("a note is 1 to 500 characters");
  const { id, agentId, hash } = actor.run;
  await feed.write(async (unit) => {
    await enter(unit, workspaceId, actor.userId);
    const done = await unit.db.query(
      "UPDATE runs r SET silent_note = $5 FROM messages m, projects p WHERE r.id = $1 AND r.token_hash = $2 AND r.status IN ('claimed', 'waiting_folder', 'running') AND r.lead_project = $3 " +
        "AND m.id = r.message_id AND m.kind = 'project_checkin' AND p.id = r.lead_project AND p.lead_type = 'agent' AND p.lead_id = $4",
      [id, hash, projectId, agentId, note],
    );
    if (done.rowCount === 0) throw badRequest("this run is not the lead's check of that project");
  });
}

/** How a hidden message's run ended: a check's answer or silence; a failure says nothing in the chat. */
export async function leadEnded(unit: Unit, run: Row, chat: Row, message: Row): Promise<void> {
  const files = (await unit.db.query("SELECT id FROM files WHERE run_id IN (SELECT id FROM runs WHERE message_id = $1) AND message_id IS NULL", [message.id])).rows.map((row) => row.id as string);
  const text = run.status === "succeeded" ? masked(run.text ?? "") : "";
  const spoken = (await unit.db.query("SELECT 1 FROM messages WHERE chat_id = $1 AND ord > $2 AND author = 'person' AND kind = 'message' LIMIT 1", [chat.id, message.ord])).rowCount !== 0;
  const empty = text.trim() === "" && files.length === 0;
  const silent = run.status === "succeeded" && (empty || (run.silent_note !== null && !spoken));
  if (run.status === "succeeded" && !silent) {
    const id = await reply(unit, run, "message", text, null);
    await unit.db.query("UPDATE files SET message_id = $2 WHERE id = ANY($1)", [files, id]);
    await unit.db.query("UPDATE chats SET last_at = $2 WHERE id = $1", [chat.id, Date.now()]);
  }
  await changed(unit, chat);
  if (message.kind !== "project_checkin") return;
  const row = (await unit.db.query("SELECT * FROM checkins WHERE last_message = $1", [message.id])).rows[0];
  if (row === undefined) return;
  const outcome = run.status === "succeeded" ? (silent ? "silent" : "reported") : (run.status as string);
  await unit.db.query(
    "UPDATE checkins SET last_outcome = $2, last_note = $3, ok_mark = COALESCE($4, ok_mark), summary = COALESCE($5, summary) WHERE project_id = $1",
    [row.project_id, outcome, silent ? run.silent_note : null, run.status === "succeeded" ? run.read_mark : null, outcome === "reported" ? text.slice(0, TEXT_MAX) : null],
  );
  await emit(unit, row);
  if (run.status === "cancelled") await settleCheckin(unit, row.project_id);
}

/** The newest of what counts as the project being alive. */
async function activity(db: pg.PoolClient, row: Row): Promise<number> {
  const { rows } = await db.query(
    "SELECT GREATEST($2::bigint, $3::bigint, " +
      "COALESCE((SELECT max(updated_at) FROM tasks WHERE project_id = $1), 0), " +
      "COALESCE((SELECT max(c.created_at) FROM comments c JOIN tasks t ON t.id = c.task_id WHERE t.project_id = $1), 0), " +
      "COALESCE((SELECT max(at) FROM messages WHERE chat_id = $4 AND author = 'person' AND kind = 'message'), 0)) AS at",
    [row.project_id, row.active_at, row.described_at, row.chat_id],
  );
  return Number(rows[0].at);
}

const working = async (db: pg.PoolClient, projectId: string): Promise<boolean> =>
  (await db.query("SELECT 1 FROM runs r JOIN tasks t ON t.id = r.task_id WHERE t.project_id = $1 AND r.status = ANY($2) LIMIT 1", [projectId, LIVE])).rowCount !== 0;

/** Since when a task has been in progress. */
const SINCE = "COALESCE((SELECT max(h.at) FROM history h WHERE h.task_id = t.id AND h.kind = 'status'), t.created_at)";

const SETTLE_MS = 2 * 60_000;

async function unchanged(db: pg.PoolClient, row: Row, now: number): Promise<boolean> {
  if (row.ok_mark === null || Number(row.described_at) > Number(row.ok_mark)) return false;
  const { rows } = await db.query(
    "SELECT EXISTS (SELECT 1 FROM tasks WHERE project_id = $1 AND updated_at > $2) " +
      "OR EXISTS (SELECT 1 FROM comments c JOIN tasks t ON t.id = c.task_id WHERE t.project_id = $1 AND c.created_at > $2 AND NOT c.deleted) " +
      `OR EXISTS (SELECT 1 FROM tasks t WHERE t.project_id = $1 AND t.status = 'in_progress' AND ${SINCE} + $4 BETWEEN $2 AND $3) AS any`,
    [row.project_id, row.ok_mark, now, STUCK_MS],
  );
  return !rows[0].any;
}

export async function dueCheckins(pool: pg.Pool, now: number): Promise<{ projectId: string; workspaceId: string }[]> {
  const { rows } = await pool.query("SELECT project_id, workspace_id FROM checkins WHERE enabled AND pause_reason IS NULL AND next_at <= $1 ORDER BY next_at LIMIT 100", [now]);
  return rows.map((row) => ({ projectId: row.project_id as string, workspaceId: row.workspace_id as string }));
}

/** One due time, the first that fits; the row is read again under the workspace's lock, so it is taken once. */
export async function runCheckin(feed: Feed, projectId: string, workspaceId: string, env: Env, startedAt: number): Promise<void> {
  await feed.write(async (unit) => {
    await unit.db.query("SELECT 1 FROM workspaces WHERE id = $1 FOR UPDATE", [workspaceId]);
    const now = unit.now();
    const row = await rowOf(unit.db, projectId);
    if (row === undefined || !row.enabled || row.pause_reason !== null || row.next_at === null || Number(row.next_at) > now) return;
    const project = (await projectOf(unit.db, projectId)) as Row;
    const reason = await reasonOf(unit.db, row, project);
    if (reason !== null) return pause(unit, row, reason);
    const later = async (at: number, outcome: string | null): Promise<void> => {
      await unit.db.query("UPDATE checkins SET next_at = $2, last_outcome = COALESCE($3, last_outcome) WHERE project_id = $1", [projectId, at, outcome]);
      await emit(unit, row);
    };
    const quiet = await quietAt(unit.db, row, now);
    if (quiet !== null) return later(windowEnd(now, quiet), null);
    const running = await lastRun(unit.db, row);
    if (running !== undefined && LIVE.includes(running.status)) return;
    if ((await headRun(unit.db, row.chat_id)) !== undefined) return later(now + BUSY_MS, null);
    if (now - (await activity(unit.db, row)) >= IDLE_MS && !(await working(unit.db, projectId))) return pause(unit, row, "idle_paused");
    const next = following(row as unknown as { seconds: number; daily: Daily | null }, now);
    if (await unchanged(unit.db, row, now)) return later(next, "skipped_no_change");
    const agent = await agentOf(unit.db, row.agent_id);
    const able = agent !== undefined && !agent.archived && agent.removed_at === null && agent.chats;
    // A server that has just started has not heard from its machines yet.
    if (able && !env.online(agent.machine_id) && now - startedAt < SETTLE_MS) return later(now + SETTLE_MS / 8, null);
    if (!able || !env.online(agent.machine_id)) return later(next, "skipped_offline");
    await unit.db.query("UPDATE checkins SET next_at = $2 WHERE project_id = $1", [projectId, next]);
    await launch(unit, row, agent.machine_id, env.tell);
  });
}

/** The lead's first message in its new chat with `userId`; skipped without a word where it cannot be. */
export async function introduce(feed: Feed, workspaceId: string, userId: string, projectId: string, env: Env): Promise<void> {
  await feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    const project = await projectOf(unit.db, projectId);
    const lead = project === undefined ? null : leadOf(project);
    if (project === undefined || lead === null || !seesProject(sight, { id: project.id, access: project.access })) return;
    if (((await rowOf(unit.db, projectId))?.chat_id ?? null) !== null) return;
    const agent = await agentOf(unit.db, lead);
    if (agent === undefined || agent.archived || agent.removed_at !== null || !agent.chats || !env.online(agent.machine_id)) return;
    const may = await mayStart(unit.db, workspaceId, lead, userId, projectId);
    if ("reason" in may) return;
    const chatId = await newChat(unit, workspaceId, userId, lead, project.name);
    await unit.db.query(
      "INSERT INTO checkins (project_id, workspace_id, chat_id, user_id, agent_id) VALUES ($1, $2, $3, $4, $5) " +
        "ON CONFLICT (project_id) DO UPDATE SET chat_id = $3, user_id = $4, agent_id = $5",
      [projectId, workspaceId, chatId, userId, lead],
    );
    await hidden(unit, { workspaceId, chatId, userId, projectId }, may.agent, "project_intro", env.tell);
  });
}

const BUILT_IN =
  "Look for what needs a person: work that is stuck or failed, questions nobody answered, work waiting for review and what should be done next. " +
  "Say it briefly, naming the tasks. If there is nothing worth their attention, stay silent.";

/** The first message of the lead's own run, from what the claiming transaction reads. */
export async function leadPrompt(db: pg.PoolClient, run: Row, now: number): Promise<string> {
  const message = (await db.query("SELECT kind FROM messages WHERE id = $1", [run.message_id])).rows[0];
  const project = (await projectOf(db, run.lead_project)) as Row;
  const prefix = (await db.query("SELECT prefix FROM workspaces WHERE id = $1", [run.workspace_id])).rows[0].prefix as string;
  const line = (task: Row): string => `- ${prefix}-${task.number} ${task.title} (${task.status}, id ${task.id})`;
  const list = (head: string, tasks: Row[]): string => (tasks.length === 0 ? "" : [head, ...tasks.map(line)].join("\n"));
  const only =
    "Only advise: change nothing of the project's settings, and create no tasks, autopilots, wake-ups, squads or skills; propose them in your answer and wait for the person. " +
    "Tools: team_read, team_search, team_people, team_comment, team_task_update and team_chat_history. Answer in the language of this chat.";
  const tasks = async (where: string, order: string, limit: number, params: unknown[] = []): Promise<Row[]> =>
    (await db.query(`SELECT t.id, t.number, t.title, t.status FROM tasks t WHERE t.project_id = $1 ${where} ORDER BY ${order} LIMIT ${limit}`, [run.lead_project, ...params])).rows;
  const name = `Project "${project.name}" (id ${project.id}).`;
  if (message.kind === "project_intro") {
    return [
      run.instructions,
      "You lead this project. Get to know it and write your first message to the person in this chat: what you see and what you suggest doing first. Change nothing.",
      name,
      project.description === "" ? "" : `Its description:\n${String(project.description).slice(0, 2000)}`,
      list("Its tasks:", await tasks("", "t.updated_at DESC", 15)),
      only,
    ]
      .filter((part) => part !== "")
      .join("\n\n");
  }
  const row = (await rowOf(db, run.lead_project)) as Row;
  const mark = row.ok_mark === null ? 0 : Number(row.ok_mark);
  const comments = (await db.query("SELECT count(*)::int AS n FROM comments c JOIN tasks t ON t.id = c.task_id WHERE t.project_id = $1 AND c.created_at > $2 AND NOT c.deleted", [run.lead_project, mark])).rows[0].n as number;
  const stuck = await tasks(`AND t.status = 'in_progress' AND ${SINCE} <= $2`, `${SINCE} DESC`, 10, [now - STUCK_MS]);
  const waiting = (
    await db.query(
      "SELECT t.id, t.number, t.title, t.status FROM inbox i JOIN tasks t ON t.id = i.task_id WHERE t.project_id = $1 AND i.user_id = $2 AND i.archived_at IS NULL AND (i.snoozed_until IS NULL OR i.snoozed_until <= $3) ORDER BY i.sort_at DESC LIMIT 20",
      [run.lead_project, row.user_id, now],
    )
  ).rows;
  return [
    run.instructions,
    "A scheduled check of a project you lead: look at what changed and tell the person in this chat only what is worth their attention.",
    name,
    list(row.ok_mark === null ? "Its latest tasks:" : "Tasks changed since your last check:", await tasks("AND t.updated_at > $2", "t.updated_at DESC", 20, [mark])),
    `New comments since then: ${comments}.`,
    row.ok_mark !== null && Number(row.described_at) > mark ? `The description has changed:\n${String(project.description).slice(0, 2000)}` : "",
    list("In progress for over 2 hours:", stuck),
    list("Already waiting for the person in their inbox; do not repeat them:", waiting),
    row.summary === null ? "" : `Your last summary:\n${row.summary}`,
    `Instructions:\n${row.instructions === "" ? BUILT_IN : row.instructions}`,
    `To stay silent call team_checkin_silent with a short note, or answer with nothing. ${only}`,
  ]
    .filter((part) => part !== "")
    .join("\n\n");
}

/** What the lead said after a check is not in the session a person's next message goes on in. */
export async function saidAfterChecks(db: pg.PoolClient, chatId: string, messageId: string): Promise<string | null> {
  const { rows } = await db.query(
    "SELECT m.text FROM messages m JOIN runs r ON r.id = m.run_id JOIN messages h ON h.id = r.message_id WHERE m.chat_id = $1 AND h.kind = 'project_checkin' " +
      "AND m.ord > COALESCE((SELECT max(ord) FROM messages WHERE chat_id = $1 AND author = 'person' AND kind = 'message' AND id <> $2), 0) " +
      "AND m.ord > COALESCE((SELECT context_from FROM chats WHERE id = $1), 0) ORDER BY m.ord DESC LIMIT 1",
    [chatId, messageId],
  );
  return (rows[0]?.text as string | undefined) ?? null;
}
