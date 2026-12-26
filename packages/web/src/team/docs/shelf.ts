/** Drafts on the device, one a tab for each document, so that two tabs never write over each other's. */
import type { Draft } from "./save";

export type Storing = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

export const DOC_KEYS = "reemoat.team.doc:";

const scope = (user: string, w: string, d: string): string => `${DOC_KEYS}${user}:${w}:${d}:`;

export function keys(storage: Storing | null, prefix: string): string[] {
  const found: string[] = [];
  try {
    for (let at = 0; at < (storage?.length ?? 0); at += 1) {
      const key = storage!.key(at);
      if (key !== null && key.startsWith(prefix)) found.push(key);
    }
  } catch {
    // Storage refused: there are no drafts to speak of.
  }
  return found;
}

function read(storage: Storing | null, key: string): Draft | null {
  try {
    const value = JSON.parse(storage?.getItem(key) ?? "null") as Partial<Draft> | null;
    const base = value?.base;
    if (value === null || typeof value.title !== "string" || typeof value.content !== "string" || typeof base?.content !== "string" || typeof base.revision !== "number") return null;
    return { base, title: value.title, content: value.content, copies: value.copies ?? [], sent: value.sent ?? [] };
  } catch {
    return null;
  }
}

/** This tab's draft first, then those whose tab is gone; `left` names the latter's keys. */
export function drafts(storage: Storing | null, user: string, w: string, d: string, tab: string, alive: ReadonlySet<string>): { list: Draft[]; left: string[] } {
  const prefix = scope(user, w, d);
  const own = prefix + tab;
  const left = keys(storage, prefix).filter((key) => key !== own && !alive.has(key.slice(prefix.length)));
  return { list: [own, ...left].map((key) => read(storage, key)).filter((one) => one !== null), left };
}

export function keep(storage: Storing | null, user: string, w: string, d: string, tab: string, draft: Draft | null): boolean {
  const key = scope(user, w, d) + tab;
  try {
    if (storage === null) return draft === null;
    if (draft === null) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

export function forget(storage: Storing | null, which: readonly string[]): void {
  try {
    for (const key of which) storage?.removeItem(key);
  } catch {
    // Nothing to remove it from.
  }
}

/** Which documents of a workspace have words of this person's waiting on the device. */
export function waiting(storage: Storing | null, user: string, w: string): Set<string> {
  const prefix = `${DOC_KEYS}${user}:${w}:`;
  return new Set(keys(storage, prefix).map((key) => key.slice(prefix.length).split(":")[0] ?? ""));
}
