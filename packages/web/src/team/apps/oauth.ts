/** The way back from an app's sign-in. What the address carried is held here, in memory, and nowhere else. */
import { useSyncExternalStore } from "react";

export type OauthArrival = { kind: "code"; state: string; code: string } | { kind: "error"; error: string } | { kind: "bare" };

export interface KeptSignIn {
  signinId: string;
  workspace: string;
  where: string;
}

const KEY = "reemoat.team.signin";

/** Null where the address is another page's. */
export function readOauth(hash: string): OauthArrival | null {
  const found = /^#\/?oauth(?:\?(.*))?$/.exec(hash);
  if (found === null) return null;
  const query = new URLSearchParams(found[1] ?? "");
  const error = query.get("error");
  if (error !== null) return { kind: "error", error: error.slice(0, 200) };
  const state = query.get("state");
  const code = query.get("code");
  return state && code ? { kind: "code", state, code } : { kind: "bare" };
}

export function keepSignIn(storage: Pick<Storage, "setItem">, kept: KeptSignIn): void {
  storage.setItem(KEY, JSON.stringify(kept));
}

export function keptSignIn(storage: Pick<Storage, "getItem">): KeptSignIn | null {
  try {
    const read = JSON.parse(storage.getItem(KEY) ?? "null") as Partial<KeptSignIn> | null;
    return typeof read?.signinId === "string" && typeof read.workspace === "string" && typeof read.where === "string" ? (read as KeptSignIn) : null;
  } catch {
    // Storage refused or not ours: as if nothing were kept.
    return null;
  }
}

export function forgetSignIn(storage: Pick<Storage, "removeItem">): void {
  storage.removeItem(KEY);
}

let held: OauthArrival | null = null;
const listeners = new Set<() => void>();
const set = (next: OauthArrival | null): void => {
  held = next;
  for (const listener of listeners) listener();
};

export function takeOauthReturn(location: Pick<Location, "hash" | "pathname" | "search">, history: Pick<History, "replaceState">): void {
  const arrival = readOauth(location.hash);
  if (arrival === null) return;
  history.replaceState(null, "", `${location.pathname}${location.search}`);
  set(arrival);
}

export const closeOauthReturn = (): void => set(null);

export function useOauthReturn(): OauthArrival | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => held,
  );
}
