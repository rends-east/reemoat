/** The order and choice of views in the side panel; no React. */
import type { ViewPreferences } from "@reemoat/protocol";

/** The person's order first; what they have not placed follows as it came. */
export function arranged(ids: readonly string[], preferences: ViewPreferences): string[] {
  const at = new Map(preferences.order.map((id, index) => [id, index]));
  return ids.map((id, index) => [id, at.get(id) ?? preferences.order.length + index] as const).sort((a, b) => a[1] - b[1]).map(([id]) => id);
}

export function movedIn<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (from < 0 || from >= next.length || to < 0 || to >= next.length) return next;
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
