import type pg from "pg";
import { actorSight, enterActor, type Actor } from "./actor.js";
import { held } from "./chats.js";
import { retryIn } from "./chatqueue.js";
import { isZone, parse } from "./cron.js";
import { transaction } from "./db.js";
import { chainAfter, mayStart, overChain } from "./dispatch.js";
import { lockWorkspaces, type Feed, type Unit } from "./feed.js";
import type { Tell } from "./members.js";
import { badRequest, clean, newId, notFound, Refusal } from "./refusal.js";
import { announceRun, queueRun, type Run } from "./runs.js";
import { sightOf, taskCondition, type Sight } from "./sight.js";
import { isFinal } from "./statuses.js";
import { heldTask } from "./tasks.js";

/** An agent's or its person's asking to come back to a chat, at a time or once something is so. */

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const AT_MAX_MS = 30 * DAY_MS;
const DEADLINE_MS = DAY_MS;
const DEADLINE_MAX_MS = 7 * DAY_MS;
const EVERY_MIN_S = 600;
const CHECKS_MAX = 100;
const LOOK_MS = 30_000;
const RESTORE_MS = 10 * MINUTE_MS;
const KEPT_MS = 7 * DAY_MS;
const PER_CHAT = 10;
const PER_PERSON = 50;
const LIVE = "('queued', 'claimed', 'waiting_folder', 'running')";

type Row = pg.QueryResultRow;
type Body = Record<string, unknown>;

interface Condition {
  task?: string;
  tasks?: string[];
  is?: string;
  children?: "done";
  stage?: number;
  run?: string;
  reply?: string;
  from?: string;
}

const time = (value: unknown): number | null => (value === null ? null : Number(value));

function shape(row: Row): Record<string, unknown> {
  return {
    id: row.id,
    chatId: row.chat_id,
    agentId: row.agent_id,
    createdBy: row.created_by,
    byAgent: row.by_run !== null,
    kind: row.kind,
    title: row.title,
    instruction: row.instruction,
    nextAt: row.state === "active" ? time(row.next_at) : null,
    seconds: time(row.seconds),
    cron: row.cron,
    timezone: row.timezone,
    condition: row.condition,
    deadline: time(row.deadline),
    checks: row.checks,
    state: row.state,
    reason: row.reason,
    note: row.note,
    runId: row.run_id,
    createdAt: Number(row.created_at),
    endedAt: time(row.ended_at),
  };
}

const announce = async (unit: Unit, workspaceId: string, chatId: string): Promise<void> => {
  const chat = (await unit.db.query("SELECT user_id FROM chats WHERE id = $1", [chatId])).rows[0];
  if (chat !== undefined) await unit.emitTo(workspaceId, "chat.changed", { chatId }, [chat.user_id], {});
};

async function end(unit: Unit, row: Row, state: string, reason: string | null): Promise<void> {
  await unit.db.query("UPDATE chat_wakeups SET state = $2, reason = $3, ended_at = $4, next_at = NULL WHERE id = $1", [row.id, state, reason, unit.now()]);
  await announce(unit, row.workspace_id, row.chat_id);
}

/** What goes with a chat that is archived or whose lead was taken off; none of them can be brought back. */
export async function endChatWakeups(unit: Unit, chatId: string, reason: string): Promise<void> {
  await unit.db.query("UPDATE chat_wakeups SET state = 'cancelled', reason = $2, ended_at = $3, next_at = NULL WHERE chat_id = $1 AND state = 'active'", [chatId, reason, unit.now()]);
}

/** The chat, for its person or for the agent of one of its runs. */
async function chatFor(db: pg.PoolClient, sight: Sight, actor: Actor, chatId: string): Promise<Row> {
  if (actor.run !== null && actor.run.chatId !== chatId) throw new Refusal(403, "run_forbidden", "an agent sets wake-ups in its own chat alone");
  return held(db, sight, chatId);
}

const only = (value: Body, keys: string[]): boolean => Object.keys(value).every((key) => keys.includes(key));
const isId = (value: unknown): value is string => typeof value === "string" && /^\w{1,100}$/.test(value);

function words(value: unknown, what: string, max: number): string {
  const read = typeof value === "string" ? clean(value).trim() : "";
  if (read === "" || read.length > max) throw badRequest(`${what} is 1 to ${max} characters`);
  return read;
}

