/** Where a press on a task leads: its page, or the panel over the board, as the person chose. */
import { useSyncExternalStore, type MouseEvent } from "react";
import { getPrefs, opensAs } from "../prefs.js";
import { go, href } from "../route";

let shown: string | null = null;
const listeners = new Set<() => void>();

export function showPreview(id: string | null): void {
  if (shown === id) return;
  shown = id;
  for (const listener of listeners) listener();
}

export const usePreview = (): string | null =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => shown,
  );

export function openTask(id: string, shift: boolean): void {
  if (opensAs(getPrefs(), shift) === "side") showPreview(id);
  else go(href.task(id));
}

/** For a task drawn as a link: a new tab stays the browser's, the rest goes as chosen. */
export function openFromLink(event: MouseEvent, id: string): void {
  if (event.button !== 0 || event.metaKey || event.ctrlKey) return;
  event.preventDefault();
  openTask(id, event.shiftKey);
}
