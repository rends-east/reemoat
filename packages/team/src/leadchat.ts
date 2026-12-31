import type pg from "pg";
import { changed, chatShown, headRun, stopRun } from "./chats.js";
import { endChatWakeups } from "./chatwakeups.js";
import { newChat } from "./checkins.js";
import { mayStart } from "./dispatch.js";
import { type Feed, type Unit, lockWorkspaces } from "./feed.js";
import type { Tell } from "./members.js";
import { badRequest, newId, notFound, Refusal } from "./refusal.js";
import { need, seesProject, sightOf, type Sight } from "./sight.js";
import { own, read } from "./asmember.js";

type Row = pg.QueryResultRow;

const unavailable = (message: string): Refusal => new Refusal(409, "chat_unavailable", message);
const forbidden = (): Refusal => new Refusal(403, "chat_forbidden", "this project's lead chat is somebody else's");

const projectRow = async (db: pg.PoolClient, projectId: string): Promise<Row | undefined> => (await db.query("SELECT * FROM projects WHERE id = $1", [projectId])).rows[0];
const leadOf = (project: Row): string | null => (project.lead_type === "agent" ? (project.lead_id as string) : null);
const recordOf = async (db: pg.PoolClient, projectId: string): Promise<Row | undefined> => (await db.query("SELECT * FROM checkins WHERE project_id = $1", [projectId])).rows[0];
const sees = (sight: Sight, project: Row): boolean => seesProject(sight, { id: project.id, access: project.access });

async function bothSee(db: pg.PoolClient, workspaceId: string, people: string[], project: Row): Promise<boolean> {
  for (const person of people) {
    const sight = await sightOf(db, workspaceId, person);
    if (sight === null || !sees(sight, project)) return false;
  }
  return true;
}

async function leadProject(db: pg.PoolClient, chatId: string): Promise<Row | undefined> {
  return (await db.query("SELECT p.* FROM checkins k JOIN projects p ON p.id = k.project_id WHERE k.chat_id = $1", [chatId])).rows[0];
}

export async function leadWritable(db: pg.PoolClient, sight: Sight, chat: Row, machineId: string): Promise<void> {
  const project = await leadProject(db, chat.id);
  if (project === undefined) return;
  if (project.archived || leadOf(project) !== chat.agent_id) throw unavailable("this project is archived or no longer led by this agent");
  const owner = (await db.query("SELECT owner_id FROM machines WHERE id = $1", [machineId])).rows[0].owner_id as string;
  if (!(await bothSee(db, sight.workspaceId, [sight.userId, owner], project))) throw new Refusal(403, "forbidden", "this project is closed to you or to the agent's owner");
}

export async function leadBarred(db: pg.PoolClient, run: Row): Promise<{ code: string; message: string } | null> {
  if (run.lead_project !== null) return null;
  const project = await leadProject(db, run.chat_id);
  if (project === undefined) return null;
  if (project.archived || leadOf(project) !== run.agent_id) return { code: "chat_unavailable", message: "this project is archived or no longer led by this agent" };
  if (!(await bothSee(db, run.workspace_id, [run.started_by, run.owner_id], project))) return { code: "project_access_revoked", message: "somebody behind this run no longer sees its project" };
  return null;
}

async function entered(db: pg.PoolClient, sight: Sight, projectId: string): Promise<Row> {
  need(sight, "owner", "admin", "member");
  const project = await projectRow(db, projectId);
  if (project === undefined || project.workspace_id !== sight.workspaceId || !sees(sight, project)) throw notFound();
  return project;
}

const chatOf = async (db: pg.PoolClient, record: Row | undefined): Promise<Row | undefined> =>
  (record?.chat_id ?? null) === null ? undefined : (await db.query("SELECT * FROM chats WHERE id = $1", [record!.chat_id])).rows[0];

export const readLeadChat = (pool: pg.Pool, workspaceId: string, userId: string, projectId: string): Promise<object> =>
  read(pool, workspaceId, userId, async (db, sight) => {
    const project = await entered(db, sight, projectId);
    const chat = await chatOf(db, await recordOf(db, projectId));
    const lead = leadOf(project);
    const shown = chat?.user_id === userId && (lead === null || chat?.agent_id === lead);
    return { agentId: lead, ownerId: chat?.user_id ?? null, chat: shown ? await chatShown(db, chat!.id) : null };
  });