function whole(value: unknown, what: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) throw badRequest(`${what} is a whole number from ${min} to ${max}`);
  return value;
}

async function conditionOf(db: pg.PoolClient, sight: Sight, workspaceId: string, value: unknown): Promise<Condition> {
  const c = (typeof value === "object" && value !== null && !Array.isArray(value) ? value : {}) as Body;
  if (!only(c, ["task", "tasks", "is", "children", "stage", "run", "reply", "from"])) throw badRequest("that is not a condition");
  const named = [c["task"], c["tasks"], c["run"], c["reply"]].filter((one) => one !== undefined);
  if (named.length !== 1) throw badRequest("a condition names one of task, tasks, run or reply");
  if (c["run"] !== undefined) {
    if (!isId(c["run"]) || (await db.query("SELECT 1 FROM runs WHERE id = $1 AND workspace_id = $2 AND started_by = $3", [c["run"], workspaceId, sight.userId])).rowCount === 0) throw badRequest("no such run of yours");
    return { run: c["run"] };
  }
  if (c["reply"] !== undefined) {
    if (!isId(c["reply"]) || (c["from"] !== undefined && typeof c["from"] !== "string")) throw badRequest("reply is a task's id");
    await heldTask(db, sight, c["reply"]);
    return { reply: c["reply"], ...(c["from"] === undefined ? {} : { from: c["from"] as string }) };
  }
  const list = (c["tasks"] ?? [c["task"]]) as unknown;
  if (!Array.isArray(list) || list.length < 1 || list.length > 50 || !list.every(isId)) throw badRequest("tasks is 1 to 50 ids");
  for (const id of list) await heldTask(db, sight, id);
  if (c["children"] !== undefined) {
    if (c["children"] !== "done" || c["tasks"] !== undefined) throw badRequest("children is done, of one task");
    return { task: list[0] as string, children: "done", ...(c["stage"] === undefined ? {} : { stage: whole(c["stage"], "stage", 0, 1_000_000) }) };
  }
  const is = words(c["is"], "is", 100);
  return c["tasks"] === undefined ? { task: list[0] as string, is } : { tasks: list as string[], is };
}

function matches(task: Row, is: string): boolean {
  if (is === "ended") return isFinal(task.category);
  if (is === "done") return task.category === "done";
  if (is === "ready") return task.status === "in_review" || task.category === "done";
  return task.status === is;
}

/** Whether the person still sees every task the condition names; one that is gone is told as gone. */
async function stillSees(db: pg.PoolClient, row: Row): Promise<boolean> {
  const c = (row.condition ?? {}) as Condition;
  const named = c.tasks ?? [c.task ?? c.reply].filter((one): one is string => one !== undefined);
  if (named.length === 0) return true;
  const sight = await sightOf(db, row.workspace_id, row.created_by);
  if (sight === null) return false;
  const params: unknown[] = [named];
  const seen = taskCondition(sight, params, "t.project_id");
  return (await db.query(`SELECT 1 FROM tasks t WHERE t.id = ANY($1) AND NOT COALESCE(${seen}, false) LIMIT 1`, params)).rowCount === 0;
}

/** What is so now, or null; a task or run that is gone counts, so the agent hears of it. */
async function seenNow(db: pg.PoolClient, row: Row): Promise<string | null> {
  const c = row.condition as Condition;
  if (c.run !== undefined) {
    const run = (await db.query("SELECT status FROM runs WHERE id = $1", [c.run])).rows[0];
    if (run === undefined) return `run ${c.run} is gone`;
    return ["succeeded", "failed", "cancelled"].includes(run.status) ? `run ${c.run} ${run.status}` : null;
  }
  if (c.reply !== undefined) {
    if ((await db.query("SELECT 1 FROM tasks WHERE id = $1", [c.reply])).rowCount === 0) return `task ${c.reply} is gone`;
    const said = await db.query("SELECT 1 FROM comments WHERE task_id = $1 AND author_type = 'person' AND NOT deleted AND created_at > $2 AND ($3::text IS NULL OR author_id = $3) LIMIT 1", [c.reply, row.created_at, c.from ?? null]);
    return said.rowCount === 0 ? null : `a person answered on task ${c.reply}`;
  }
  if (c.children !== undefined) {
    const { rows } = await db.query("SELECT stage, category FROM tasks WHERE parent_id = $1", [c.task]);
    const some = c.stage === undefined ? rows : rows.filter((one) => one.stage !== null && one.stage <= (c.stage as number));
    return some.length > 0 && some.every((one) => isFinal(one.category)) ? `the subtasks of ${c.task} are finished` : null;
  }
  const ids = c.tasks ?? [c.task as string];
  const { rows } = await db.query("SELECT id, status, category FROM tasks WHERE id = ANY($1)", [ids]);
  const said = ids.map((id) => `${id}: ${rows.find((one) => one.id === id)?.status ?? "gone"}`).join(", ");
  if (ids.every((id) => rows.every((one) => one.id !== id) || matches(rows.find((one) => one.id === id)!, c.is!))) return said;
  // Of many, one that stuck wakes early.
  return c.tasks !== undefined && c.is !== "blocked" && rows.some((one) => one.status === "blocked") ? said : null;
}

