/** How the inbox is drawn on this device, by workspace. */
import { useSyncExternalStore } from "react";

export const ROWS_SHOWN = [5, 10, 20, 0] as const;

export interface InboxDisplay {
  /** 0 is all of them. */
  rows: (typeof ROWS_SHOWN)[number];
  compact: boolean;
  count: boolean;
  badge: boolean;
}

export const DEFAULT_DISPLAY: InboxDisplay = { rows: 5, compact: true, count: true, badge: true };

const keyOf = (workspaceId: string): string => `reemoat.team.inboxDisplay.${workspaceId}`;

export function readDisplay(raw: string | null): InboxDisplay {
  let held: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(raw ?? "null");
    if (typeof parsed === "object" && parsed !== null) held = parsed as Record<string, unknown>;
  } catch {
    // Not what this page writes.
  }
  const flag = (name: "compact" | "count" | "badge"): boolean => (typeof held[name] === "boolean" ? (held[name] as boolean) : DEFAULT_DISPLAY[name]);
  const rows = ROWS_SHOWN.find((one) => one === held["rows"]) ?? DEFAULT_DISPLAY.rows;
  return { rows, compact: flag("compact"), count: flag("count"), badge: flag("badge") };
}

const listeners = new Set<() => void>();
const unstored = new Map<string, string>();
const held = new Map<string, { raw: string | null; display: InboxDisplay }>();

export function getDisplay(workspaceId: string): InboxDisplay {
  let raw = unstored.get(workspaceId) ?? null;
  try {
    raw ??= globalThis.localStorage?.getItem(keyOf(workspaceId)) ?? null;
  } catch {
    // Storage is refused: what this page set is all there is.
  }
  const was = held.get(workspaceId);
  if (was !== undefined && was.raw === raw) return was.display;
  const display = readDisplay(raw);
  held.set(workspaceId, { raw, display });
  return display;
}

export function setDisplay(workspaceId: string, change: Partial<InboxDisplay>): void {
  const raw = JSON.stringify({ ...getDisplay(workspaceId), ...change });
  try {
    globalThis.localStorage?.setItem(keyOf(workspaceId), raw);
    unstored.delete(workspaceId);
  } catch {
    // Kept for this page only.
    unstored.set(workspaceId, raw);
  }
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

export function useDisplay(workspaceId: string | undefined): InboxDisplay {
  const read = (): InboxDisplay => getDisplay(workspaceId ?? "");
  return useSyncExternalStore(listen, read, read);
}
