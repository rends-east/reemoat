import type pg from "pg";
import type { Actor } from "./actor.js";
import { transaction } from "./db.js";
import { dropRequestNotices } from "./appdrop.js";
import { changed, headRun } from "./chats.js";
import { linkState } from "./consent.js";
import { chainAfter, mayStart, overChain } from "./dispatch.js";
import { enter, type Feed, type Unit } from "./feed.js";
import type { Tell } from "./members.js";
import { badRequest, clean, newId, notFound, Refusal } from "./refusal.js";
import { announceRun, queueRun } from "./runs.js";
import { guest, requireSight } from "./sight.js";
import { heldTask } from "./tasks.js";
import { systemLine } from "./thread.js";

/** An agent's request that an app be connected: who is asked, and the run that carries on once it is answered. */

const LASTS_MS = 7 * 24 * 60 * 60_000;
const NOTE_MAX = 2_000;
const REASON_MAX = 1_000;

export const RUN_PROJECT =
  "SELECT COALESCE(t.project_id, p.project_id) AS project_id FROM runs r LEFT JOIN tasks t ON t.id = r.task_id LEFT JOIN firings f ON f.id = r.fire_id AND r.task_id IS NULL " +
  "LEFT JOIN autopilots p ON p.id = f.autopilot_id WHERE r.id = $1";

/** The account a run of `initiator` would act through, if it may; a personal one serves another's machine only when allowed. */
export async function usableAccount(db: pg.Pool | pg.PoolClient, at: { serverId: string; scope: string; initiator: string; agentId: string; ownerId: string }): Promise<pg.QueryResultRow | null> {
  const team = at.scope === "team";
  const row = (
    await db.query(
      "SELECT c.*, EXISTS (SELECT 1 FROM app_account_agents g WHERE g.account_id = c.id AND g.agent_id = $4 AND g.owner_id = $5) AS allowed " +
        "FROM app_accounts c WHERE c.server_id = $1 AND c.scope = $2 AND c.user_id IS NOT DISTINCT FROM $3 AND c.state = 'active'",
      [at.serverId, at.scope, team ? null : at.initiator, at.agentId, at.ownerId],
    )
  ).rows[0];
  return row === undefined || (!team && at.ownerId !== at.initiator && !row.allowed) ? null : row;
}

const requestOf = (row: pg.QueryResultRow): object => ({
  id: row.id,
  serverId: row.server_id,
  agentId: row.agent_id,
  taskId: row.task_id,
  chatId: row.chat_id,
  scope: row.scope,
  note: row.note,
  state: row.state,
  createdAt: Number(row.created_at),
  expiresAt: Number(row.expires_at),
});

async function ask(unit: Unit, request: pg.QueryResultRow, server: string): Promise<void> {
  const { workspace_id: workspaceId, agent_id: agentId } = request;
  const title = (await unit.db.query("SELECT name FROM agents WHERE id = $1", [agentId])).rows[0].name as string;
  const users =
    request.scope === "team"
      ? (await unit.db.query("SELECT user_id FROM members WHERE workspace_id = $1 AND role IN ('owner', 'admin')", [workspaceId])).rows.map((row) => row.user_id as string)
      : [request.initiator as string];
  const now = Date.now();
  const details = JSON.stringify({ title, requestId: request.id, serverId: request.server_id, server, scope: request.scope, ...(request.note ? { note: request.note } : {}) });
  for (const user of users) {
    await unit.db.query(
      "INSERT INTO inbox AS i (workspace_id, task_id, agent_id, user_id, sort_at) VALUES ($1, $2, $2, $3, $4) " +
        "ON CONFLICT (task_id, user_id) DO UPDATE SET unread = true, archived_at = NULL, sort_at = $4, snoozed_until = NULL",
      [workspaceId, agentId, user, now],
    );
    await unit.db.query(
      "INSERT INTO notices (workspace_id, task_id, agent_id, user_id, kind, level, actor_type, actor_id, at, run_id, details) VALUES ($1, $2, $2, $3, 'app_request', 'action_required', 'agent', $2, $4, $5, $6)",
      [workspaceId, agentId, user, now, request.run_id, details],
    );
  }
  if (users.length > 0) await unit.emitTo(workspaceId, "inbox.changed", { taskId: null, agentId }, users, {});
}

