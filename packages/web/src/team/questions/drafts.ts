/** What was picked and not sent: in memory only, so it lasts until a reload or signing out. */
import { useSyncExternalStore } from "react";
import { EMPTY_ASKED, type AskedDraft } from "./words";

const held = new Map<string, AskedDraft>();
const listeners = new Set<() => void>();
const tell = (): void => listeners.forEach((one) => one());

export const askedDraft = (id: string): AskedDraft => held.get(id) ?? EMPTY_ASKED;

export function setAskedDraft(id: string, draft: AskedDraft): void {
  held.set(id, draft);
  tell();
}

export function dropAskedDraft(id: string): void {
  if (held.delete(id)) tell();
}

export function clearAskedDrafts(): void {
  held.clear();
  tell();
}

export function useAskedDraft(id: string): AskedDraft {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => askedDraft(id),
  );
}
