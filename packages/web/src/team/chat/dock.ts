/** The window over the pages: open or not, its chat and its size, kept by workspace on this device. */
import { useSyncExternalStore } from "react";

export interface Dock {
  open: boolean;
  chat: string | null;
  wide: boolean;
  width: number;
  height: number;
}

export const CLOSED: Dock = { open: false, chat: null, wide: false, width: 400, height: 600 };

export function readDock(raw: string | null): Dock {
  try {
    const held = JSON.parse(raw ?? "null") as Partial<Dock> | null;
    const size = (value: unknown, fallback: number): number => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback);
    return {
      open: held?.open === true,
      chat: typeof held?.chat === "string" ? held.chat : null,
      wide: held?.wide === true,
      width: size(held?.width, CLOSED.width),
      height: size(held?.height, CLOSED.height),
    };
  } catch {
    return CLOSED;
  }
}

const slot = (w: string): string => `reemoat.team.chatWindow.${w}`;
const listeners = new Set<() => void>();
const held = new Map<string, Dock>();

export function getDock(w: string): Dock {
  let one = held.get(w);
  if (one === undefined) {
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(slot(w));
    } catch {
      // Kept for this page only.
    }
    held.set(w, (one = readDock(raw)));
  }
  return one;
}

export function setDock(w: string, patch: Partial<Dock>): void {
  const next = { ...getDock(w), ...patch };
  held.set(w, next);
  try {
    window.localStorage.setItem(slot(w), JSON.stringify(next));
  } catch {
    // Kept for this page only.
  }
  for (const listener of listeners) listener();
}

export function useDock(w: string): Dock {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => getDock(w),
  );
}