export async function openLeadChat(feed: Feed, workspaceId: string, userId: string, projectId: string): Promise<object> {
  return own(feed, workspaceId, userId, async (unit, sight) => {
    const project = await entered(unit.db, sight, projectId);
    const lead = leadOf(project);
    if (lead === null) throw badRequest("this project has no lead agent");
    if (project.archived) throw unavailable("this project is archived");
    const may = await mayStart(unit.db, workspaceId, lead, userId, projectId);
    if ("reason" in may) throw new Refusal(403, may.reason, "that agent cannot be started");
    const owner = (await unit.db.query("SELECT owner_id FROM machines WHERE id = $1", [may.agent.machineId])).rows[0].owner_id as string;
    if (!(await bothSee(unit.db, workspaceId, [owner], project))) throw new Refusal(403, "forbidden", "the agent's owner does not see this project");
    const record = await recordOf(unit.db, projectId);
    const chat = await chatOf(unit.db, record);
    if (chat !== undefined && chat.user_id !== userId) throw forbidden();
    let chatId = chat?.agent_id === lead ? (chat?.id as string) : undefined;
    if (chatId === undefined) {
      chatId = await newChat(unit, workspaceId, userId, lead, project.name);
      await unit.db.query("INSERT INTO checkins (project_id, workspace_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [projectId, workspaceId]);
      if (record?.user_id != null && record.user_id !== userId) await unit.db.query("UPDATE checkins SET enabled = false, pause_reason = NULL, next_at = NULL, instructions = '', summary = NULL WHERE project_id = $1", [projectId]);
      else if (chat !== undefined) await forgetCheckin(unit, projectId);
      await unit.db.query("UPDATE checkins SET chat_id = $2, user_id = $3, agent_id = $4 WHERE project_id = $1", [projectId, chatId, userId, lead]);
    } else {
      await unit.db.query("UPDATE chats SET status = 'active' WHERE id = $1", [chatId]);
      await changed(unit, chat!);
    }
    return chatShown(unit.db, chatId);
  });
}

async function notice(unit: Unit, chat: Row, text: string): Promise<void> {
  await unit.db.query("INSERT INTO messages (id, place, workspace_id, chat_id, author, kind, text, at) VALUES ($1, nextval('message_place'), $2, $3, 'agent', 'project_notice', $4, $5)", [newId("n"), chat.workspace_id, chat.id, text, Date.now()]);
}

async function stopAll(unit: Unit, chatId: string, tell: Tell, finish: boolean): Promise<void> {
  const live = finish ? "('queued')" : "('queued', 'claimed', 'waiting_folder', 'running')";
  const { rows } = await unit.db.query(`SELECT * FROM runs WHERE chat_id = $1 AND status IN ${live}`, [chatId]);
  for (const run of rows) await stopRun(unit, run, tell.cancel);
}

export async function endLead(unit: Unit, projectId: string, tell: Tell, finish = false): Promise<void> {
  const chat = await chatOf(unit.db, await recordOf(unit.db, projectId));
  if (chat === undefined) return;
  await unit.db.query("UPDATE chats SET status = 'archived' WHERE id = $1", [chat.id]);
  await endChatWakeups(unit, chat.id, "lead_removed");
  await stopAll(unit, chat.id, tell, finish);
  await unit.db.query("UPDATE checkins SET agent_id = NULL, next_at = NULL WHERE project_id = $1", [projectId]);
  await changed(unit, chat);
}

async function forgetCheckin(unit: Unit, projectId: string): Promise<void> {
  await unit.db.query("UPDATE checkins SET enabled = false, pause_reason = NULL, next_at = NULL, summary = NULL, ok_mark = NULL, last_message = NULL, last_outcome = NULL, last_note = NULL WHERE project_id = $1", [projectId]);
}

export async function followLead(feed: Feed, workspaceId: string, projectId: string, tell: Tell): Promise<void> {
  await feed.write(async (unit) => {
    await lockWorkspaces(unit.db, [workspaceId]);
    const record = await recordOf(unit.db, projectId);
    const chat = await chatOf(unit.db, record);
    const project = await projectRow(unit.db, projectId);
    if (chat === undefined || project === undefined) return;
    const lead = leadOf(project);
    if (lead === record!.agent_id) return;
    if (lead === null) return endLead(unit, projectId, tell, true);
    if (lead === chat.agent_id) {
      await unit.db.query("UPDATE chats SET status = 'active' WHERE id = $1", [chat.id]);
      await unit.db.query("UPDATE checkins SET agent_id = $2 WHERE project_id = $1", [projectId, lead]);
      return changed(unit, chat);
    }
    if (chat.status === "archived" && record!.agent_id === null) return forgetCheckin(unit, projectId);
    await endLead(unit, projectId, tell, true);
    await forgetCheckin(unit, projectId);
  });
}

export async function compactLeadChat(feed: Feed, workspaceId: string, userId: string, projectId: string): Promise<{ compacted: boolean; summary: boolean }> {
  return own(feed, workspaceId, userId, async (unit, sight) => {
    const project = await entered(unit.db, sight, projectId);
    const chat = await chatOf(unit.db, await recordOf(unit.db, projectId));
    if (chat === undefined || chat.user_id !== userId) throw forbidden();
    if (chat.status === "archived" || leadOf(project) !== chat.agent_id) throw unavailable("there is no lead to talk to");
    if ((await headRun(unit.db, chat.id)) !== undefined) throw new Refusal(409, "chat_busy", "the agent is busy in this chat");
    const top = (await unit.db.query("SELECT max(ord) AS ord FROM messages WHERE chat_id = $1 AND kind <> 'project_notice'", [chat.id])).rows[0].ord;
    if (top === null || (chat.session_from !== null && Number(chat.session_from) >= Number(top))) return { compacted: false, summary: false };
    await unit.db.query("UPDATE chats SET session_from = $2 WHERE id = $1", [chat.id, top]);
    await notice(unit, chat, "The history was compacted.");
    await changed(unit, chat);
    return { compacted: true, summary: false };
  });
}
