import type pg from "pg";
import type { Feed } from "../feed.js";
import type { Tell } from "../members.js";
import type { Store } from "../store.js";
import type { Vault } from "../secrets.js";
import { ADAPTERS } from "./registry.js";
import { Fault, type Adapter, type Address, type Bot, type Past } from "./types.js";

export interface MessengerHooks {
  api?: string;
  hosts?: string[];
  backoffMs?: number;
}

export interface Context {
  pool: pg.Pool;
  feed: Feed;
  tell: Tell;
  online(machineId: string): boolean;
  store: Store | null;
  vault: Vault;
  publicUrl: string | null;
  hooks: Record<string, MessengerHooks>;
  onWarning: (message: string) => void;
  said: Map<string, number>;
  recent: Map<string, (Past & { id: string; seq?: string })[]>;
  poke(): void;
}

export const talkKey = (botId: string, conversation: string, thread: string | null): string => `${botId}\n${conversation}\n${thread ?? ""}`;

export const SAY_MS = 2_500;

export function botOf(ctx: Context, row: pg.QueryResultRow, ready: () => void = () => {}): { bot: Bot; adapter: Adapter } | null {
  const adapter = ADAPTERS.get(row.kind);
  if (adapter === undefined || row.secrets === null || !ctx.vault.keyed) return null;
  let keys: Record<string, string>;
  try {
    keys = ctx.vault.open(row.workspace_id, row.id, "bot", row.secrets) as Record<string, string>;
  } catch {
    return null;
  }
  const bot: Bot = {
    id: row.id,
    botKey: row.bot_key,
    name: row.name,
    handle: row.handle,
    keys,
    api: ctx.hooks[row.kind]?.api ?? null,
    cursor: row.cursor,
    save: async (cursor) => {
      bot.cursor = cursor;
      await ctx.pool.query("UPDATE bots SET cursor = $2 WHERE id = $1 AND generation = $3 AND status = 'active'", [row.id, cursor, row.generation]);
    },
    ready,
  };
  return { bot, adapter };
}

export function redact(text: string, adapter: Adapter, keys: Record<string, string>): string {
  return adapter.secret.reduce((read, key) => ((keys[key] ?? "").length < 6 ? read : read.replaceAll(keys[key] as string, "[secret removed]")), text);
}

export const within = <T>(work: Promise<T>, ms: number): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("late")), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });

export async function say(ctx: Context, row: pg.QueryResultRow, to: Address, text: string): Promise<boolean> {
  const opened = botOf(ctx, row);
  if (opened === null) return false;
  try {
    await within(opened.adapter.send(opened.bot, to, { text }), SAY_MS);
    return true;
  } catch {
    return false;
  }
}

export function unread(error: unknown): string {
  const code = error instanceof Fault ? error.code : null;
  if (code === "refused") return "the bot has no right to read them, or they are deleted";
  if (code === "keys_rejected") return "the messenger rejected the bot's keys";
  return "a passing failure of the messenger";
}

export function seldom(ctx: Context, key: string, ms: number): boolean {
  const now = ctx.feed.now();
  if (now - (ctx.said.get(key) ?? -Infinity) < ms) return false;
  if (ctx.said.size > 10_000) ctx.said.clear();
  ctx.said.set(key, now);
  return true;
}
