import { createHash } from "node:crypto";
import { cutOffLine, stillOpen } from "./prompt.js";
import { freed } from "./limits.js";
import type pg from "pg";
import { actorSight, readsTyped, type Actor } from "./actor.js";
import { chatSpoken, leadEnded, saidAfterChecks, settleChat } from "./checkins.js";
import { masked } from "./answer.js";
import { transaction } from "./db.js";
import { mayStart, type Placed } from "./dispatch.js";
import { type Feed, type Unit, unsayChat } from "./feed.js";
import { discard, fileOf, type TeamFile } from "./files.js";
import { channelEnded, channelPrompt, channelShown, unlinkChat } from "./messengers/hooks.js";
import type { Tell } from "./members.js";
import { toldProject } from "./projects.js";
import { badRequest, clean, newId, notFound, Refusal } from "./refusal.js";
import { NOW_MS } from "./chatqueue.js";
import { chatWakePrompt, endChatWakeups } from "./chatwakeups.js";
import { leadWritable } from "./leadchat.js";
import { announceRun, ownsMachine, queueRun, runOf, unread, type Run } from "./runs.js";
import { guest, need, seesProject, sightOf, type Sight } from "./sight.js";
import type { Store } from "./store.js";

/** One person's talk with one agent. Nobody else sees it, and what the person wrote is never lost. */

const LIVE = "('queued', 'claimed', 'waiting_folder', 'running')";
import { readQuestion, type Question } from "@reemoat/protocol";
import { own, read } from "./asmember.js";
import { asTyped } from "./text.js";

const TEXT_MAX = 100_000;
const FILES_MAX = 20;
const reading = "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY";

/** What helps after a turn that failed this way; the rest is tried again. */
const HELP: Record<string, "settings" | "new_chat"> = {
  context_overflow: "new_chat",
  api_invalid_request: "new_chat",
  iteration_limit: "new_chat",
  provider_auth: "settings",
  model_unavailable: "settings",
  secret_unreadable: "settings",
  skills_too_large: "settings",
  machine_outdated: "settings",
  agent_archived: "settings",
  agent_runtime_required: "settings",
  machine_removed: "settings",
  owner_left: "settings",
  invocation_not_allowed: "settings",
};

export interface Message {
  id: string;
  chatId: string;
  by: "person" | "agent";
  kind: string;
  text: string;
  files: TeamFile[];
  runId: string | null;
  at: number;
  editedAt: number | null;
  question?: Question;
  error?: unknown;
  /** Of an answer: how long its turn took and how many tools it called. */
  took?: number;
  steps?: number;
  /** Of a message that came through a messenger. */
  sender?: { id: string; name: string };
  via?: string;
  delivery?: "failed" | "unknown";
  /** `gone` of a quoted message that is no longer there. */
  quote?: { id: string; by?: "person" | "agent"; excerpt?: string; gone?: true };
  /** A waiting message being passed into the running turn, or one that turn took. */
  sending?: true;
  into?: string;
  wakeup?: { id: string; title: string };
}

/** A person's message as typed. One from a messenger never was Markdown's source. */
export const typedOf = (row: pg.QueryResultRow): string => (row.via == null ? asTyped(row.text as string) : (row.text as string));

async function messagesOf(db: pg.PoolClient, rows: pg.QueryResultRow[]): Promise<Message[]> {
  const found = await db.query("SELECT * FROM files WHERE message_id = ANY($1) ORDER BY ord", [rows.map((row) => row.id)]);
  const channel = await channelShown(db, rows);
  const asked = rows.map((row) => row.quoted_id).filter((id) => id !== null);
  const quoted = asked.length === 0 ? [] : (await db.query("SELECT id, author, text FROM messages WHERE id = ANY($1)", [asked])).rows;
  const quoteOf = (id: string): NonNullable<Message["quote"]> => {
    const found = quoted.find((one) => one.id === id);
    return found === undefined ? { id, gone: true } : { id, by: found.author, excerpt: clean((found.text as string).slice(0, 200)) };
  };
  const answered = rows.filter((row) => row.author === "agent" && row.run_id !== null).map((row) => row.run_id);
  const turns = new Map<string, pg.QueryResultRow>();
  if (answered.length > 0) {
    const { rows: ran } = await db.query(
      "SELECT r.id, r.started_at, r.finished_at, (SELECT count(DISTINCT e.data->>'toolCallId')::int FROM run_events e WHERE e.run_id = r.id AND e.kind = 'tool_call') AS steps FROM runs r WHERE r.id = ANY($1)",
      [answered],
    );
    for (const run of ran) turns.set(run.id, run);
  }
  const turnOf = (row: pg.QueryResultRow): { took?: number; steps?: number } => {
    const run = row.author === "agent" ? turns.get(row.run_id) : undefined;
    if (run === undefined) return {};
    return { steps: run.steps, ...(run.started_at === null || run.finished_at === null ? {} : { took: Number(run.finished_at) - Number(run.started_at) }) };
  };
  return rows.map((row) => ({
    ...turnOf(row),
    ...channel.get(row.id),
    id: row.id,
    chatId: row.chat_id,
    by: row.author,
    kind: row.kind,
    text: row.text,
    files: found.rows.filter((file) => file.message_id === row.id).map(fileOf),
    runId: row.run_id,
    at: Number(row.at),
    editedAt: row.edited_at === null ? null : Number(row.edited_at),
    ...(row.error === null ? {} : { error: { ...row.error, help: HELP[row.error.code] ?? "retry" } }),
    ...(row.question === null ? {} : { question: readQuestion(row.question) as Question }),
    ...(row.quoted_id === null ? {} : { quote: quoteOf(row.quoted_id) }),
    ...(row.now_run === null ? {} : { sending: true as const }),
    ...(row.into_run === null ? {} : { into: row.into_run }),
    ...(row.why === null ? {} : { wakeup: { id: row.why.wakeupId, title: row.why.title } }),
  }));
}

