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
  /** The person whose machine the agent lives on. */
  machineOwner?: string | null;
  /** The messenger this chat lives in. */
  channel?: Channel | null;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  by: "person" | "agent";
  kind: "message" | "no_response" | "error" | "stopped";
  text: string;
  files: TeamFile[];
  runId: string | null;
  at: number;
  editedAt: number | null;
  error?: { code: string; message: string } | null;
  /** Of a message that came through a messenger, with `via` naming which. */
  sender?: { id: string; name: string };
  via?: string;
  delivery?: "failed" | "unknown";
  question?: Question;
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
}

/** Oldest first; `next` asks for what is older. */
export interface Feed {
  messages: ChatMessage[];
  next: string | null;
}

/** `page` arrives newest first and is the whole truth from its oldest message on. */
export function mergeNewest(held: Feed | undefined, page: { messages: ChatMessage[]; next: string | null }): Feed {
  const newest = [...page.messages].reverse();
  const first = newest[0];
  if (held === undefined || first === undefined || page.next === null) return { messages: newest, next: page.next };
  const at = held.messages.findIndex((one) => one.id === first.id);
  // Not met in what is held: more than a page came, so the older part is read again from the server.
  if (at < 0) return { messages: newest, next: page.next };
  return { messages: [...held.messages.slice(0, at), ...newest], next: held.next };
}

export function addOlder(held: Feed, page: { messages: ChatMessage[]; next: string | null }): Feed {
  const have = new Set(held.messages.map((one) => one.id));
  return { messages: [...[...page.messages].reverse().filter((one) => !have.has(one.id)), ...held.messages], next: page.next };
}

/** What is in the input of one chat. `files` came back with a draft and are attached already. */
export interface Input {
  text: string;
  files: TeamFile[];
  key: string | null;
  content: string | null;
  /** The skills picked, so that each `@Name` still in the text is sent as its link. */
  picked?: Mention[];
  /** The server draft the input was filled from, to be removed there. */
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

/** A repeat of the same content goes with the same key. */
export function keyedSend(input: Input, fileIds: readonly string[], make: () => string): Input & { key: string } {
  const content = JSON.stringify([input.text.trim(), fileIds]);
  return { ...input, content, key: input.content === content && input.key !== null ? input.key : make() };
}

/** The draft to put into the input, which only an empty one takes. */
export function returned(drafts: readonly ChatDraft[], chatId: string, input: Input, uploading: number): ChatDraft | null {
  if (input.text !== "" || input.files.length > 0 || uploading > 0) return null;
  return drafts.find((one) => one.chatId === chatId) ?? null;
}

export function titleOf(chat: Chat, feed?: Feed): string {
  if (chat.title !== "") return chat.title;
  const first = feed?.next === null ? feed.messages[0]?.text : undefined;
  return decomposed(first ?? chat.last?.excerpt ?? "").text.slice(0, 80) || "New chat";
}
