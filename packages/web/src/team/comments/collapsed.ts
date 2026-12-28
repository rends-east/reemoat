/** Which threads are folded by hand, on this device, per workspace and task. */
import { useSyncExternalStore } from "react";
import { useApp } from "../context";

export const COLLAPSED_KEY = "reemoat.team.collapsed";
const KEPT = 300;

export function readCollapsed(raw: string | null): string[] {
  try {
    const held: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(held) ? held.filter((one): one is string => typeof one === "string") : [];
  } catch {
    return [];
  }
}

/** The newest stay: what is folded again moves to the end. */
export function fold(held: readonly string[], keys: readonly string[], on: boolean): string[] {
  const rest = held.filter((one) => !keys.includes(one));
  return on ? [...rest, ...keys].slice(-KEPT) : rest;
}

const listeners = new Set<() => void>();
let unstored: string | null = null;
let round = 0;

function stored(): string | null {
  try {
    return unstored ?? globalThis.localStorage?.getItem(COLLAPSED_KEY) ?? null;
  } catch {
    return unstored;
  }
}

function write(keys: readonly string[], on: boolean): void {
  const raw = JSON.stringify(fold(readCollapsed(stored()), keys, on));
  try {
    globalThis.localStorage?.setItem(COLLAPSED_KEY, raw);
    unstored = null;
  } catch {
    // Kept for this page only.
    unstored = raw;
  }
  if (on) round += 1;
  for (const listener of listeners) listener();
}

function listen(listener: () => void): () => void {
  listeners.add(listener);
  globalThis.window?.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    globalThis.window?.removeEventListener("storage", listener);
  };
}

/** Counts the foldings, so that what was opened for one visit folds with the rest. */
export const useFoldRound = (): number => useSyncExternalStore(listen, () => round, () => round);

export function useCollapsed(taskId: string): { has(id: string): boolean; set(id: string, on: boolean): void; all(ids: readonly string[], on: boolean): void } {
  const w = useApp().state.workspace?.id ?? "";
  const raw = useSyncExternalStore(listen, stored, stored);
  const held = new Set(readCollapsed(raw));
  const key = (id: string): string => `${w}/${taskId}/${id}`;
  return {
    has: (id) => held.has(key(id)),
    set: (id, on) => write([key(id)], on),
    all: (ids, on) => write(ids.map(key), on),
  };
}