export const messageOf = async (db: pg.PoolClient, id: string): Promise<Message> => (await messagesOf(db, (await db.query("SELECT * FROM messages WHERE id = $1", [id])).rows))[0] as Message;

/** A chat is its person's: to anybody else it is not there. */
export async function held(db: pg.PoolClient, sight: Sight, chatId: string): Promise<pg.QueryResultRow> {
  if (guest(sight)) throw new Refusal(403, "forbidden", "a guest has no chats");
  const row = (await db.query("SELECT * FROM chats WHERE id = $1 AND workspace_id = $2 AND user_id = $3", [chatId, sight.workspaceId, sight.userId])).rows[0];
  if (row === undefined) throw notFound();
  return row;
}

const ownFolder = (run: Run, folder: string | null, owned: boolean): Run => (owned && run.waiting !== null ? { ...run, waiting: { ...run.waiting, folder } } : run);

async function chatsOf(db: pg.PoolClient, rows: pg.QueryResultRow[]): Promise<object[]> {
  const chats: object[] = [];
  // A wake-up by a condition is counted and has no time to show.
  const woken = await db.query(
    "SELECT chat_id, count(*)::int AS wakes, min(next_at) FILTER (WHERE kind <> 'condition') AS at FROM chat_wakeups WHERE chat_id = ANY($1) AND state = 'active' GROUP BY chat_id",
    [rows.map((row) => row.id)],
  );
  for (const row of rows) {
    const wake = woken.rows.find((one) => one.chat_id === row.id);
    const last = (await db.query("SELECT author, kind, text FROM messages WHERE chat_id = $1 AND place IS NOT NULL ORDER BY place DESC LIMIT 1", [row.id])).rows[0];
    const unread = await db.query("SELECT count(*)::int AS n FROM messages WHERE chat_id = $1 AND author = 'agent' AND place > $2", [row.id, row.read_place]);
    const head = await headRun(db, row.id);
    const owner = (await db.query("SELECT h.owner_id FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1", [row.agent_id])).rows[0];
    const queued = await db.query("SELECT count(*)::int AS n FROM messages WHERE chat_id = $1 AND place IS NULL AND kind = 'message' AND id IS DISTINCT FROM $2", [row.id, head?.message_id ?? null]);
    const lead = (await db.query("SELECT project_id FROM checkins WHERE chat_id = $1", [row.id])).rows[0];
    chats.push({
      id: row.id,
      projectId: row.project_id,
      lead: lead?.project_id ?? null,
      pinnedAt: row.pinned_at === null ? null : Number(row.pinned_at),
      waiting: queued.rows[0].n,
      agentId: row.agent_id,
      machineOwner: owner?.owner_id ?? null,
      title: row.title,
      status: row.status,
      createdAt: Number(row.created_at),
      lastAt: Number(row.last_at),
      wakeAt: wake === undefined || wake.at === null ? null : Number(wake.at),
      wakes: wake?.wakes ?? 0,
      last: last === undefined ? null : { by: last.author, kind: last.kind, excerpt: clean(last.text.slice(0, 200)) },
      unread: row.status === "archived" ? 0 : unread.rows[0].n,
      run: head === undefined ? null : ownFolder(runOf(head), head.waiting_folder, owner?.owner_id === row.user_id),
      channel:
        row.bot_kind === null
          ? null
          : { kind: row.bot_kind, botId: row.bot_id, group: row.bot_group, current: (await db.query("SELECT 1 FROM bot_talks WHERE chat_id = $1", [row.id])).rowCount !== 0 },
    });
  }
  return chats;
}

export const chatShown = async (db: pg.PoolClient, chatId: string): Promise<object> => (await chatsOf(db, (await db.query("SELECT * FROM chats WHERE id = $1", [chatId])).rows))[0] as object;

/** The live run whose message comes first; a retry has its source's message and so goes before the rest. */
export async function headRun(db: pg.PoolClient, chatId: string): Promise<pg.QueryResultRow | undefined> {
  const { rows } = await db.query(
    `SELECT r.* FROM runs r LEFT JOIN messages m ON m.id = r.message_id WHERE r.chat_id = $1 AND r.status IN ${LIVE} ORDER BY r.status = 'queued', COALESCE(m.turn, m.ord, r.ord), r.ord LIMIT 1`,
    [chatId],
  );
  return rows[0];
}

/** The builder's chat goes with its session alone. */
function ordinary(chat: pg.QueryResultRow): void {
  if (chat.builder) throw new Refusal(409, "builder_chat", "this chat goes with its draft of an agent");
}

export const changed = (unit: Unit, chat: pg.QueryResultRow): Promise<void> => unit.emitTo(chat.workspace_id, "chat.changed", { chatId: chat.id }, [chat.user_id], {});

/** A group's chat is read in reemoat and written to from the messenger alone. */
export function writable(chat: pg.QueryResultRow): void {
  if (chat.bot_group) throw new Refusal(409, "channel_chat", "this chat is written to from its messenger");
}

