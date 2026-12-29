import type { AnswerBody } from "../questions/words";
import { call } from "../api";
import { readFiles } from "../files";
import type { Run } from "../types";
import type { Chat, ChatDraft, ChatMessage, ChatWakeBody, ChatWakeup, LeadView, Queue, QuickAction, QuickBody } from "./model";

export interface ChatApi {
  list(w: string): Promise<Chat[]>;
  /** With a first message the chat and the message are one write, and the same `key` gives the same chat. */
  create(w: string, agentId: string, first?: FirstMessage): Promise<Chat & { sent?: Sent }>;
  get(w: string, c: string): Promise<Chat>;
  patch(w: string, c: string, patch: { title?: string; status?: Chat["status"]; pinned?: boolean; projectId?: string | null }): Promise<Chat>;
  remove(w: string, c: string): Promise<void>;
  messages(w: string, c: string, before: string | null): Promise<{ messages: ChatMessage[]; next: string | null }>;
  send(w: string, c: string, input: { text: string; fileIds?: string[]; key: string; quoteId?: string; now?: boolean }): Promise<{ message: ChatMessage; run: Run; waiting: boolean; passed?: boolean }>;
  queue(w: string, c: string): Promise<Queue>;
  editWaiting(w: string, c: string, m: string, text: string): Promise<ChatMessage>;
  dropWaiting(w: string, c: string, m: string, keep: boolean): Promise<void>;
  stop(w: string, c: string): Promise<Run>;
  drafts(w: string): Promise<ChatDraft[]>;
  dropDraft(w: string, d: string): Promise<void>;
  read(w: string, c: string): Promise<void>;
  answer(w: string, c: string, m: string, body: AnswerBody): Promise<void>;
  dismiss(w: string, c: string, m: string): Promise<void>;
  frontWaiting(w: string, c: string, m: string): Promise<void>;
  sayNow(w: string, c: string, m: string): Promise<{ passed: boolean }>;
  reorder(w: string, c: string, messageIds: string[]): Promise<void>;
  clearQueue(w: string, c: string): Promise<void>;
  retry(w: string, c: string, m: string): Promise<void>;
  pinnedAgents(w: string): Promise<string[]>;
  pinAgent(w: string, a: string, pinned: boolean): Promise<string[]>;
  wakeups(w: string, c: string): Promise<ChatWakeup[]>;
  createWakeup(w: string, c: string, body: ChatWakeBody): Promise<void>;
  changeWakeup(w: string, c: string, k: string, body: ChatWakeBody): Promise<void>;
  wakeupAct(w: string, c: string, k: string, act: "cancel" | "restore" | "fire"): Promise<void>;
  leadChat(w: string, projectId: string): Promise<LeadView>;
  openLeadChat(w: string, projectId: string): Promise<Chat>;
  compact(w: string, projectId: string): Promise<{ compacted: boolean }>;
  quickActions(w: string): Promise<QuickAction[]>;
  createQuick(w: string, body: QuickBody): Promise<void>;
  changeQuick(w: string, q: string, body: QuickBody): Promise<void>;
  removeQuick(w: string, q: string): Promise<void>;
  quickInChat(w: string, c: string, q: string): Promise<void>;
  quickOnTask(w: string, t: string, q: string): Promise<void>;
}

/** What sending answers; a chat made by its first message carries it beside its own fields. */
export type Sent = { message: ChatMessage; run: Run; waiting: boolean };

export interface FirstMessage {
  text?: string;
  fileIds?: string[];
  key?: string;
  quoteId?: string;
  projectId?: string;
}

const filed = <T extends { files?: unknown }>(one: T): T => ({ ...one, files: readFiles(one.files) });