interface Times {
  kind: "at" | "check" | "condition";
  next: number;
  seconds: number | null;
  cron: string | null;
  timezone: string | null;
  condition: Condition | null;
  deadline: number | null;
}

const TIME_KEYS = ["at", "inSeconds", "everySeconds", "cron", "timezone", "condition", "deadline"];

function deadlineOf(value: unknown, now: number): number {
  if (value === undefined || value === null) return now + DEADLINE_MS;
  const d = (typeof value === "object" ? value : {}) as Body;
  const at = d["at"] !== undefined ? whole(d["at"], "deadline.at", 0, 8_640_000_000_000) : now + whole(d["seconds"], "deadline.seconds", 1, DEADLINE_MAX_MS / 1_000) * 1_000;
  if (at <= now || at > now + DEADLINE_MAX_MS) throw badRequest("a deadline is within 7 days");
  return at;
}

/** Of exactly one of at, inSeconds, everySeconds, cron and condition. */
async function timesOf(db: pg.PoolClient, sight: Sight, workspaceId: string, body: Body, now: number): Promise<Times> {
  const given = ["at", "inSeconds", "everySeconds", "cron", "condition"].filter((key) => body[key] !== undefined && body[key] !== null);
  if (given.length !== 1) throw badRequest("give one of at, inSeconds, everySeconds, cron or condition");
  const none = { seconds: null, cron: null, timezone: null, condition: null, deadline: null };
  if (given[0] === "at" || given[0] === "inSeconds") {
    const at = given[0] === "at" ? whole(body["at"], "at", 0, 8_640_000_000_000) : now + whole(body["inSeconds"], "inSeconds", 1, AT_MAX_MS / 1_000) * 1_000;
    if (at <= now || at > now + AT_MAX_MS) throw badRequest("at is in the future, within 30 days");
    return { kind: "at", next: at, ...none };
  }
  const deadline = deadlineOf(body["deadline"], now);
  if (given[0] === "condition") {
    return { kind: "condition", next: now, ...none, condition: await conditionOf(db, sight, workspaceId, body["condition"]), deadline };
  }
  if (given[0] === "everySeconds") {
    const seconds = whole(body["everySeconds"], "everySeconds", EVERY_MIN_S, DEADLINE_MAX_MS / 1_000);
    return { kind: "check", next: Math.min(now + seconds * 1_000, deadline), ...none, seconds, deadline };
  }
  const cron = words(body["cron"], "cron", 100);
  const timezone = body["timezone"] === undefined || body["timezone"] === null ? "UTC" : words(body["timezone"], "timezone", 100);
  if (!isZone(timezone)) throw badRequest("that is not a time zone");
  let next: number | null;
  try {
    next = parse(cron).next(now, timezone);
  } catch {
    // The parser's own words are about the expression alone.
    throw badRequest("that is not a schedule");
  }
  if (next === null) throw badRequest("that schedule never comes");
  return { kind: "check", next: Math.min(next, deadline), ...none, cron, timezone, deadline };
}

async function room(db: pg.PoolClient, workspaceId: string, chatId: string, userId: string): Promise<void> {
  const held_ = await db.query("SELECT count(*) FILTER (WHERE chat_id = $2)::int AS chat, count(*)::int AS person FROM chat_wakeups WHERE workspace_id = $1 AND created_by = $3 AND state = 'active'", [workspaceId, chatId, userId]);
  if (held_.rows[0].chat >= PER_CHAT || held_.rows[0].person >= PER_PERSON) throw new Refusal(400, "chat_wakeup_limit", "at most 10 wake-ups in a chat and 50 of one person");
}