export const listChats = (pool: pg.Pool, workspaceId: string, userId: string, all: boolean): Promise<{ chats: object[] }> =>
  read(pool, workspaceId, userId, async (db, sight) => {
    need(sight, "owner", "admin", "member");
    const { rows } = await db.query(`SELECT * FROM chats WHERE workspace_id = $1 AND user_id = $2 AND NOT builder ${all ? "" : "AND status = 'active'"} ORDER BY pinned_at DESC NULLS LAST, last_at DESC, number DESC`, [workspaceId, userId]);
    return { chats: await chatsOf(db, rows) };
  });

export const readChat = (pool: pg.Pool, workspaceId: string, userId: string, chatId: string): Promise<object> =>
  read(pool, workspaceId, userId, async (db, sight) => chatShown(db, (await held(db, sight, chatId)).id));

/** Whether the person may still start the agent, on a machine that knows chats. */
export async function startable(db: pg.PoolClient, workspaceId: string, agentId: string, userId: string, builder = false): Promise<Placed> {
  const agent = (await db.query("SELECT a.archived, h.chats FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1 AND a.workspace_id = $2", [agentId, workspaceId])).rows[0];
  if (agent === undefined) throw notFound();
  if (agent.archived) throw new Refusal(409, "agent_archived", "that agent is archived");
  if (!agent.chats) throw new Refusal(409, "machine_outdated", "that agent's machine has to be updated before it can chat");
  const may = await mayStart(db, workspaceId, agentId, userId, null, true, builder);
  if ("reason" in may) throw new Refusal(403, may.reason, "that agent cannot be started");
  return may.agent;
}

// Kept in the chat's row, where the words themselves would outlive the message.
const hashed = (said: string): string => createHash("sha256").update(said).digest("hex");

/** With a first message the chat and it are one write, and a repeat by its key answers the same chat. */
export async function createChat(
  feed: Feed,
  workspaceId: string,
  userId: string,
  agentId: string,
  title: string,
  projectId: string | null = null,
  first: { sent: Sent; tell: Tell } | null = null,
): Promise<object> {
  const said = first === null ? null : wordsOf(first.sent);
  return own(feed, workspaceId, userId, async (unit, sight) => {
    need(sight, "owner", "admin", "member");
    const key = said?.key ?? null;
    if (key !== null) {
      const old = (await unit.db.query("SELECT * FROM chats WHERE workspace_id = $1 AND user_id = $2 AND opened_key = $3", [workspaceId, userId, key])).rows[0];
      if (old !== undefined) {
        if (old.agent_id !== agentId || old.opened_said !== hashed(said!.said)) throw new Refusal(409, "key_reused", "this key was used for another message");
        const message = (await unit.db.query("SELECT id, place FROM messages WHERE chat_id = $1 AND key = $2", [old.id, key])).rows[0];
        const run = message === undefined ? undefined : (await unit.db.query("SELECT * FROM runs WHERE message_id = $1 ORDER BY ord DESC LIMIT 1", [message.id])).rows[0];
        const sent = run === undefined ? {} : { sent: { message: await messageOf(unit.db, message.id), run: runOf(run), waiting: message.place === null } };
        return { ...(await chatShown(unit.db, old.id)), ...sent };
      }
    }
    const agent = await startable(unit.db, workspaceId, agentId, userId);
    if (projectId !== null) await projectSeen(unit.db, sight, agent.machineId, projectId);
    const number = (await unit.db.query("UPDATE workspaces SET chat_seq = chat_seq + 1 WHERE id = $1 RETURNING chat_seq", [workspaceId])).rows[0].chat_seq;
    const id = newId("h");
    const { rows } = await unit.db.query(
      "INSERT INTO chats (id, workspace_id, number, agent_id, user_id, title, created_at, last_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING *",
      [id, workspaceId, number, agentId, userId, title, Date.now()],
    );
    if (projectId !== null) await unit.db.query("UPDATE chats SET project_id = $2 WHERE id = $1", [id, projectId]);
    await changed(unit, rows[0]);
    if (said === null) return chatShown(unit.db, id);
    if (key !== null) await unit.db.query("UPDATE chats SET opened_key = $2, opened_said = $3 WHERE id = $1", [id, key, hashed(said.said)]);
    const sent = await sendIn(unit, sight, id, said, first!.tell);
    return { ...(await chatShown(unit.db, id)), sent };
  });
}

/** A project its chat's person and the agent's machine's owner both see. */
async function projectSeen(db: pg.PoolClient, sight: Sight, machineId: string, projectId: string): Promise<void> {
  const project = (await db.query("SELECT id, access FROM projects WHERE id = $1 AND workspace_id = $2", [projectId, sight.workspaceId])).rows[0];
  const owner = (await db.query("SELECT owner_id FROM machines WHERE id = $1", [machineId])).rows[0];
  const theirs = owner === undefined ? null : await sightOf(db, sight.workspaceId, owner.owner_id);
  if (project === undefined || theirs === null || !seesProject(sight, project as { id: string; access: string }) || !seesProject(theirs, project as { id: string; access: string })) throw notFound();
}

export interface ChatChange {
  title?: string;
  status?: string;
  pinned?: boolean;
  projectId?: string | null;
}

