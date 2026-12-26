/** What a program's browser arrived with. The address keeps it too, so a reload asks again. */
import { useSyncExternalStore } from "react";
import { readAsked, type Asked } from "./model";

let held: Asked | null = null;
const listeners = new Set<() => void>();

export function takeConsent(location: Pick<Location, "pathname" | "search">): void {
  held = readAsked(location.pathname, location.search);
}

export function useConsent(): Asked | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => held,
  );
}
