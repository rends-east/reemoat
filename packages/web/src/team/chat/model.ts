import { plainLine } from "../plainLine";
import type { Channel } from "../messengers/types";
import { decomposed, type Mention } from "../talk";
import type { Question, Run, TeamFile } from "../types";

export interface Chat {
  id: string;
  agentId: string;
  title: string;
  status: "active" | "archived";
  createdAt: number;
  lastAt: number;
  last: { by: "person" | "agent"; kind: ChatMessage["kind"]; excerpt: string } | null;
  unread: number;
  run: Run | null;
  machineOwner?: string | null;
  channel?: Channel | null;
  projectId?: string | null;
  lead?: string | null;
  pinnedAt?: number | null;
  waiting?: number;
  wakeAt?: number | null;
  wakes?: number;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  by: "person" | "agent";
  kind: "message" | "no_response" | "error" | "stopped" | "wakeup" | "project_notice";
  text: string;
  files: TeamFile[];
  runId: string | null;
  at: number;
  editedAt: number | null;
  error?: { code: string; message: string; help?: "settings" | "new_chat" | "retry" } | null;
  took?: number;
  steps?: number;
  sender?: { id: string; name: string };
  via?: string;
  delivery?: "failed" | "unknown";
  question?: Question;
  pinnedAt?: number;
  quote?: Quote;
  sending?: true;
  into?: string;
  wakeup?: { id: string; title: string };
}

export interface Quote {
  id: string;
  by?: "person" | "agent";
  excerpt?: string;
  gone?: true;
}

export interface Queue {
  head: { run: Run; message: ChatMessage } | null;
  waiting: { message: ChatMessage; run: Run }[];
}

export interface ChatDraft {
  id: string;
  chatId: string;
  text: string;
  files: TeamFile[];
  quoteId?: string;
}

export interface Feed {
  messages: ChatMessage[];
  next: string | null;
}

export function mergeNewest(held: Feed | undefined, page: { messages: ChatMessage[]; next: string | null }): Feed {
  const newest = [...page.messages].reverse();
  const first = newest[0];
  if (held === undefined || first === undefined || page.next === null) return { messages: newest, next: page.next };
  const at = held.messages.findIndex((one) => one.id === first.id);
  if (at < 0) return { messages: newest, next: page.next };
  return { messages: [...held.messages.slice(0, at), ...newest], next: held.next };
}

export function addOlder(held: Feed, page: { messages: ChatMessage[]; next: string | null }): Feed {
  const have = new Set(held.messages.map((one) => one.id));
  return { messages: [...[...page.messages].reverse().filter((one) => !have.has(one.id)), ...held.messages], next: page.next };
}

export interface Input {
  text: string;
  files: TeamFile[];
  key: string | null;
  content: string | null;
  picked?: Mention[];
  quote?: Quote;
  took: string | null;
}

export const EMPTY_INPUT: Input = { text: "", files: [], key: null, content: null, took: null };

export function readInput(stored: string | null): Input {
  try {
    const value = JSON.parse(stored ?? "null") as Partial<Input> | null;
    if (typeof value?.text !== "string") return EMPTY_INPUT;
    return { ...EMPTY_INPUT, ...value, text: value.text, files: Array.isArray(value.files) ? value.files : [] };
  } catch {
    return EMPTY_INPUT;
  }
}

export function keyedSend(input: Input, fileIds: readonly string[], make: () => string): Input & { key: string } {
  const content = JSON.stringify([input.text.trim(), fileIds, ...(input.quote === undefined ? [] : [input.quote.id])]);
  return { ...input, content, key: input.content === content && input.key !== null ? input.key : make() };
}

export function returned(drafts: readonly ChatDraft[], chatId: string, input: Input, uploading: number): ChatDraft | null {
  if (input.text !== "" || input.files.length > 0 || uploading > 0) return null;
  return drafts.find((one) => one.chatId === chatId) ?? null;
}

export function titleOf(chat: Chat, feed?: Feed): string {
  if (chat.title !== "") return plain(chat.title) || chat.title;
  const first = feed?.next === null ? feed.messages[0]?.text : undefined;
  return plain(first ?? chat.last?.excerpt ?? "").slice(0, 80) || "New chat";
}

export const plain = (text: string): string => plainLine(decomposed(text).text);

export const quotable = (one: ChatMessage): boolean => one.error == null && (one.kind === "message" || one.kind === "no_response" || one.kind === "stopped");

export const quoteOf = (one: ChatMessage): Quote => ({ id: one.id, by: one.by, excerpt: plain(one.text).slice(0, 200) });

export const sortChats = (chats: readonly Chat[]): Chat[] => [...chats].sort((a, b) => (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0) || b.lastAt - a.lastAt);

export function moved(ids: readonly string[], id: string, to: number): string[] | null {
  const from = ids.indexOf(id);
  const at = Math.max(0, Math.min(to, ids.length - 1));
  if (from < 0 || from === at) return null;
  const next = ids.filter((one) => one !== id);
  next.splice(at, 0, id);
  return next;
}

export interface ChatWakeCondition {
  task?: string;
  tasks?: string[];
  is?: string;
  children?: "done";
  stage?: number;
  run?: string;
  reply?: string;
}

export interface ChatWakeup {
  id: string;
  chatId: string;
  agentId: string;
  createdBy: string;
  byAgent: boolean;
  kind: "at" | "check" | "condition";
  title: string;
  instruction: string;
  nextAt: number | null;
  seconds: number | null;
  cron: string | null;
  timezone: string | null;
  condition: ChatWakeCondition | null;
  deadline: number | null;
  state: "active" | "fired" | "cancelled" | "expired" | "failed";
  reason: string | null;
  note: string | null;
  createdAt: number;
  endedAt: number | null;
}

export interface ChatWakeBody {
  title?: string;
  instruction: string;
  at?: number;
  inSeconds?: number;
  everySeconds?: number;
  cron?: string;
  timezone?: string;
  condition?: ChatWakeCondition;
  deadline?: { at?: number; seconds?: number };
}

export interface LeadView {
  agentId: string | null;
  ownerId: string | null;
  chat: Chat | null;
}

export interface QuickAction {
  id: string;
  ownerId: string;
  visibility: "public" | "private";
  title: string;
  description: string;
  text: string;
  target: { type: "agent" | "squad"; id: string } | null;
  status: "active" | "archived";
  position: number;
  uses: number;
  usedAt: number | null;
}

export interface QuickBody {
  title?: string;
  text?: string;
  visibility?: "public" | "private";
  target?: QuickAction["target"];
  status?: "active" | "archived";
  position?: number;
}