export async function changeChat(feed: Feed, workspaceId: string, userId: string, chatId: string, change: ChatChange): Promise<object> {
  return own(feed, workspaceId, userId, async (unit, sight) => {
    const chat = await held(unit.db, sight, chatId);
    ordinary(chat);
    if (change.projectId !== undefined && change.projectId !== chat.project_id) {
      if ((await unit.db.query("SELECT 1 FROM checkins WHERE chat_id = $1", [chatId])).rowCount !== 0) throw new Refusal(409, "lead_chat", "a project's lead chat stays with its project");
      if (change.projectId !== null) {
        const agent = (await unit.db.query("SELECT machine_id FROM agents WHERE id = $1", [chat.agent_id])).rows[0];
        await projectSeen(unit.db, sight, agent.machine_id, change.projectId);
      }
      await unit.db.query("UPDATE chats SET project_id = $2 WHERE id = $1", [chatId, change.projectId]);
    }
    // Pinning twice keeps the place it has.
    if (change.pinned !== undefined) await unit.db.query("UPDATE chats SET pinned_at = CASE WHEN $2 THEN COALESCE(pinned_at, $3) END WHERE id = $1", [chatId, change.pinned, Date.now()]);
    await unit.db.query("UPDATE chats SET title = $2, status = $3 WHERE id = $1", [chatId, change.title ?? chat.title, change.status ?? chat.status]);
    if (change.status === "archived") {
      await unlinkChat(unit.db, chatId, false);
      await endChatWakeups(unit, chatId, "session_archived");
    }
    await changed(unit, chat);
    if (change.status !== undefined) await settleChat(unit, chatId);
    return chatShown(unit.db, chatId);
  });
}

export async function deleteChat(feed: Feed, store: Store | null, workspaceId: string, userId: string, chatId: string, tell: Tell): Promise<void> {
  await own(feed, workspaceId, userId, async (unit, sight) => {
    const chat = await held(unit.db, sight, chatId);
    ordinary(chat);
    if (chat.status !== "archived") throw new Refusal(409, "chat_active", "archive the chat first");
    const running = await unit.db.query("SELECT id, machine_id FROM runs WHERE chat_id = $1 AND status IN ('claimed', 'waiting_folder', 'running')", [chatId]);
    unit.after(() => {
      for (const run of running.rows) {
        tell.cancel(run.machine_id, run.id);
        tell.notify(run.machine_id);
      }
    });
    freed(unit, workspaceId);
    await discard(unit, store, "chat_id = $1", [chatId]);
    await unlinkChat(unit.db, chatId, true);
    for (const table of ["run_events WHERE run_id IN (SELECT id FROM runs WHERE chat_id = $1)", "runs WHERE chat_id = $1", "drafts WHERE chat_id = $1", "messages WHERE chat_id = $1", "chats WHERE id = $1"]) {
      await unit.db.query(`DELETE FROM ${table}`, [chatId]);
    }
    await unsayChat(unit.db, workspaceId, chatId);
    await unit.emitTo(workspaceId, "chat.deleted", { chatId }, [chat.user_id], {});
    await settleChat(unit, chatId);
  });
}

async function page(db: pg.PoolClient, chatId: string, before: number | null, limit: number, since: string | null = null): Promise<{ messages: Message[]; next: number | null }> {
  // What was said before `/clear`, and the answers to it, are not the agent's to read.
  const { rows } = await db.query(
    "SELECT * FROM messages m WHERE chat_id = $1 AND place IS NOT NULL AND ($2::bigint IS NULL OR place < $2) " +
      "AND ($4::bigint IS NULL OR (ord > $4 AND (run_id IS NULL OR COALESCE((SELECT q.ord FROM messages q JOIN runs r ON r.message_id = q.id WHERE r.id = m.run_id), m.ord) > $4))) ORDER BY place DESC LIMIT $3",
    [chatId, before, limit + 1, since],
  );
  const shown = rows.slice(0, limit);
  return { messages: await messagesOf(db, shown), next: rows.length > limit ? Number(shown.at(-1)?.place) : null };
}

// One from a messenger keeps its `via`, and never was Markdown's source.
const typedPage = <T extends { messages: Message[] }>(held: T): T => ({ ...held, messages: held.messages.map((one) => (one.by === "person" && one.via === undefined ? { ...one, text: asTyped(one.text) } : one)) });

/** For the person, or for the agent of one of the chat's own runs. */
export async function listMessages(pool: pg.Pool, workspaceId: string, actor: Actor, chatId: string, before: number | null, limit: number): Promise<{ messages: Message[]; next: number | null }> {
  if (actor.run !== null && actor.run.chatId !== chatId) throw new Refusal(403, "run_forbidden", "an agent reads its own chat alone");
  return transaction(
    pool,
    async (db) => {
      const sight = await actorSight(db, workspaceId, actor);
      if (actor.run === null) {
        await held(db, sight, chatId);
        const mine = await page(db, chatId, before, limit);
        return readsTyped(actor) ? typedPage(mine) : mine;
      }
      // A group's chat is its machine owner's, and its run is the sender's.
      const chat = (await db.query("SELECT context_from FROM chats WHERE id = $1 AND workspace_id = $2 AND (bot_group OR user_id = $3)", [chatId, workspaceId, sight.userId])).rows[0];
      if (chat === undefined) throw notFound();
      return typedPage(await page(db, chatId, before, limit, chat.context_from));
    },
    reading,
  );
}

export interface Sent {
  text: string;
  fileIds: string[];
  key: string | null;
  quoteId?: string | null;
}

/** A message judged, with what its repeat is compared by. */
function wordsOf(wanted: Sent): { text: string; files: string[]; said: string; key: string | null; quoteId: string | null } {
  const text = clean(wanted.text);
  const files = [...new Set(wanted.fileIds)];
  if ((text.trim() === "" && files.length === 0) || text.length > TEXT_MAX || files.length > FILES_MAX) throw badRequest("a message is 1 to 100000 characters, or files, at most 20");
  const quoteId = wanted.quoteId ?? null;
  const said = JSON.stringify([text, [...files].sort(), ...(quoteId === null ? [] : [quoteId])]);
  return { text, files, said, key: wanted.key, quoteId };
}