export function requestConnection(feed: Feed, workspaceId: string, actor: Actor, wanted: Record<string, unknown>): Promise<object> {
  const run = actor.run;
  if (run === null) throw new Refusal(403, "forbidden", "this is for a run alone");
  const { serverId, note = "" } = wanted;
  if (typeof serverId !== "string" || !/^\w{1,100}$/.test(serverId)) throw badRequest("serverId is the app's id");
  if (typeof note !== "string" || note.length > NOTE_MAX) throw badRequest(`note must be at most ${NOTE_MAX} characters`);
  return feed.write(async (unit) => {
    await enter(unit, workspaceId, actor.userId);
    const link = (
      await unit.db.query(
        "SELECT l.*, s.content, s.name FROM agent_servers l JOIN servers s ON s.id = l.server_id WHERE l.agent_id = $1 AND l.server_id = $2 AND s.workspace_id = $3 AND s.kind = 'app'",
        [run.agentId, serverId, workspaceId],
      )
    ).rows[0];
    if (link === undefined || linkState(link, run.ownerId) !== "active") throw notFound();
    const old = (await unit.db.query("SELECT * FROM app_requests WHERE run_id = $1 AND server_id = $2", [run.id, serverId])).rows[0];
    if (old !== undefined) return requestOf(old);
    const scope = (link.scope as string | null) ?? "personal";
    if ((await usableAccount(unit.db, { serverId, scope, initiator: actor.userId, agentId: run.agentId, ownerId: run.ownerId })) !== null) {
      throw new Refusal(409, "already_connected", "that app is connected: call its tools");
    }
    const now = unit.now();
    const { rows } = await unit.db.query(
      "INSERT INTO app_requests (id, workspace_id, server_id, run_id, agent_id, task_id, chat_id, initiator, scope, note, created_at, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *",
      [newId("areq"), workspaceId, serverId, run.id, run.agentId, run.taskId, run.chatId, actor.userId, scope, clean(note), now, now + LASTS_MS],
    );
    await ask(unit, rows[0], link.name);
    return requestOf(rows[0]);
  });
}

/** What the run that carries on is told of the answer. */
function words(request: pg.QueryResultRow, server: string, approved: boolean): string {
  if (approved) return `The app "${server}" is connected now: carry on with what needed it.`;
  return `Connecting the app "${server}" was turned down.${request.reason === "" ? "" : ` The reason given: ${request.reason}`} Carry on without it.`;
}

const CLOSED = {
  expired: ["connect_expired", (app: string) => `The request to connect the app "${app}" lapsed unanswered.`],
  cancelled: ["connect_cancelled", (app: string) => `The request to connect the app "${app}" was closed: whoever asked may no longer start this agent.`],
} as const;

/** Says on the task that a request ended with nobody answering it. */
export async function closedLines(unit: Unit, requestIds: string[], why: keyof typeof CLOSED): Promise<void> {
  if (requestIds.length === 0) return;
  const { rows } = await unit.db.query(
    "SELECT q.id, q.workspace_id, q.server_id, q.task_id, s.name FROM app_requests q JOIN servers s ON s.id = q.server_id JOIN tasks t ON t.id = q.task_id WHERE q.id = ANY($1) ORDER BY q.created_at, q.id",
    [requestIds],
  );
  const [code, text] = CLOSED[why];
  for (const row of rows) await systemLine(unit, row.workspace_id, row.task_id, null, text(row.name), { code, detail: { requestId: row.id, serverId: row.server_id } });
}

/** A task's requests, answered ones too, for whoever sees the task. */
export function taskRequests(pool: pg.Pool, workspaceId: string, userId: string, taskId: string): Promise<{ requests: object[] }> {
  return transaction(
    pool,
    async (db) => {
      await heldTask(db, await requireSight(db, workspaceId, userId), taskId);
      const { rows } = await db.query(
        "SELECT q.*, s.name FROM app_requests q JOIN servers s ON s.id = q.server_id WHERE q.workspace_id = $1 AND q.task_id = $2 ORDER BY q.created_at, q.id",
        [workspaceId, taskId],
      );
      return { requests: rows.map((row) => ({ ...requestOf(row), server: row.name, initiator: row.initiator, reason: row.reason })) };
    },
    "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
  );
}