const oneRow = async (db: pg.PoolClient, chatId: string, id: string): Promise<Row> => {
  const row = (await db.query("SELECT * FROM chat_wakeups WHERE id = $1 AND chat_id = $2 FOR UPDATE", [id, chatId])).rows[0];
  if (row === undefined) throw notFound();
  return row;
};

async function on<T>(feed: Feed, workspaceId: string, actor: Actor, chatId: string, work: (unit: Unit, sight: Sight, chat: Row) => Promise<T>): Promise<T> {
  return feed.write(async (unit) => {
    const sight = await enterActor(unit, workspaceId, actor);
    return work(unit, sight, await chatFor(unit.db, sight, actor, chatId));
  });
}

const reread = async (unit: Unit, id: string): Promise<Record<string, unknown>> => shape((await unit.db.query("SELECT * FROM chat_wakeups WHERE id = $1", [id])).rows[0]);

export async function createChatWakeup(feed: Feed, workspaceId: string, actor: Actor, chatId: string, body: Body): Promise<Record<string, unknown>> {
  if (!only(body, ["title", "instruction", ...TIME_KEYS])) throw badRequest("that is not a wake-up");
  const instruction = words(body["instruction"], "instruction", 4_000);
  const title = body["title"] === undefined ? instruction.slice(0, 120) : words(body["title"], "title", 120);
  return on(feed, workspaceId, actor, chatId, async (unit, sight, chat) => {
    if (chat.status === "archived") throw new Refusal(409, "chat_archived", "that chat is archived");
    const userId = chat.user_id as string;
    const may = await mayStart(unit.db, workspaceId, chat.agent_id, userId, null);
    if ("reason" in may) throw new Refusal(403, may.reason, "that agent cannot be started");
    await room(unit.db, workspaceId, chatId, userId);
    const times = await timesOf(unit.db, sight, workspaceId, body, unit.now());
    const asked = (
      await unit.db.query(
        "SELECT text FROM messages WHERE chat_id = $1 AND author = 'person' AND kind = 'message' AND ($2::text IS NULL OR id = (SELECT message_id FROM runs WHERE id = $2) OR into_run = $2) ORDER BY ord DESC LIMIT 1",
        [chatId, actor.run?.id ?? null],
      )
    ).rows[0];
    const id = newId("k");
    await unit.db.query(
      "INSERT INTO chat_wakeups (id, workspace_id, chat_id, agent_id, created_by, by_run, title, instruction, asked, kind, seconds, cron, timezone, condition, next_at, deadline, created_at) " +
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)",
      [id, workspaceId, chatId, chat.agent_id, userId, actor.run?.id ?? null, title, instruction, String(asked?.text ?? "").slice(0, 500), times.kind, times.seconds, times.cron, times.timezone,
        times.condition === null ? null : JSON.stringify(times.condition), times.next, times.deadline, unit.now()],
    );
    await announce(unit, workspaceId, chatId);
    unit.due();
    return reread(unit, id);
  });
}

/** What is not named stays; the kind does not change. */
export async function changeChatWakeup(feed: Feed, workspaceId: string, actor: Actor, chatId: string, id: string, body: Body): Promise<Record<string, unknown>> {
  if (!only(body, ["title", "instruction", ...TIME_KEYS])) throw badRequest("that is not a wake-up");
  return on(feed, workspaceId, actor, chatId, async (unit, sight) => {
    const row = await oneRow(unit.db, chatId, id);
    if (row.state !== "active") throw new Refusal(409, "wakeup_over", "this wake-up is over");
    const now = unit.now();
    const timed = ["at", "inSeconds", "everySeconds", "cron", "condition"].some((key) => body[key] !== undefined);
    let times: Times | null = null;
    if (timed) {
      times = await timesOf(unit.db, sight, workspaceId, { ...body, ...(body["deadline"] === undefined && row.deadline !== null ? { deadline: { at: Number(row.deadline) } } : {}) }, now);
      if (times.kind !== row.kind) throw badRequest("the kind of a wake-up does not change");
    }
    const deadline = body["deadline"] === undefined || row.kind === "at" ? (times?.deadline ?? time(row.deadline)) : deadlineOf(body["deadline"], now);
    const next = times?.next ?? Number(row.next_at);
    await unit.db.query(
      "UPDATE chat_wakeups SET title = $2, instruction = $3, seconds = $4, cron = $5, timezone = $6, condition = $7, next_at = $8, deadline = $9 WHERE id = $1",
      [id, body["title"] === undefined ? row.title : words(body["title"], "title", 120), body["instruction"] === undefined ? row.instruction : words(body["instruction"], "instruction", 4_000),
        times === null ? row.seconds : times.seconds, times === null ? row.cron : times.cron, times === null ? row.timezone : times.timezone,
        times === null ? (row.condition === null ? null : JSON.stringify(row.condition)) : times.condition === null ? null : JSON.stringify(times.condition),
        deadline === null ? next : Math.min(next, deadline), deadline],
    );
    await announce(unit, workspaceId, chatId);
    unit.due();
    return reread(unit, id);
  });
}