export async function sendMessage(feed: Feed, workspaceId: string, userId: string, chatId: string, wanted: Sent, tell: Tell): Promise<{ message: Message; run: Run; waiting: boolean }> {
  const words = wordsOf(wanted);
  return own(feed, workspaceId, userId, async (unit, sight) => sendIn(unit, sight, chatId, words, tell));
}

/** `sendMessage` inside a write already begun, of a text and files already judged. */
export async function sendIn(
  unit: Unit,
  sight: Sight,
  chatId: string,
  wanted: { text: string; files: string[]; said: string; key: string | null; quoteId?: string | null },
  tell: Tell,
): Promise<{ message: Message; run: Run; waiting: boolean }> {
  const { workspaceId, userId } = sight;
  const { text, files, said } = wanted;
  const chat = await held(unit.db, sight, chatId);
  if (wanted.key !== null) {
    const old = (await unit.db.query("SELECT * FROM messages WHERE chat_id = $1 AND key = $2", [chatId, wanted.key])).rows[0];
    if (old !== undefined) {
      if (old.said !== said) throw new Refusal(409, "key_reused", "this key was used for another message");
      const run = (await unit.db.query("SELECT * FROM runs WHERE message_id = $1 ORDER BY ord DESC LIMIT 1", [old.id])).rows[0];
      return { message: await messageOf(unit.db, old.id), run: runOf(run), waiting: old.place === null };
    }
  }
  if (chat.status === "archived") throw new Refusal(409, "chat_archived", "that chat is archived");
  writable(chat);
  const agent = await startable(unit.db, workspaceId, chat.agent_id, userId, chat.builder);
  await leadWritable(unit.db, sight, chat, agent.machineId);
  const quoteId = wanted.quoteId ?? null;
  if (quoteId !== null) {
    const found = await unit.db.query("SELECT 1 FROM messages WHERE id = $1 AND chat_id = $2 AND place IS NOT NULL AND kind IN ('message', 'no_response', 'stopped') AND error IS NULL", [quoteId, chatId]);
    if (found.rowCount === 0) throw new Refusal(409, "quoted_message_unavailable", "that message cannot be quoted");
  }
  const waiting = (await headRun(unit.db, chatId)) !== undefined;
  const id = newId("n");
  const now = Date.now();
  await unit.db.query(
    `INSERT INTO messages (id, place, workspace_id, chat_id, author, kind, text, at, key, said) VALUES ($1, ${waiting ? "NULL" : "nextval('message_place')"}, $2, $3, 'person', 'message', $4, $5, $6, $7)`,
    [id, workspaceId, chatId, text, now, wanted.key, said],
  );
  const attached = await unit.db.query(
    "UPDATE files SET chat_id = $2, message_id = $3 WHERE id = ANY($1) AND workspace_id = $4 AND by_type = 'person' AND by_id = $5 AND task_id IS NULL AND chat_id IS NULL AND NOT kept",
    [files, chatId, id, workspaceId, userId],
  );
  if (attached.rowCount !== files.length) throw new Refusal(409, "file_taken", "only your own files that are not attached elsewhere can be attached");
  if (quoteId !== null) await unit.db.query("UPDATE messages SET quoted_id = $2 WHERE id = $1", [id, quoteId]);
  const run = await queueRun(unit, workspaceId, null, agent, userId, tell.notify, { chatId, messageId: id, cause: "chat" });
  await unit.db.query("UPDATE chats SET last_at = $2 WHERE id = $1", [chatId, now]);
  await announceRun(unit, workspaceId, run);
  await changed(unit, chat);
  await chatSpoken(unit, chatId);
  return { message: await messageOf(unit.db, id), run, waiting };
}

export const queueOf = (pool: pg.Pool, workspaceId: string, userId: string, chatId: string): Promise<object> =>
  read(pool, workspaceId, userId, async (db, sight) => {
  await held(db, sight, chatId);
  const head = await headRun(db, chatId);
  const { rows } = await db.query("SELECT * FROM messages WHERE chat_id = $1 AND place IS NULL AND kind = 'message' AND id IS DISTINCT FROM $2 ORDER BY COALESCE(turn, ord), ord", [chatId, head?.message_id ?? null]);
  const waiting: object[] = [];
  for (const message of await messagesOf(db, rows)) {
    const run = (await db.query("SELECT * FROM runs WHERE message_id = $1 ORDER BY ord DESC LIMIT 1", [message.id])).rows[0];
    waiting.push({ message, run: runOf(run) });
  }
  return { head: head === undefined ? null : { run: runOf(head), message: await messageOf(db, head.message_id) }, waiting };
  });

/** A message not yet taken and not at the head, with its run. */
export async function waitingOne(unit: Unit, chat: pg.QueryResultRow, messageId: string): Promise<{ message: pg.QueryResultRow; run: pg.QueryResultRow }> {
  const message = (await unit.db.query("SELECT * FROM messages WHERE id = $1 AND chat_id = $2 AND place IS NULL AND kind = 'message'", [messageId, chat.id])).rows[0];
  const run = (await unit.db.query("SELECT * FROM runs WHERE message_id = $1 AND status = 'queued'", [messageId])).rows[0];
  const sending = message !== undefined && message.now_run !== null && unit.now() - Number(message.now_at) < NOW_MS;
  if (message === undefined || run === undefined || sending || (await headRun(unit.db, chat.id))?.message_id === messageId) {
  throw new Refusal(409, "not_waiting", "that message is not waiting");
  }
  return { message, run };
}

