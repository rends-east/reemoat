/** The page GitHub sends a person back to. What the address carried is held here, in memory, and nowhere else. */
import { useSyncExternalStore } from "react";
import { ApiError, errorText } from "../../http";
import type { SetupAnswer, SetupBody } from "./types";

export const SETUP_PATH = "/team/git/setup";

export type Arrival = { kind: "send"; body: SetupBody } | { kind: "requested" } | { kind: "declined" } | { kind: "bare" };

/** Null where the address is another page's. */
export function readArrival(pathname: string, search: string): Arrival | null {
  if (pathname.replace(/\/+$/, "") !== SETUP_PATH) return null;
  const query = new URLSearchParams(search);
  if (query.get("error") !== null) return { kind: "declined" };
  if (query.get("setup_action") === "request") return { kind: "requested" };
  const state = query.get("state");
  if (state === null || state === "") return { kind: "bare" };
  const code = query.get("code");
  const id = query.get("installation_id");
  return {
    kind: "send",
    body: { state, ...(code !== null && code !== "" && { code }), ...(id !== null && id !== "" && { installationId: /^\d{1,15}$/.test(id) ? Number(id) : id }) },
  };
}

/** Where the address bar goes at once: the team page itself, with its own switches and nothing of GitHub's. */
export function cleanedAddress(search: string): string {
  const query = new URLSearchParams(search);
  const kept = new URLSearchParams();
  for (const name of ["demo", "tasks"]) {
    const value = query.get(name);
    if (value !== null) kept.set(name, value);
  }
  return `/team.html${kept.size > 0 ? `?${kept}` : ""}`;
}

/** Only for which workspace's settings to open; the server is what checks the state. */
export function workspaceOf(state: string): string | null {
  try {
    const said = JSON.parse(atob((state.split(".")[0] ?? "").replaceAll("-", "+").replaceAll("_", "/"))) as { w?: unknown };
    return typeof said.w === "string" ? said.w : null;
  } catch {
    return null;
  }
}

export class SetupReturn {
  private sent: Promise<SetupAnswer> | null = null;

  private constructor(readonly arrival: Arrival) {}

  static create(arrival: Arrival): SetupReturn {
    return new SetupReturn(arrival);
  }

  /** Sent once however often the page is drawn; only a refused sign-in, which the server never read past, is sent again. */
  send(post: (body: SetupBody) => Promise<SetupAnswer>): Promise<SetupAnswer> | null {
    const arrival = this.arrival;
    if (arrival.kind !== "send") return null;
    return (this.sent ??= post(arrival.body).catch((cause: unknown) => {
      if (ApiError.isApiError(cause) && cause.status === 401) this.sent = null;
      throw cause;
    }));
  }
}

let held: SetupReturn | null = null;
const listeners = new Set<() => void>();

export function takeSetupReturn(location: { pathname: string; search: string }, history: { replaceState(data: unknown, unused: string, url: string): void }): void {
  const arrival = readArrival(location.pathname, location.search);
  if (arrival === null) return;
  history.replaceState(null, "", cleanedAddress(location.search));
  held = SetupReturn.create(arrival);
}

export function closeSetup(): void {
  held = null;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useSetupReturn = (): SetupReturn | null => useSyncExternalStore(subscribe, () => held, () => held);

const SETUP_REFUSALS: Record<string, string> = {
  invalid_state: "That link from GitHub is out of date, or it was made for somebody else. Start again in Settings, under Code.",
  bad_installation_id: "GitHub named an installation this page cannot read. Start again in Settings, under Code.",
  missing_authorization: "GitHub did not say who you are, so nothing was connected. Start again in Settings, under Code.",
  installation_not_authorized: "You do not manage that installation. A personal one is its owner's; an organisation's needs you to be an admin of every repository it sees.",
  verification_failed: "GitHub could not be asked who manages that installation. Start again in Settings, under Code.",
  github_not_configured: "This server has no GitHub App.",
  forbidden: "Only an owner or an admin of the workspace connects GitHub.",
  not_found: "You are no longer a member of the workspace this was started in.",
};

export const setupWords = (cause: unknown): string => (ApiError.isApiError(cause) ? (SETUP_REFUSALS[cause.code] ?? errorText(cause)) : errorText(cause));

export const ARRIVAL_WORDS = {
  requested: "Your request to install the App was sent to the organisation's owners. Once one approves it, connect it in Settings, under Code.",
  declined: "GitHub was not given permission, so nothing was connected.",
  bare: "GitHub sends you back to this page after you install or authorize the App. Start in Settings, under Code.",
} as const;
