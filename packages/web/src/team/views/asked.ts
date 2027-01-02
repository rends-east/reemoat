import { useSyncExternalStore } from "react";

export type NameAt = "row" | "head";

interface Asked {
  naming: { id: string; at: NameAt } | null;
  filtering: string | null;
}

let held: Asked = { naming: null, filtering: null };
const listeners = new Set<() => void>();

function set(next: Partial<Asked>): void {
  held = { ...held, ...next };
  for (const one of listeners) one();
}

const subscribe = (listener: () => void): (() => void) => (listeners.add(listener), () => void listeners.delete(listener));

export const useAsked = (): Asked => useSyncExternalStore(subscribe, () => held, () => held);
export const askName = (id: string, at: NameAt): void => void window.requestAnimationFrame(() => set({ naming: { id, at } }));
export const named = (): void => set({ naming: null });
export const askFilter = (id: string): void => set({ filtering: id });
export const filtered = (): void => set({ filtering: null });