export async function editWaiting(feed: Feed, workspaceId: string, userId: string, chatId: string, messageId: string, wanted: string): Promise<Message> {
  const text = clean(wanted);
  if (text.length > TEXT_MAX) throw badRequest("a message is at most 100000 characters");
  return own(feed, workspaceId, userId, async (unit, sight) => {
  const chat = await held(unit.db, sight, chatId);
  if (chat.status === "archived") throw new Refusal(409, "chat_archived", "that chat is archived");
  writable(chat);
  await waitingOne(unit, chat, messageId);
  if (text.trim() === "" && (await messageOf(unit.db, messageId)).files.length === 0) throw badRequest("a message is not empty");
  await unit.db.query("UPDATE messages SET text = $2, edited_at = $3 WHERE id = $1", [messageId, text, Date.now()]);
  await changed(unit, chat);
  return messageOf(unit.db, messageId);
  });
}

/** The message leaves the chat; its words and files wait in a draft. */
export async function toDraft(unit: Unit, chat: pg.QueryResultRow, message: pg.QueryResultRow): Promise<void> {
  const id = newId("d");
  await unit.db.query("INSERT INTO drafts (id, workspace_id, chat_id, text, created_at, quoted_id) VALUES ($1, $2, $3, $4, $5, $6)", [id, chat.workspace_id, chat.id, message.text, Date.now(), message.quoted_id]);
  await unit.db.query("UPDATE files SET message_id = $2 WHERE message_id = $1", [message.id, id]);
  await unit.db.query("DELETE FROM messages WHERE id = $1", [message.id]);
}

export async function removeWaiting(feed: Feed, store: Store | null, workspaceId: string, userId: string, chatId: string, messageId: string, keep: boolean): Promise<void> {
  await own(feed, workspaceId, userId, async (unit, sight) => {
  const chat = await held(unit.db, sight, chatId);
  if (keep && chat.status === "archived") throw new Refusal(409, "chat_archived", "that chat is archived");
  if (keep) writable(chat);
  const { message, run } = await waitingOne(unit, chat, messageId);
  if (keep) await toDraft(unit, chat, message);
  else {
    await discard(unit, store, "message_id = $1", [messageId]);
    await unit.db.query("DELETE FROM messages WHERE id = $1", [messageId]);
  }
  const { rows } = await unit.db.query("UPDATE runs SET status = 'cancelled', finished_at = $2 WHERE id = $1 RETURNING *", [run.id, Date.now()]);
  await announceRun(unit, workspaceId, runOf(rows[0]));
  await changed(unit, chat);
  });
}

/** Stops the turn under way; what waits behind it goes on. */
export async function stopRun(unit: Unit, run: pg.QueryResultRow, tell: (machineId: string, runId: string) => void): Promise<Run> {
  if (run.cancelling) return runOf(run);
  const queued = run.status === "queued";
  const { rows } = await unit.db.query(
  queued ? "UPDATE runs SET status = 'cancelled', finished_at = $2, stopped = true WHERE id = $1 RETURNING *" : "UPDATE runs SET cancelling = true, stopped = true WHERE id = $1 AND $2::bigint > 0 RETURNING *",
  [run.id, Date.now()],
  );
  const stopped = runOf(rows[0]);
  await announceRun(unit, run.workspace_id, stopped);
  if (!queued) unit.after(() => tell(stopped.machineId, stopped.id));
  return stopped;
}

export async function stopChat(feed: Feed, workspaceId: string, userId: string, chatId: string, tell: Tell): Promise<Run> {
  return own(feed, workspaceId, userId, async (unit, sight) => {
  await held(unit.db, sight, chatId);
  const head = await headRun(unit.db, chatId);
  if (head === undefined) throw new Refusal(409, "nothing_running", "nothing is running in this chat");
  const run = await stopRun(unit, head, tell.cancel);
  if (head.status === "queued") unit.after(() => tell.notify(run.machineId));
  return run;
  });
}

/** `POST /runs/:r/cancel` of a chat's run is its stop; answers null for a run that is no chat's. */
export async function cancelChatRun(feed: Feed, workspaceId: string, userId: string, runId: string, tell: (machineId: string, runId: string) => void): Promise<Run | null> {
  return own(feed, workspaceId, userId, async (unit, sight) => {
  const run = (await unit.db.query("SELECT * FROM runs WHERE id = $1 AND workspace_id = $2 AND chat_id IS NOT NULL", [runId, workspaceId])).rows[0];
  if (run === undefined) return null;
  // The machine's owner stops a turn of a chat they cannot read.
  const theirs = guest(sight) || (await unit.db.query("SELECT 1 FROM chats WHERE id = $1 AND user_id = $2", [run.chat_id, userId])).rowCount !== 0;
  const owner = !theirs && (await ownsMachine(unit.db, run.agent_id, userId));
  if (!owner) await held(unit.db, sight, run.chat_id);
  if (!["queued", "claimed", "waiting_folder", "running"].includes(run.status)) throw new Refusal(409, "run_finished", "this run has already finished");
  const stopped = await stopRun(unit, run, tell);
  return owner ? unread(stopped) : stopped;
  });
}

export const listDrafts = (pool: pg.Pool, workspaceId: string, userId: string): Promise<{ drafts: object[] }> =>
  read(pool, workspaceId, userId, async (db, sight) => {
  need(sight, "owner", "admin", "member");
  const { rows } = await db.query("SELECT d.* FROM drafts d JOIN chats c ON c.id = d.chat_id WHERE d.workspace_id = $1 AND c.user_id = $2 ORDER BY d.created_at, d.id", [workspaceId, userId]);
  const files = await db.query("SELECT * FROM files WHERE message_id = ANY($1) ORDER BY ord", [rows.map((row) => row.id)]);
  return { drafts: rows.map((row) => ({ id: row.id, chatId: row.chat_id, ...(row.quoted_id === null ? {} : { quoteId: row.quoted_id }), text: row.text, files: files.rows.filter((file) => file.message_id === row.id).map(fileOf) })) };
  });

