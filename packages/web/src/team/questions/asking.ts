import { useEffect, useSyncExternalStore } from "react";

let waiting = 0;
const listeners = new Set<() => void>();
const tell = (): void => listeners.forEach((one) => one());

/** While a question to the reader stands unanswered, "Answer" is the view's main act and a composer's Send steps down. */
export function useAsking(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    waiting += 1;
    tell();
    return () => {
      waiting -= 1;
      tell();
    };
  }, [active]);
}

export function useIsAsking(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => waiting > 0,
  );
}