export async function cancelChatWakeup(feed: Feed, workspaceId: string, actor: Actor, chatId: string, id: string): Promise<Record<string, unknown>> {
  return on(feed, workspaceId, actor, chatId, async (unit) => {
    const row = await oneRow(unit.db, chatId, id);
    if (row.state === "active") await end(unit, row, "cancelled", actor.run === null ? "person" : "agent");
    return reread(unit, id);
  });
}

export async function restoreChatWakeup(feed: Feed, workspaceId: string, actor: Actor, chatId: string, id: string): Promise<Record<string, unknown>> {
  return on(feed, workspaceId, actor, chatId, async (unit, _sight, chat) => {
    const row = await oneRow(unit.db, chatId, id);
    if (row.state === "active") return shape(row);
    const now = unit.now();
    if (row.state !== "cancelled" || row.reason !== "person" || now - Number(row.ended_at) > RESTORE_MS || chat.status !== "active" || chat.agent_id !== row.agent_id) {
      throw new Refusal(409, "not_restorable", "this wake-up can no longer be brought back");
    }
    await room(unit.db, workspaceId, chatId, row.created_by);
    await unit.db.query("UPDATE chat_wakeups SET state = 'active', reason = NULL, ended_at = NULL, next_at = $2 WHERE id = $1", [id, now + (row.seconds === null ? 0 : Number(row.seconds) * 1_000)]);
    await announce(unit, workspaceId, chatId);
    unit.due();
    return reread(unit, id);
  });
}

/** A turn of the chat for this wake-up, or false where it may no longer be had, which ends it. */
async function deliver(unit: Unit, row: Row, reason: string, seen: string, tell: Tell): Promise<boolean> {
  const chat = (await unit.db.query("SELECT * FROM chats WHERE id = $1", [row.chat_id])).rows[0];
  const may = await mayStart(unit.db, row.workspace_id, row.agent_id, row.created_by, null);
  const able = (await unit.db.query("SELECT h.chats FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1", [row.agent_id])).rows[0]?.chats === true;
  if (chat === undefined || chat.status !== "active" || chat.agent_id !== row.agent_id || chat.user_id !== row.created_by || "reason" in may || !able) {
    await end(unit, row, "failed", "no_access");
    return false;
  }
  const chain = row.by_run === null ? 1 : await chainAfter(unit.db, row.by_run);
  if (await overChain(unit.db, row.workspace_id, chain)) {
    await end(unit, row, "failed", "chain_limit");
    return false;
  }
  const message = newId("n");
  const why = { wakeupId: row.id, title: row.title, kind: row.kind, reason, seen, asked: row.asked, instruction: row.instruction };
  await unit.db.query("INSERT INTO messages (id, place, workspace_id, chat_id, author, kind, text, at, why) VALUES ($1, NULL, $2, $3, 'person', 'wakeup', '', $4, $5)", [message, row.workspace_id, row.chat_id, Date.now(), JSON.stringify(why)]);
  const run = await queueRun(unit, row.workspace_id, null, may.agent, row.created_by, tell.notify, { chatId: row.chat_id, messageId: message, cause: "wakeup", wakeupId: row.id, chain, byRun: row.by_run });
  await unit.db.query("UPDATE chat_wakeups SET run_id = $2 WHERE id = $1", [row.id, run.id]);
  await announceRun(unit, row.workspace_id, run);
  await announce(unit, row.workspace_id, row.chat_id);
  return true;
}

