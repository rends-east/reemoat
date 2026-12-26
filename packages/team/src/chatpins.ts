import type pg from "pg";
import { admits } from "./access.js";
import { changed, held, messageOf, own, read, type Message } from "./chats.js";
import type { Feed } from "./feed.js";
import { badRequest, clean, notFound, Refusal } from "./refusal.js";
import { guest, need } from "./sight.js";

/** Pins of messages and of agents, and a person's search of their own chats. */

const AGENTS_MAX = 5;
const SEARCH_MS = 8_000;
const EXCERPT = 200;

export async function pinMessage(feed: Feed, workspaceId: string, userId: string, chatId: string, messageId: string, pinned: boolean): Promise<Message> {
  return own(feed, workspaceId, userId, async (unit, sight) => {
    const chat = await held(unit.db, sight, chatId);
    const done = await unit.db.query("UPDATE messages SET pinned_at = CASE WHEN $3 THEN COALESCE(pinned_at, $4) END WHERE id = $1 AND chat_id = $2 AND place IS NOT NULL", [messageId, chatId, pinned, Date.now()]);
    if (done.rowCount === 0) throw notFound();
    await changed(unit, chat);
    return messageOf(unit.db, messageId);
  });
}

export const pinnedMessages = (pool: pg.Pool, workspaceId: string, userId: string, chatId: string): Promise<{ messages: Message[] }> =>
  read(pool, workspaceId, userId, async (db, sight) => {
    await held(db, sight, chatId);
    const { rows } = await db.query("SELECT id FROM messages WHERE chat_id = $1 AND pinned_at IS NOT NULL ORDER BY pinned_at DESC, ord DESC LIMIT 100", [chatId]);
    const messages: Message[] = [];
    for (const row of rows) messages.push(await messageOf(db, row.id));
    return { messages };
  });

async function agentsOf(db: pg.PoolClient, workspaceId: string, userId: string): Promise<string[]> {
  const { rows } = await db.query(
    "SELECT p.agent_id, a.access_mode, a.access_targets, h.owner_id FROM pinned_agents p JOIN agents a ON a.id = p.agent_id JOIN machines h ON h.id = a.machine_id " +
      "WHERE p.workspace_id = $1 AND p.user_id = $2 AND NOT a.archived ORDER BY p.at, p.agent_id",
    [workspaceId, userId],
  );
  // One whose access went keeps its place and is not shown.
  return rows.filter((row) => admits({ ownerId: row.owner_id, mode: row.access_mode, targets: row.access_targets }, userId)).map((row) => row.agent_id as string);
}

export const pinnedAgents = (pool: pg.Pool, workspaceId: string, userId: string): Promise<{ agentIds: string[] }> =>
  read(pool, workspaceId, userId, async (db, sight) => {
    need(sight, "owner", "admin", "member");
    return { agentIds: await agentsOf(db, workspaceId, userId) };
  });

export async function pinAgent(feed: Feed, workspaceId: string, userId: string, agentId: string, pinned: boolean): Promise<{ agentIds: string[] }> {
  return own(feed, workspaceId, userId, async (unit, sight) => {
    need(sight, "owner", "admin", "member");
    if (pinned) {
      const agent = (await unit.db.query("SELECT a.access_mode, a.access_targets, h.owner_id FROM agents a JOIN machines h ON h.id = a.machine_id WHERE a.id = $1 AND a.workspace_id = $2", [agentId, workspaceId])).rows[0];
      if (agent === undefined || !admits({ ownerId: agent.owner_id, mode: agent.access_mode, targets: agent.access_targets }, userId)) throw notFound();
      const { rows } = await unit.db.query("SELECT agent_id FROM pinned_agents WHERE workspace_id = $1 AND user_id = $2", [workspaceId, userId]);
      if (!rows.some((row) => row.agent_id === agentId)) {
        if (rows.length >= AGENTS_MAX) throw new Refusal(400, "too_many_pins", `at most ${AGENTS_MAX} agents are pinned`);
        await unit.db.query("INSERT INTO pinned_agents (workspace_id, user_id, agent_id, at) VALUES ($1, $2, $3, $4)", [workspaceId, userId, agentId, Date.now()]);
      }
    } else await unit.db.query("DELETE FROM pinned_agents WHERE workspace_id = $1 AND user_id = $2 AND agent_id = $3", [workspaceId, userId, agentId]);
    return { agentIds: await agentsOf(unit.db, workspaceId, userId) };
  });
}

export interface ChatHit {
  chatId: string;
  title: string;
  messageId: string | null;
  at: number;
  excerpt: string | null;
}

const literal = (text: string): string => text.replace(/[\\%_]/g, "\\$&");

/** Every word must be in the title or in one message; newest first. */
export async function searchChats(pool: pg.Pool, workspaceId: string, userId: string, q: string, limit: number, offset: number): Promise<{ hits: ChatHit[]; more: boolean }> {
  const words = [...new Set(clean(q).split(/\s+/).filter((word) => word !== ""))];
  if (words.length === 0 || q.length > 200) throw badRequest("q is 1 to 200 characters");
  try {
    return await read(pool, workspaceId, userId, async (db, sight) => {
      if (guest(sight)) throw new Refusal(403, "forbidden", "a guest has no chats");
      await db.query(`SET LOCAL statement_timeout = ${SEARCH_MS}`);
      const all = words.map((word) => `%${literal(word)}%`);
      const { rows } = await db.query(
        "SELECT * FROM (SELECT c.id AS chat_id, c.title, m.id AS message_id, m.at, m.text FROM messages m JOIN chats c ON c.id = m.chat_id " +
          "WHERE c.workspace_id = $1 AND c.user_id = $2 AND m.place IS NOT NULL AND m.kind = 'message' AND m.text ILIKE ALL($3) " +
          "UNION ALL SELECT c.id, c.title, NULL, c.last_at, NULL FROM chats c WHERE c.workspace_id = $1 AND c.user_id = $2 AND c.title ILIKE ALL($3)) f " +
          "ORDER BY (message_id IS NULL) DESC, at DESC, message_id LIMIT $4 OFFSET $5",
        [workspaceId, userId, all, limit + 1, offset],
      );
      const excerpt = (text: string): string => {
        const flat = text.replace(/\s+/g, " ").trim();
        const at = flat.toLowerCase().indexOf(words[0]!.toLowerCase());
        const from = Math.max(0, at - 60);
        return clean(flat.slice(from, from + EXCERPT));
      };
      const hits = rows.slice(0, limit).map((row): ChatHit => ({ chatId: row.chat_id, title: row.title, messageId: row.message_id, at: Number(row.at), excerpt: row.text === null ? null : excerpt(row.text) }));
      return { hits, more: rows.length > limit };
    });
  } catch (error) {
    if ((error as { code?: unknown }).code === "57014") throw new Refusal(503, "search_too_slow", "that search took too long");
    throw error;
  }
}
