import { useSyncExternalStore } from "react";
import { NEED_AGENT } from "../first.js";
import type { Agent, Machine } from "../types";
import { usable } from "./fresh.js";
import { plain, type ChatMessage } from "./model.js";
import { usableMachines } from "../agents/new/steps.js";

export const WAITING = "waiting";
export const WAITING_MARK = "Queued, waiting for its machine";

const CHAT = "waiting:";
const STORE = "reemoat.team.waiting.";
const INPUT = "reemoat.team.chat.";

export interface WaitingMessage {
  text: string;
  key: string;
  at: number;
}

export interface Waiting {
  at: number;
  had: string[];
  emoji: string;
  atFirstWord?: boolean;
  messages: WaitingMessage[];
  sent: number;
  agentId?: string;
  chatId?: string;
  done?: string;
}

export const waitingOwner = (user: string, w: string): string => `${user}.${w}`;
export const waitingChatId = (owner: string): string => `${CHAT}${owner}`;
export const waitingOf = (chatId: string): string | null => (chatId.startsWith(CHAT) ? chatId.slice(CHAT.length) : null);

export const freshWaiting = (had: readonly string[], now: number): Waiting => ({ at: now, had: [...had], emoji: "", messages: [], sent: 0 });

export function readWaiting(stored: string | null): Waiting | null {
  try {
    const value = JSON.parse(stored ?? "null") as Partial<Waiting> | null;
    if (typeof value?.at !== "number" || !Array.isArray(value.messages) || !Array.isArray(value.had)) return null;
    const messages = value.messages.filter((one) => typeof one?.text === "string" && typeof one.key === "string" && typeof one.at === "number");
    return { ...value, at: value.at, had: value.had, messages, emoji: typeof value.emoji === "string" ? value.emoji : "", sent: typeof value.sent === "number" ? value.sent : 0 };
  } catch {
    return null;
  }
}

export function said(held: Waiting, text: string, key: string, now: number): Waiting {
  return held.messages.some((one) => one.key === key) ? held : { ...held, messages: [...held.messages, { text, key, at: now }] };
}

export const waitingMessages = (held: Waiting, chatId: string): ChatMessage[] =>
  held.messages.map((one) => ({ id: one.key, chatId, by: "person", kind: "message", text: one.text, files: [], runId: null, at: one.at, editedAt: null }));

export type Need = { kind: "ready"; machine: Machine } | { kind: "none" } | { kind: "offline"; name: string } | { kind: "bare"; id: string; name: string };

export function needOf(machines: readonly Machine[]): Need {
  const usable = usableMachines(machines);
  const ready = usable.find((one) => one.online && one.harnesses.length > 0);
  if (ready !== undefined) return { kind: "ready", machine: ready };
  const bare = usable.find((one) => one.mine && one.online);
  if (bare !== undefined) return { kind: "bare", id: bare.id, name: bare.name };
  const first = usable[0];
  return first === undefined ? { kind: "none" } : { kind: "offline", name: first.name };
}

export function needNotice(need: Need, agent: string): { text: string; act: "Add a machine" | "Set up an agent" | null } | null {
  if (need.kind === "ready") return null;
  if (need.kind === "none") return { text: `${agent} needs a computer to answer`, act: "Add a machine" };
  if (need.kind === "offline") return { text: `${agent} answers when ${need.name} is online`, act: null };
  return { text: `Install a coding agent on ${need.name} so that ${agent} can answer`, act: "Set up an agent" };
}

export function assistantName(agents: readonly Pick<Agent, "name" | "archived">[]): string {
  const taken = new Set(agents.filter((one) => one.archived !== true).map((one) => one.name));
  let n = 1;
  while (taken.has(n === 1 ? NEED_AGENT.name : `${NEED_AGENT.name} ${n}`)) n += 1;
  return n === 1 ? NEED_AGENT.name : `${NEED_AGENT.name} ${n}`;
}

export const waitingTitle = (held: Waiting): string => plain(held.messages[0]?.text ?? "").slice(0, 80) || "New chat";

export const goesAway = (held: Waiting, agents: readonly Agent[], me: string): boolean =>
  held.done === undefined && held.agentId === undefined && held.messages.length === 0 && agents.some((one) => usable(one) && one.owner?.id === me && !held.had.includes(one.id));

export const makesNow = (held: Waiting, need: Need, open: boolean): boolean => held.done === undefined && need.kind === "ready" && (held.messages.length > 0 || (open && held.atFirstWord !== true));

export const waitingAgent = (held: Waiting, name: string): Agent => ({
  id: WAITING,
  name,
  machineId: "",
  harness: "claude",
  cwd: null,
  instructions: "",
  online: true,
  busy: false,
  description: NEED_AGENT.about,
  avatar: held.emoji === "" ? null : { emoji: held.emoji },
});

const listeners = new Set<() => void>();
const memory = new Map<string, string>();
const problems = new Map<string, string>();
const parsed = new Map<string, { raw: string | null; value: Waiting | null }>();

const tell = (): void => listeners.forEach((one) => one());

function raw(owner: string): string | null {
  try {
    return window.localStorage.getItem(STORE + owner) ?? memory.get(owner) ?? null;
  } catch {
    return memory.get(owner) ?? null;
  }
}

export function heldWaiting(owner: string): Waiting | null {
  const now = raw(owner);
  const before = parsed.get(owner);
  if (before !== undefined && before.raw === now) return before.value;
  const value = readWaiting(now);
  parsed.set(owner, { raw: now, value });
  return value;
}

export function keepWaiting(owner: string, next: Waiting | null): void {
  memory.delete(owner);
  try {
    if (next === null) window.localStorage.removeItem(STORE + owner);
    else window.localStorage.setItem(STORE + owner, JSON.stringify(next));
  } catch {
    if (next !== null) memory.set(owner, JSON.stringify(next));
  }
  tell();
}

export function changeWaiting(owner: string, change: (held: Waiting) => Waiting): void {
  const held = heldWaiting(owner);
  if (held !== null) keepWaiting(owner, change(held));
}

export function dropWaiting(owner: string): void {
  problems.delete(owner);
  try {
    window.localStorage.removeItem(INPUT + waitingChatId(owner));
  } catch {}
  keepWaiting(owner, null);
}

export function sayWaiting(owner: string, text: string, key: string): void {
  const held = heldWaiting(owner);
  if (held === null || held.done !== undefined) throw new Error("This chat is gone. Start a new one to send this.");
  keepWaiting(owner, said(held, text, key, Date.now()));
}

export function carryInput(owner: string, chatId: string): void {
  try {
    const from = INPUT + waitingChatId(owner);
    const typed = window.localStorage.getItem(from);
    if (typed !== null) window.localStorage.setItem(INPUT + chatId, typed);
    window.localStorage.removeItem(from);
  } catch {}
}

export function wipeWaiting(): void {
  memory.clear();
  problems.clear();
  try {
    const keys = Array.from({ length: window.localStorage.length }, (_, at) => window.localStorage.key(at));
    for (const key of keys) if (key !== null && (key.startsWith(STORE) || key.startsWith(INPUT + CHAT))) window.localStorage.removeItem(key);
  } catch {}
  tell();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export const useWaiting = (owner: string): Waiting | null => useSyncExternalStore(subscribe, () => heldWaiting(owner));

export const useWaitingProblem = (owner: string): string | null => useSyncExternalStore(subscribe, () => problems.get(owner) ?? null);

export function setWaitingProblem(owner: string, words: string | null): void {
  if (words === null) problems.delete(owner);
  else problems.set(owner, words);
  tell();
}