export async function removeDraft(feed: Feed, store: Store | null, workspaceId: string, userId: string, draftId: string): Promise<void> {
  await own(feed, workspaceId, userId, async (unit, sight) => {
  const draft = (await unit.db.query("SELECT chat_id FROM drafts WHERE id = $1 AND workspace_id = $2", [draftId, workspaceId])).rows[0];
  if (draft === undefined) throw notFound();
  const chat = await held(unit.db, sight, draft.chat_id);
  await discard(unit, store, "message_id = $1", [draftId]);
  await unit.db.query("DELETE FROM drafts WHERE id = $1", [draftId]);
  await changed(unit, chat);
  });
}

export async function markRead(feed: Feed, workspaceId: string, userId: string, chatId: string): Promise<void> {
  await own(feed, workspaceId, userId, async (unit, sight) => {
  const chat = await held(unit.db, sight, chatId);
  const done = await unit.db.query(
    "UPDATE chats c SET read_place = m.top FROM (SELECT COALESCE(max(place), 0) AS top FROM messages WHERE chat_id = $1) m WHERE c.id = $1 AND c.read_place < m.top",
    [chatId],
  );
  if (done.rowCount !== 0) await changed(unit, chat);
  });
}

const enterFeed = (db: pg.PoolClient, messageId: string): Promise<unknown> => db.query("UPDATE messages SET place = nextval('message_place') WHERE id = $1 AND place IS NULL AND kind IN ('message', 'wakeup')", [messageId]);

/** A chat's run has been handed out: its message is in the feed from now. */
export async function chatClaimed(unit: Unit, run: pg.QueryResultRow): Promise<void> {
  await enterFeed(unit.db, run.message_id);
  await changed(unit, (await unit.db.query("SELECT * FROM chats WHERE id = $1", [run.chat_id])).rows[0]);
}

export async function reply(unit: Unit, run: pg.QueryResultRow, kind: string, text: string, error: object | null): Promise<string> {
  const id = newId("n");
  await unit.db.query(
    "INSERT INTO messages (id, place, workspace_id, chat_id, author, kind, text, run_id, error, at) VALUES ($1, nextval('message_place'), $2, $3, 'agent', $4, $5, $6, $7, $8)",
    [id, run.workspace_id, run.chat_id, kind, text, run.id, error === null ? null : JSON.stringify(error), Date.now()],
  );
  return id;
}

/** Writes how a turn ended, in the transaction that ended its run; a retry to come says nothing yet. */
export async function chatEnded(unit: Unit, runId: string): Promise<void> {
  const run = (await unit.db.query("SELECT * FROM runs WHERE id = $1 AND chat_id IS NOT NULL", [runId])).rows[0];
  if (run === undefined || (await unit.db.query("SELECT 1 FROM runs WHERE retry_of = $1", [runId])).rowCount !== 0) return;
  const chat = (await unit.db.query("SELECT * FROM chats WHERE id = $1", [run.chat_id])).rows[0];
  const message = (await unit.db.query("SELECT * FROM messages WHERE id = $1", [run.message_id])).rows[0];
  if (message === undefined) return;
  // Its words went into the turn before; this run of theirs was never handed out.
  if (message.into_run !== null && run.claimed_at === null) return;
  if (message.kind !== "message" && message.kind !== "wakeup") return leadEnded(unit, run, chat, message);
  const files = (await unit.db.query("SELECT id FROM files WHERE run_id IN (SELECT id FROM runs WHERE message_id = $1) AND message_id IS NULL", [message.id])).rows.map((row) => row.id as string);
  if (run.status === "succeeded") {
    await enterFeed(unit.db, message.id);
    const text = masked(run.text ?? "");
    if (message.kind === "wakeup" && files.length === 0 && (text.trim() === "" || run.silent_note !== null)) {
      await unit.db.query("UPDATE messages SET place = NULL WHERE id = $1", [message.id]);
      return changed(unit, chat);
    }
    const id = await reply(unit, run, text.trim() === "" && files.length === 0 ? "no_response" : "message", text, null);
    await unit.db.query("UPDATE files SET message_id = $2 WHERE id = ANY($1)", [files, id]);
    await channelEnded(unit, run, id, text.trim() === "" && files.length === 0 ? "nothing" : "answer");
  } else {
    // What a turn that did not finish had to send is the person's to look at.
    if (files.length > 0) {
      const id = newId("d");
      await unit.db.query("INSERT INTO drafts (id, workspace_id, chat_id, text, created_at) VALUES ($1, $2, $3, '', $4)", [id, run.workspace_id, chat.id, Date.now()]);
      await unit.db.query("UPDATE files SET message_id = $2 WHERE id = ANY($1)", [files, id]);
    }
    if (run.stopped) {
      const worked =
        (run.text ?? "") !== "" ||
        (await unit.db.query("SELECT 1 FROM run_events e JOIN runs r ON r.id = e.run_id WHERE r.message_id = $1 AND e.kind IN ('text', 'tool_call') LIMIT 1", [message.id])).rowCount !== 0;
      // What came from a messenger is never a draft: there is no input of its sender to give it back to.
      if (!worked && message.via === null && message.kind === "message") await toDraft(unit, chat, message);
      else {
        await enterFeed(unit.db, message.id);
        await reply(unit, run, "stopped", "", null);
      }
    } else {
      await enterFeed(unit.db, message.id);
      const archived = (await unit.db.query("SELECT 1 FROM agents WHERE id = $1 AND archived", [run.agent_id])).rowCount !== 0;
      const code = run.error_code ?? (archived ? "agent_archived" : "cancelled");
      await reply(unit, run, "error", "", { code, message: run.error_message ?? "this message will not be answered" });
    }
    await channelEnded(unit, run, null, run.status === "failed" && !run.stopped ? "failed" : "stopped");
  }
  await unit.db.query("UPDATE chats SET last_at = $2 WHERE id = $1", [chat.id, Date.now()]);
  await changed(unit, chat);
}