export function chatWakePrompt(why: Record<string, string>): string {
  const last = why["reason"] === "deadline" || why["reason"] === "last_check";
  const silence =
    why["kind"] === "check" && !last
      ? "If there is no news, call team_wakeup_checkin with a short note and write nothing; with `finish` true the watch ends silently."
      : last
        ? "This is the last time: tell the person what came of it, also that nothing did."
        : "If there is nothing to tell, call team_wakeup_checkin with a short note and `finish` true, and write nothing.";
  return [
    `You asked to be woken in this chat: "${why["title"]}".`,
    `Why now: ${why["reason"]}.${why["seen"] === "" ? "" : ` Seen: ${why["seen"]}.`}`,
    why["asked"] === "" ? "" : `It began with the person saying:\n${why["asked"]}`,
    `Your instruction to yourself:\n${why["instruction"]}`,
    silence,
  ]
    .filter((part) => part !== "")
    .join("\n\n");
}

export async function fireChatWakeup(feed: Feed, workspaceId: string, actor: Actor, chatId: string, id: string, tell: Tell): Promise<Record<string, unknown>> {
  const done = await on(feed, workspaceId, actor, chatId, async (unit, _sight, chat) => {
    const row = await oneRow(unit.db, chatId, id);
    if (row.state !== "active") throw new Refusal(409, "wakeup_over", "this wake-up is over");
    if (chat.status !== "active") throw badRequest("that chat is archived");
    const sent = await deliver(unit, row, "asked_now", "", tell);
    if (sent) await end(unit, row, "fired", "pressed");
    return { sent, wakeup: await reread(unit, id) };
  });
  // Said after the write, so that the wake-up stays failed.
  if (!done.sent) throw badRequest("this wake-up can no longer be run");
  return done.wakeup;
}

export async function retryChatWakeup(feed: Feed, workspaceId: string, actor: Actor, chatId: string, id: string, tell: Tell): Promise<Run> {
  return on(feed, workspaceId, actor, chatId, async (unit, _sight, chat) => {
    const row = await oneRow(unit.db, chatId, id);
    const run = row.run_id === null ? undefined : (await unit.db.query("SELECT * FROM runs WHERE id = (SELECT r.id FROM runs r WHERE r.message_id = (SELECT message_id FROM runs WHERE id = $1) ORDER BY r.ord DESC LIMIT 1)", [row.run_id])).rows[0];
    if (!["fired", "expired"].includes(row.state) || run === undefined || !["failed", "cancelled"].includes(run.status) || chat.status !== "active") throw badRequest("there is no failed turn to run again");
    const again = await retryIn(unit, chat, chat.user_id, { ...run, stopped: false }, tell);
    await unit.db.query("UPDATE chat_wakeups SET run_id = $2 WHERE id = $1", [id, again.id]);
    return again;
  });
}

/** The run a wake-up started says there is nothing to tell; with `finish` the watch ends too. */
export async function silentChatWakeup(feed: Feed, workspaceId: string, actor: Actor, chatId: string, body: Body): Promise<void> {
  const note = words(body["note"], "note", 500);
  const finish = body["finish"] === true;
  await on(feed, workspaceId, actor, chatId, async (unit) => {
    if (actor.run === null) throw new Refusal(403, "forbidden", "only the run a wake-up started stays silent");
    const run = (await unit.db.query("SELECT * FROM runs WHERE id = $1", [actor.run.id])).rows[0];
    if (run.wakeup_id === null) throw new Refusal(403, "forbidden", "only the run a wake-up started stays silent");
    const row = await oneRow(unit.db, chatId, run.wakeup_id);
    const why = (await unit.db.query("SELECT why FROM messages WHERE id = $1", [run.message_id])).rows[0]?.why as { reason: string } | undefined;
    if (why?.reason === "deadline" || why?.reason === "last_check") throw badRequest("the last turn says what came of it");
    if (!finish && row.kind !== "check") throw badRequest("only a repeating check goes on; give finish");
    await unit.db.query("UPDATE runs SET silent_note = $2 WHERE id = $1", [run.id, note]);
    await unit.db.query("UPDATE chat_wakeups SET note = $2 WHERE id = $1", [row.id, note]);
    if (finish && row.state === "active") await end(unit, row, "fired", "finished");
    else await announce(unit, workspaceId, chatId);
  });
}

