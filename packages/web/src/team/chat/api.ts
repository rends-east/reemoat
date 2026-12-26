import { call } from "../api";
import { readFiles } from "../files";
import type { Run } from "../types";
import type { Chat, ChatDraft, ChatMessage, Queue } from "./model";

export interface ChatApi {
  list(w: string): Promise<Chat[]>;
  create(w: string, agentId: string): Promise<Chat>;
  get(w: string, c: string): Promise<Chat>;
  patch(w: string, c: string, patch: { title?: string; status?: Chat["status"] }): Promise<Chat>;
  remove(w: string, c: string): Promise<void>;
  messages(w: string, c: string, before: string | null): Promise<{ messages: ChatMessage[]; next: string | null }>;
  send(w: string, c: string, input: { text: string; fileIds?: string[]; key: string }): Promise<{ message: ChatMessage; run: Run; waiting: boolean }>;
  queue(w: string, c: string): Promise<Queue>;
  editWaiting(w: string, c: string, m: string, text: string): Promise<ChatMessage>;
  dropWaiting(w: string, c: string, m: string, keep: boolean): Promise<void>;
  stop(w: string, c: string): Promise<Run>;
  drafts(w: string): Promise<ChatDraft[]>;
  dropDraft(w: string, d: string): Promise<void>;
  read(w: string, c: string): Promise<void>;
  answer(w: string, c: string, m: string, choices: string[], text: string): Promise<void>;
}

const filed = <T extends { files?: unknown }>(one: T): T => ({ ...one, files: readFiles(one.files) });

export function realChat(): ChatApi {
  const at = (w: string, rest = ""): string => `/workspaces/${encodeURIComponent(w)}/chats${rest}`;
  const one = (w: string, c: string, rest = ""): string => at(w, `/${encodeURIComponent(c)}${rest}`);
  const queued = (w: string, c: string, m: string): string => one(w, c, `/queue/${encodeURIComponent(m)}`);
  return {
    list: async (w) => (await call<{ chats: Chat[] }>("GET", at(w, "?status=all"))).chats,
    create: (w, agentId) => call("POST", at(w), { agentId }),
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
    answer: async (w, c, m, choices, text) => void (await call("POST", one(w, c, `/messages/${encodeURIComponent(m)}/answer`), { choices, text })),
  };
}