/** The first message of a chat's run: this message alone, whatever was said before. */
export async function chatPrompt(db: pg.PoolClient, row: pg.QueryResultRow, resume: string | null = null): Promise<string> {
  const message = (await db.query("SELECT kind, text, quoted_id, why, via FROM messages WHERE id = $1", [row.message_id])).rows[0];
  const channel = await channelPrompt(db, row.message_id);
  const group = (await db.query("SELECT bot_group FROM chats WHERE id = $1", [row.chat_id])).rows[0]?.bot_group === true;
  const files = await db.query("SELECT id, name, size FROM files WHERE message_id = $1 ORDER BY ord", [row.message_id]);
  const lines = files.rows.map((file) => `- ${file.name} (${file.size} bytes, id ${file.id})`);
  const guide = group
    ? "People in a group are talking to you. Your final message is your answer to them. Tools: team_chat_history (what was said before), team_chat_file (send a file with the answer) and team_file_get. The team's tasks and documents are closed here."
    : "A person is chatting with you. Your final message is your answer to them. Tools: team_chat_history (what was said before), team_chat_file (send a file with the answer), " +
    "team_file_get, and team_read, team_people, team_comment, team_task_update and team_task_create for the team's tasks.";
  const said = await saidAfterChecks(db, row.chat_id, row.message_id);
  const checked = said === null ? "" : `After a scheduled check you wrote here:\n${said}`;
  const context = await chatContext(db, row, resume);
  const quote = message.quoted_id === null ? "" : await quotedPrompt(db, message.quoted_id);
  // What a failed turn had been passed while it ran goes to its retry too.
  const passed = row.retry_of === null ? [] : (await db.query("SELECT text, via FROM messages WHERE into_run IN (SELECT id FROM runs WHERE message_id = $1) ORDER BY ord", [row.message_id])).rows.map(typedOf);
  const words = message.kind === "wakeup" ? chatWakePrompt(message.why) : [typedOf(message), ...passed].join("\n\n");
  const cut = row.retry_of === null ? "" : await cutOffLine(db, row);
  const open = group || message.kind !== "message" ? "" : stillOpen((await db.query("SELECT id, question FROM messages WHERE chat_id = $1 AND question IS NOT NULL ORDER BY ord DESC", [row.chat_id])).rows, row.agent_id);
  return [row.instructions, ...context, channel ?? "", checked, quote, cut, words, open, lines.length === 0 ? "" : ["Files with this message (team_file_get fetches one by its id):", ...lines].join("\n"), guide].filter((part) => part !== "").join("\n\n");
}

async function quotedPrompt(db: pg.PoolClient, id: string): Promise<string> {
  const found = (await db.query("SELECT author, text, at, via FROM messages WHERE id = $1", [id])).rows[0];
  if (found === undefined) return "The message the person quotes here is no longer available.";
  const text = found.author === "person" ? typedOf(found) : (found.text as string);
  const cut = text.length > 2_000 ? `${text.slice(0, 1_000)}\n[...]\n${text.slice(-1_000)}` : text;
  const files = (await db.query("SELECT name FROM files WHERE message_id = $1 ORDER BY ord", [id])).rows.map((row) => row.name as string);
  const who = found.author === "person" ? "their own" : "your";
  const head = `The person quotes ${who} message of ${new Date(Number(found.at)).toISOString()}${files.length === 0 ? "" : ` (files: ${files.join(", ")})`}:`;
  return clean([head, ...cut.split("\n").map((line) => `> ${line}`)].join("\n"));
}

/** The project of the chat, and for a lead starting a session anew what was last said. */
async function chatContext(db: pg.PoolClient, row: pg.QueryResultRow, resume: string | null): Promise<string[]> {
  const chat = (await db.query("SELECT c.project_id, (SELECT k.project_id FROM checkins k WHERE k.chat_id = c.id) AS lead FROM chats c WHERE c.id = $1", [row.chat_id])).rows[0];
  const parts: string[] = [];
  const project = await toldProject(db, row.workspace_id, (chat?.lead ?? chat?.project_id ?? null) as string | null, [row.started_by, row.owner_id]);
  if (project !== null) parts.push(`This chat is about the project "${project.name}" (id ${project.id}).${project.description === "" ? "" : `\nIts description:\n${project.description}`}`);
  if (chat?.lead != null && resume === null) {
    const { rows } = await db.query("SELECT author, text, via FROM messages WHERE chat_id = $1 AND place IS NOT NULL AND text <> '' AND id <> $2 ORDER BY place DESC LIMIT 12", [row.chat_id, row.message_id]);
    const lines = rows.reverse().map((one) => `${one.author === "person" ? "Person" : "Lead"}: ${(one.author === "person" ? typedOf(one) : String(one.text)).slice(0, 500)}`);
    if (lines.length > 0) parts.push(clean(["The last messages of this chat, before your session:", ...lines].join("\n")));
  }
  return parts;
}