export function realChat(): ChatApi {
  const at = (w: string, rest = ""): string => `/workspaces/${encodeURIComponent(w)}/chats${rest}`;
  const one = (w: string, c: string, rest = ""): string => at(w, `/${encodeURIComponent(c)}${rest}`);
  const queued = (w: string, c: string, m: string): string => one(w, c, `/queue/${encodeURIComponent(m)}`);
  const root = (w: string, rest: string): string => `/workspaces/${encodeURIComponent(w)}${rest}`;
  const said = (w: string, c: string, m: string, rest: string): string => one(w, c, `/messages/${encodeURIComponent(m)}${rest}`);
  const lead = (w: string, p: string, rest = ""): string => root(w, `/projects/${encodeURIComponent(p)}/chat${rest}`);
  const wake = (w: string, c: string, k: string, rest = ""): string => one(w, c, `/wakeups/${encodeURIComponent(k)}${rest}`);
  const quick = (w: string, q: string): string => root(w, `/quick-actions/${encodeURIComponent(q)}`);
  const done = async (answer: Promise<unknown>): Promise<void> => void (await answer);
  return {
    frontWaiting: (w, c, m) => done(call("POST", `${queued(w, c, m)}/front`, {})),
    sayNow: (w, c, m) => call("POST", `${queued(w, c, m)}/now`, {}),
    reorder: (w, c, messageIds) => done(call("POST", one(w, c, "/queue/reorder"), { messageIds })),
    clearQueue: (w, c) => done(call("DELETE", one(w, c, "/queue"))),
    retry: (w, c, m) => done(call("POST", said(w, c, m, "/retry"), {})),
    pinnedAgents: async (w) => (await call<{ agentIds: string[] }>("GET", root(w, "/pinned-agents"))).agentIds,
    pinAgent: async (w, a, pinned) => (await call<{ agentIds: string[] }>(pinned ? "PUT" : "DELETE", root(w, `/pinned-agents/${encodeURIComponent(a)}`), pinned ? {} : undefined)).agentIds,
    wakeups: async (w, c) => (await call<{ wakeups: ChatWakeup[] }>("GET", one(w, c, "/wakeups"))).wakeups,
    createWakeup: (w, c, body) => done(call("POST", one(w, c, "/wakeups"), body)),
    changeWakeup: (w, c, k, body) => done(call("PATCH", wake(w, c, k), body)),
    wakeupAct: (w, c, k, act) => done(call("POST", wake(w, c, k, `/${act}`), {})),
    leadChat: (w, p) => call("GET", lead(w, p)),
    openLeadChat: (w, p) => call("POST", lead(w, p), {}),
    compact: (w, p) => call("POST", lead(w, p, "/compact"), {}),
    quickActions: async (w) => (await call<{ actions: QuickAction[] }>("GET", root(w, "/quick-actions"))).actions,
    createQuick: (w, body) => done(call("POST", root(w, "/quick-actions"), body)),
    changeQuick: (w, q, body) => done(call("PATCH", quick(w, q), body)),
    removeQuick: (w, q) => done(call("DELETE", quick(w, q))),
    quickInChat: (w, c, q) => done(call("POST", one(w, c, `/quick-actions/${encodeURIComponent(q)}/run`), {})),
    quickOnTask: (w, t, q) => done(call("POST", root(w, `/tasks/${encodeURIComponent(t)}/quick-actions/${encodeURIComponent(q)}/run`), {})),
    list: async (w) => (await call<{ chats: Chat[] }>("GET", at(w, "?status=all"))).chats,
    create: (w, agentId, first) => call("POST", at(w), { agentId, ...first }),
    get: (w, c) => call("GET", one(w, c)),
    patch: (w, c, patch) => call("PATCH", one(w, c), patch),
    remove: (w, c) => call("DELETE", one(w, c)),
    messages: async (w, c, before) => {
      const page = await call<{ messages: ChatMessage[]; next: string | null }>("GET", one(w, c, `/messages${before === null ? "" : `?before=${encodeURIComponent(before)}`}`));
      return { next: page.next, messages: page.messages.map(filed) };
    },
    send: (w, c, input) => call("POST", one(w, c, "/messages"), input),
    queue: (w, c) => call("GET", one(w, c, "/queue")),
    editWaiting: (w, c, m, text) => call("PATCH", queued(w, c, m), { text }),
    dropWaiting: (w, c, m, keep) => call("DELETE", `${queued(w, c, m)}${keep ? "?keep=1" : ""}`),
    stop: (w, c) => call("POST", one(w, c, "/stop"), {}),
    drafts: async (w) => (await call<{ drafts: ChatDraft[] }>("GET", at(w, "/drafts"))).drafts.map(filed),
    dropDraft: (w, d) => call("DELETE", at(w, `/drafts/${encodeURIComponent(d)}`)),
    read: (w, c) => call("POST", one(w, c, "/read"), {}),
    answer: async (w, c, m, body) => void (await call("POST", one(w, c, `/messages/${encodeURIComponent(m)}/answer`), body)),
    dismiss: async (w, c, m) => void (await call("POST", one(w, c, `/messages/${encodeURIComponent(m)}/dismiss`), {})),
  };
}