/** A new run of the agent on the request's task or chat, in the initiator's name; none for another kind of run. */
async function carryOn(unit: Unit, request: pg.QueryResultRow, text: string, tell: Tell): Promise<string | null> {
  const { workspace_id: workspaceId, agent_id: agentId, initiator, task_id: taskId, chat_id: chatId } = request;
  if (taskId === null && chatId === null) return null;
  const task = taskId === null ? null : (await unit.db.query("SELECT project_id FROM tasks WHERE id = $1 AND workspace_id = $2", [taskId, workspaceId])).rows[0];
  const chat = chatId === null ? null : (await unit.db.query("SELECT * FROM chats WHERE id = $1 AND workspace_id = $2 AND status <> 'archived'", [chatId, workspaceId])).rows[0];
  if (task === undefined || chat === undefined) return null;
  const may = await mayStart(unit.db, workspaceId, agentId, initiator, task?.project_id ?? null);
  const chain = await chainAfter(unit.db, request.run_id);
  if ("reason" in may || (await overChain(unit.db, workspaceId, chain))) return null;
  let messageId: string | undefined;
  if (chat !== null) {
    messageId = newId("n");
    const waiting = (await headRun(unit.db, chatId)) !== undefined;
    await unit.db.query(`INSERT INTO messages (id, place, workspace_id, chat_id, author, kind, text, at) VALUES ($1, ${waiting ? "NULL" : "nextval('message_place')"}, $2, $3, 'person', 'message', $4, $5)`, [
      messageId,
      workspaceId,
      chatId,
      text,
      Date.now(),
    ]);
  }
  const run = await queueRun(unit, workspaceId, taskId, may.agent, initiator, tell.notify, {
    cause: "connected",
    chain,
    ...(messageId === undefined ? {} : { chatId, messageId }),
  });
  await announceRun(unit, workspaceId, run);
  if (chat !== null) {
    await unit.db.query("UPDATE chats SET last_at = $2 WHERE id = $1", [chatId, Date.now()]);
    await changed(unit, chat);
  }
  return run.id;
}

/** Answers pending requests; one new run for each agent on each task or chat. */
export async function resolveRequests(unit: Unit, requests: pg.QueryResultRow[], approved: boolean, reason: string, tell: Tell): Promise<void> {
  const started = new Map<string, string | null>();
  for (const found of requests) {
    const request = { ...found, reason };
    const server = (await unit.db.query("SELECT name FROM servers WHERE id = $1", [found.server_id])).rows[0]?.name ?? "";
    const about = `${found.agent_id} ${found.task_id ?? found.chat_id ?? found.id}`;
    let next = started.get(about);
    if (next === undefined) started.set(about, (next = await carryOn(unit, request, words(request, server, approved), tell)));
    await unit.db.query("UPDATE app_requests SET state = $2, reason = $3, next_run = $4 WHERE id = $1", [found.id, approved ? "approved" : "rejected", reason, next]);
    await dropRequestNotices(unit, found.workspace_id, [found.id]);
  }
}

/** Added to the prompt of a task's run that carries on. */
export async function connectNote(db: pg.PoolClient, runId: string): Promise<string> {
  const { rows } = await db.query("SELECT q.state, q.reason, s.name FROM app_requests q JOIN servers s ON s.id = q.server_id WHERE q.next_run = $1 ORDER BY q.created_at", [runId]);
  return rows.map((row) => words(row, row.name, row.state === "approved")).join("\n");
}

export function rejectRequest(feed: Feed, workspaceId: string, userId: string, requestId: string, reason: unknown, tell: Tell): Promise<object> {
  if (reason !== undefined && (typeof reason !== "string" || reason.length > REASON_MAX)) throw badRequest(`reason must be at most ${REASON_MAX} characters`);
  return feed.write(async (unit) => {
    const sight = await enter(unit, workspaceId, userId);
    if (guest(sight)) throw new Refusal(403, "forbidden", "your role does not allow this");
    const request = (await unit.db.query("SELECT * FROM app_requests WHERE id = $1 AND workspace_id = $2 FOR UPDATE", [requestId, workspaceId])).rows[0];
    if (request === undefined) throw notFound();
    const mine = request.scope === "team" ? sight.role === "owner" || sight.role === "admin" : request.initiator === userId;
    if (!mine) throw new Refusal(403, "forbidden", "this request is not yours to answer");
    if (request.state !== "pending" || Number(request.expires_at) <= unit.now()) throw new Refusal(409, "request_resolved", "that request is no longer waiting");
    await resolveRequests(unit, [request], false, clean((reason as string | undefined) ?? ""), tell);
    return requestOf((await unit.db.query("SELECT * FROM app_requests WHERE id = $1", [requestId])).rows[0]);
  });
}
