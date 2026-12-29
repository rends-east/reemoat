/** What the stand-in knows of chats besides turns: pins, search, wake-ups and quick actions. */
import { ApiError } from "../../http";
import type { ChatApi } from "./api";
import type { Chat, ChatMessage, ChatWakeBody, ChatWakeup, QuickAction } from "./model";

export interface DemoExtraDeps {
  me: string;
  now: number;
  chats(): { chat: Chat; messages: ChatMessage[] }[];
  find(c: string): { chat: Chat; messages: ChatMessage[] };
  changed(chatId: string): void;
  id(prefix: string): string;
  comment?(taskId: string, text: string): Promise<void>;
  send(c: string, text: string): Promise<unknown>;
  agentName?(id: string): string | undefined;
}

type Extra = Pick<ChatApi, "pins" | "pin" | "pinnedAgents" | "pinAgent" | "search" | "wakeups" | "createWakeup" | "changeWakeup" | "wakeupAct" | "quickActions" | "createQuick" | "changeQuick" | "removeQuick" | "quickInChat" | "quickOnTask">;

const HOUR = 3_600_000;
const AGENTS_MAX = 5;
const PER_CHAT = 10;

export function demoExtra(deps: DemoExtraDeps): Extra {
  const copy = <T>(value: T): T => structuredClone(value);
  let pinned: string[] = ["g_builder"];
  const wake = (one: Partial<ChatWakeup> & Pick<ChatWakeup, "id" | "chatId" | "kind" | "title" | "instruction">): ChatWakeup => ({
    agentId: "g_builder", createdBy: deps.me, byAgent: false, nextAt: null, seconds: null, cron: null, timezone: null, condition: null, deadline: null,
    state: "active", reason: null, note: null, createdAt: deps.now - HOUR, endedAt: null, ...one,
  });
  let wakeups: ChatWakeup[] = [
    wake({ id: "k_ci", chatId: "h_release", kind: "check", title: "Watch the nightly build", instruction: "Say if the nightly build goes red.", seconds: 3_600, nextAt: deps.now + HOUR / 2, deadline: deps.now + 20 * HOUR, byAgent: true }),
    wake({ id: "k_notes", chatId: "h_release", kind: "at", title: "Draft the notes", instruction: "Draft the release notes again from the latest commits.", state: "cancelled", reason: "person", endedAt: deps.now - 60_000 }),
  ];
  let actions: QuickAction[] = [
    { id: "q_status", ownerId: deps.me, visibility: "public", title: "Where are we", description: "", text: "Say where this stands, what is left and what blocks it.", target: null, status: "active", position: 1, uses: 12, usedAt: deps.now - 2 * HOUR },
    { id: "q_tests", ownerId: deps.me, visibility: "public", title: "Run the checks", description: "", text: "Run the checks and tell me what fails.", target: { type: "agent", id: "g_builder" }, status: "active", position: 2, uses: 3, usedAt: deps.now - 26 * HOUR },
    { id: "q_short", ownerId: deps.me, visibility: "private", title: "Shorter", description: "", text: "Say that again in three lines.", target: null, status: "active", position: 3, uses: 0, usedAt: null },
  ];
  const message = (c: string, m: string): ChatMessage => {
    const found = deps.find(c).messages.find((one) => one.id === m);
    if (found === undefined) throw new ApiError(404, "not_found", "There is no such message");
    return found;
  };
  const action = (q: string): QuickAction => {
    const found = actions.find((one) => one.id === q);
    if (found === undefined) throw new ApiError(404, "not_found", "There is no such quick action");
    return found;
  };
  const rule = (c: string, k: string): ChatWakeup => {
    const found = wakeups.find((one) => one.id === k && one.chatId === c);
    if (found === undefined) throw new ApiError(404, "not_found", "There is no such wake-up");
    return found;
  };
  const timed = (body: ChatWakeBody): Pick<ChatWakeup, "kind" | "nextAt" | "seconds" | "cron" | "timezone" | "condition" | "deadline"> => {
    const now = Date.now();
    const deadline = body.deadline?.at ?? now + (body.deadline?.seconds ?? 86_400) * 1_000;
    const none = { seconds: null, cron: null, timezone: null, condition: null, deadline: null };
    if (body.at !== undefined || body.inSeconds !== undefined) return { ...none, kind: "at", nextAt: body.at ?? now + body.inSeconds! * 1_000 };
    if (body.condition !== undefined) return { ...none, kind: "condition", nextAt: now, condition: body.condition, deadline };
    return { ...none, kind: "check", nextAt: now + (body.everySeconds ?? 3_600) * 1_000, seconds: body.everySeconds ?? null, cron: body.cron ?? null, timezone: body.timezone ?? null, deadline };
  };

  return {
    pins: async (_w, c) => copy(deps.find(c).messages.filter((one) => one.pinnedAt !== undefined).sort((a, b) => b.pinnedAt! - a.pinnedAt!)),
    pin: async (_w, c, m, on) => {
      const one = message(c, m);
      if (on) one.pinnedAt ??= Date.now();
      else delete one.pinnedAt;
      deps.changed(c);
    },
    pinnedAgents: async () => [...pinned],
    pinAgent: async (_w, a, on) => {
      if (on && !pinned.includes(a) && pinned.length >= AGENTS_MAX) throw new ApiError(400, "too_many_pins", "at most 5 agents are pinned");
      pinned = on ? [...new Set([...pinned, a])] : pinned.filter((one) => one !== a);
      return [...pinned];
    },
    search: async (_w, q, offset) => {
      const words = q.toLowerCase().split(/\s+/).filter((one) => one !== "");
      const all = (text: string): boolean => words.every((word) => text.toLowerCase().includes(word));
      const hits = deps.chats().flatMap(({ chat, messages }) => [
        ...(all(chat.title) ? [{ chatId: chat.id, title: chat.title, messageId: null, at: chat.lastAt, excerpt: null }] : []),
        ...messages.filter((one) => one.kind === "message" && all(one.text)).map((one) => ({ chatId: chat.id, title: chat.title, messageId: one.id, at: one.at, excerpt: one.text.replace(/\s+/g, " ").slice(0, 200) })),
      ]);
      hits.sort((a, b) => Number(b.messageId === null) - Number(a.messageId === null) || b.at - a.at);
      return { hits: hits.slice(offset, offset + 20), more: hits.length > offset + 20 };
    },
    wakeups: async (_w, c) => copy(wakeups.filter((one) => one.chatId === c)),
    createWakeup: async (_w, c, body) => {
      const { chat } = deps.find(c);
      if (wakeups.filter((one) => one.chatId === c && one.state === "active").length >= PER_CHAT) throw new ApiError(400, "chat_wakeup_limit", "at most 10 wake-ups in a chat");
      wakeups.unshift(wake({ id: deps.id("k"), chatId: c, agentId: chat.agentId, title: body.title ?? body.instruction.slice(0, 120), instruction: body.instruction, createdAt: Date.now(), ...timed(body) }));
      deps.changed(c);
    },
    changeWakeup: async (_w, c, k, body) => {
      const one = rule(c, k);
      if (one.state !== "active") throw new ApiError(409, "wakeup_over", "this wake-up is over");
      const { instruction, title } = body;
      const retimed = [body.at, body.inSeconds, body.everySeconds, body.cron, body.condition].some((each) => each !== undefined);
      Object.assign(one, { instruction, title: title ?? one.title }, retimed ? timed(body) : {});
      deps.changed(c);
    },
    wakeupAct: async (_w, c, k, act) => {
      const one = rule(c, k);
      if (act === "restore") {
        if (one.state !== "cancelled" || one.reason !== "person") throw new ApiError(409, "not_restorable", "this wake-up can no longer be brought back");
        Object.assign(one, { state: "active", reason: null, endedAt: null, nextAt: Date.now() + (one.seconds ?? 0) * 1_000 });
      } else if (one.state !== "active") {
        if (act === "fire") throw new ApiError(409, "wakeup_over", "this wake-up is over");
      } else {
        Object.assign(one, { state: act === "fire" ? "fired" : "cancelled", reason: act === "fire" ? "pressed" : "person", endedAt: Date.now(), nextAt: null });
        if (act === "fire") {
          const { chat, messages } = deps.find(c);
          messages.push({ id: deps.id("m"), chatId: chat.id, by: "person", kind: "wakeup", text: "", files: [], runId: null, at: Date.now(), editedAt: null, wakeup: { id: one.id, title: one.title } });
        }
      }
      deps.changed(c);
    },
    quickActions: async () => copy([...actions].sort((a, b) => a.position - b.position)),
    createQuick: async (_w, body) => {
      if (actions.filter((one) => one.status === "active").length >= 30) throw new ApiError(409, "too_many_actions", "a workspace has at most 30 active quick actions");
      actions.push({
        id: deps.id("q"), ownerId: deps.me, visibility: body.visibility ?? "public", title: body.title!, description: "", text: body.text!,
        target: body.target ?? null, status: "active", position: Math.max(0, ...actions.map((one) => one.position)) + 1, uses: 0, usedAt: null,
      });
    },
    changeQuick: async (_w, q, body) => void Object.assign(action(q), body),
    removeQuick: async (_w, q) => {
      action(q);
      actions = actions.filter((one) => one.id !== q);
    },
    quickInChat: async (_w, c, q) => {
      const one = action(q);
      const { target } = one;
      if (target !== null && (target.type !== "agent" || target.id !== deps.find(c).chat.agentId)) throw new ApiError(409, "other_target", "this action calls somebody else than the agent of this chat");
      await deps.send(c, one.text);
      Object.assign(one, { uses: one.uses + 1, usedAt: Date.now() });
    },
    quickOnTask: async (_w, t, q) => {
      const one = action(q);
      const { text, target } = one;
      Object.assign(one, { uses: one.uses + 1, usedAt: Date.now() });
      await deps.comment?.(t, target === null ? text : `[@${deps.agentName?.(target.id) ?? "agent"}](mention://${target.type}/${target.id}) ${text}`);
    },
  };
}
