import { useSyncExternalStore } from "react";

interface Arranging {
  on: boolean;
  reveal: boolean;
}

let held: Arranging = { on: false, reveal: false };
const listeners = new Set<() => void>();

function set(next: Arranging): void {
  if (next.on === held.on && next.reveal === held.reveal) return;
  held = next;
  for (const one of listeners) one();
}

const subscribe = (listener: () => void): (() => void) => (listeners.add(listener), () => void listeners.delete(listener));

export const useArranging = (): Arranging => useSyncExternalStore(subscribe, () => held, () => held);
export const setArranging = (on: boolean): void => set({ on, reveal: false });
export const askArrange = (): void => set({ on: true, reveal: true });
export const revealed = (): void => set({ on: held.on, reveal: false });