export async function dueChatWakeups(pool: pg.Pool, now: number): Promise<{ id: string; workspaceId: string }[]> {
  const { rows } = await pool.query("SELECT id, workspace_id FROM chat_wakeups WHERE state = 'active' AND next_at <= $1 ORDER BY next_at LIMIT 100", [now]);
  return rows.map((row) => ({ id: row.id as string, workspaceId: row.workspace_id as string }));
}

export async function runChatWakeup(feed: Feed, id: string, workspaceId: string, tell: Tell): Promise<void> {
  await feed.write(async (unit) => {
    await lockWorkspaces(unit.db, [workspaceId]);
    const row = (await unit.db.query("SELECT * FROM chat_wakeups WHERE id = $1 FOR UPDATE", [id])).rows[0];
    const now = unit.now();
    if (row === undefined || row.state !== "active" || Number(row.next_at) > now) return;
    const late = row.deadline !== null && now >= Number(row.deadline);
    const later = async (at: number): Promise<void> => {
      await unit.db.query("UPDATE chat_wakeups SET next_at = $2 WHERE id = $1", [id, at]);
      if (row.kind !== "condition") await announce(unit, row.workspace_id, row.chat_id);
    };
    if (row.kind === "at") {
      if (await deliver(unit, row, "time", "", tell)) await end(unit, row, "fired", null);
      return;
    }
    if (row.kind === "condition") {
      if (!(await stillSees(unit.db, row))) return end(unit, row, "failed", "no_access");
      const seen = await seenNow(unit.db, row);
      if (seen !== null) {
        if (await deliver(unit, row, "condition", seen, tell)) await end(unit, row, "fired", null);
      } else if (late) {
        if (await deliver(unit, row, "deadline", "what you waited for has not happened", tell)) await end(unit, row, "expired", null);
      } else await later(Math.min(now + LOOK_MS, Number(row.deadline)));
      return;
    }
    // A check still under way is not caught up with.
    const running = row.run_id !== null && (await unit.db.query(`SELECT 1 FROM runs WHERE message_id = (SELECT message_id FROM runs WHERE id = $1) AND status IN ${LIVE}`, [row.run_id])).rowCount !== 0;
    const step = row.seconds === null ? null : Number(row.seconds) * 1_000;
    const following = step === null ? (parse(row.cron).next(now, row.timezone ?? "UTC") ?? Number(row.deadline)) : now + step;
    if (running) return later(late ? now + LOOK_MS : Math.min(following, Number(row.deadline)));
    const last = late || row.checks + 1 >= CHECKS_MAX;
    if (!(await deliver(unit, row, last ? "last_check" : "check", "", tell))) return;
    await unit.db.query("UPDATE chat_wakeups SET checks = checks + 1, next_at = $2 WHERE id = $1", [id, Math.min(following, Number(row.deadline))]);
    if (last) await end(unit, row, "expired", null);
  });
}

/** One that cannot be run is not tried for ever. */
export async function failChatWakeup(feed: Feed, id: string): Promise<void> {
  await feed.write(async (unit) => {
    const row = (await unit.db.query("SELECT * FROM chat_wakeups WHERE id = $1 AND state = 'active'", [id])).rows[0];
    if (row !== undefined) await end(unit, row, "failed", "error");
  });
}

export async function listChatWakeups(pool: pg.Pool, workspaceId: string, actor: Actor, chatId: string | null, now: number): Promise<{ wakeups: Record<string, unknown>[] }> {
  return transaction(
    pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      if (chatId !== null) await chatFor(db, sight, actor, chatId);
      const { rows } = await db.query(
        "SELECT * FROM chat_wakeups WHERE workspace_id = $1 AND ($2::text IS NULL OR chat_id = $2) AND ($2::text IS NOT NULL OR created_by = $3) AND (state = 'active' OR ended_at > $4) ORDER BY (state = 'active') DESC, ord DESC LIMIT $5",
        [workspaceId, chatId, actor.userId, now - KEPT_MS, chatId === null ? 100 : 50],
      );
      return { wakeups: rows.map(shape) };
    },
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
  );
}
