import { useEffect, useSyncExternalStore } from "react";
import { ApiError, errorText } from "../../http";
import type { SetupAnswer, SetupBody } from "./types";
import { withoutTail } from "@reemoat/protocol";

export const SETUP_PATH = "/team/git/setup";
export const APP_PATH = "/team/git/app";

export type Arrival = { kind: "send"; body: SetupBody } | { kind: "app"; state: string; code: string } | { kind: "requested" } | { kind: "declined" } | { kind: "bare" };

export function readArrival(pathname: string, search: string): Arrival | null {
  const path = withoutTail(pathname, "/");
  if (path !== SETUP_PATH && path !== APP_PATH) return null;
  const query = new URLSearchParams(search);
  if (query.get("error") !== null) return { kind: "declined" };
  if (query.get("setup_action") === "request") return { kind: "requested" };
  const state = query.get("state");
  if (state === null || state === "") return { kind: "bare" };
  const code = query.get("code");
  if (path === APP_PATH) return code === null || code === "" ? { kind: "bare" } : { kind: "app", state, code };
  const id = query.get("installation_id");
  return {
    kind: "send",
    body: { state, ...(code !== null && code !== "" && { code }), ...(id !== null && id !== "" && { installationId: /^\d{1,15}$/.test(id) ? Number(id) : id }) },
  };
}

export function cleanedAddress(search: string): string {
  const query = new URLSearchParams(search);
  const kept = new URLSearchParams();
  for (const name of ["demo", "tasks", "github", "mail"]) {
    const value = query.get(name);
    if (value !== null) kept.set(name, value);
  }
  return `/team.html${kept.size > 0 ? `?${kept}` : ""}`;
}

export function workspaceOf(state: string): string | null {
  try {
    const said = JSON.parse(atob((state.split(".")[0] ?? "").replaceAll("-", "+").replaceAll("_", "/"))) as { w?: unknown };
    return typeof said.w === "string" ? said.w : null;
  } catch {
    return null;
  }
}

const RETRY_MS = 3_000;
const GIVE_UP_MS = 45_000;

export const unanswered = (cause: unknown): boolean => !ApiError.isApiError(cause) || cause.code === `http_${cause.status}` || cause.code === "bad_response";

const serverAway = (cause: unknown): boolean => !ApiError.isApiError(cause) || ([502, 503, 504].includes(cause.status) && cause.code === `http_${cause.status}`);

export async function persist<T>(post: () => Promise<T>, lost: () => void = () => {}): Promise<T> {
  const until = Date.now() + GIVE_UP_MS;
  for (;;) {
    try {
      return await post();
    } catch (cause) {
      if (!serverAway(cause)) throw cause;
      lost();
      if (Date.now() + RETRY_MS > until) throw cause;
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }
}

let made = 0;

export class SetupReturn {
  readonly key = ++made;
  private sent: Promise<unknown> | null = null;
  private lost = false;

  private constructor(readonly arrival: Arrival) {}

  static create(arrival: Arrival): SetupReturn {
    return new SetupReturn(arrival);
  }

  send(post: (body: SetupBody) => Promise<SetupAnswer>): Promise<SetupAnswer> | null {
    const arrival = this.arrival;
    if (arrival.kind !== "send") return null;
    return this.once(() => post(arrival.body));
  }

  finish(post: (state: string, code: string) => Promise<unknown>): Promise<unknown> | null {
    const arrival = this.arrival;
    if (arrival.kind !== "app") return null;
    return this.once(() =>
      post(arrival.state, arrival.code).catch((cause: unknown) => {
        if (this.lost && ApiError.isApiError(cause) && cause.code === "github_app_exists") return null;
        throw cause;
      }),
    );
  }

  private once<T>(post: () => Promise<T>): Promise<T> {
    return (this.sent ??= persist(post, () => (this.lost = true)).catch((cause: unknown) => {
      if (unanswered(cause) || (ApiError.isApiError(cause) && cause.status === 401)) this.sent = null;
      throw cause;
    })) as Promise<T>;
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

export function openArrival(arrival: Arrival): void {
  held = SetupReturn.create(arrival);
  for (const listener of listeners) listener();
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

export function useRestored(run: () => void): void {
  useEffect(() => {
    const shown = (event: PageTransitionEvent): void => {
      if (event.persisted) run();
    };
    window.addEventListener("pageshow", shown);
    return () => window.removeEventListener("pageshow", shown);
  });
}

const SETUP_REFUSALS: Record<string, string> = {
  invalid_state: "That link from GitHub is out of date, or it was made for somebody else. Start again in Settings, under Code.",
  bad_installation_id: "GitHub named an account this page cannot read. Start again in Settings, under Code.",
  missing_authorization: "GitHub did not say who you are, so nothing was connected. Start again in Settings, under Code.",
  installation_not_authorized: "You do not manage that account. A personal one is its owner's; an organisation's needs you to be an admin of every repository it sees.",
  verification_failed: "GitHub could not be asked who manages that account. Start again in Settings, under Code.",
  github_not_configured: "GitHub is not set up on this server.",
  forbidden: "Only an owner or an admin of the workspace connects GitHub.",
  not_found: "You are no longer a member of the workspace this was started in.",
};

export const SILENT_WORDS = "The server did not answer.";

const worded = (table: Record<string, string>, cause: unknown): string => (ApiError.isApiError(cause) && !unanswered(cause) ? (table[cause.code] ?? errorText(cause)) : SILENT_WORDS);

export const setupWords = (cause: unknown): string => worded(SETUP_REFUSALS, cause);

const APP_REFUSALS: Record<string, string> = {
  invalid_state: "That link from GitHub is out of date, or it was made for somebody else. Start again in Settings, under Code.",
  code_expired: "GitHub's code is used up or out of date. Start again.",
  code_refused: "GitHub did not take that code. Start again.",
  bad_answer: "GitHub's answer was not an App.",
  unreachable: "GitHub could not be reached.",
  github_app_exists: "This server has a GitHub App already.",
  forbidden: "Only an admin of this server makes the GitHub App.",
  git_not_configured: "This server cannot keep a key yet. Its operator has to set REEMOAT_TEAM_SECRET_KEY.",
};

export const appWords = (cause: unknown): string => worded(APP_REFUSALS, cause);

const FINAL = ["forbidden", "not_found", "github_not_configured", "git_not_configured", "github_app_exists"];

export const startsAgain = (cause: unknown): boolean => !ApiError.isApiError(cause) || !FINAL.includes(cause.code);

export const ARRIVAL_WORDS = {
  requested: "Your request was sent to the organisation's owners. Once one approves it, connect it in Settings, under Code.",
  declined: "GitHub was not given permission, so nothing was connected.",
  bare: "GitHub sends you back to this page after you connect an account. Start in Settings, under Code.",
} as const;
