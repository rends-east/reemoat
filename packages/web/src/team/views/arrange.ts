import type { ViewPreferences } from "@reemoat/protocol";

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

export function untitledName(taken: readonly string[]): string {
  const base = "Untitled view";
  let next = 1;
  while (taken.includes(next === 1 ? base : `${base} ${next}`)) next += 1;
  return next === 1 ? base : `${base} ${next}`;
}

export function steppedIn(list: readonly string[], id: string, by: -1 | 1): string[] {
  const at = list.indexOf(id);
  return movedIn(list, at, at + by);
}
