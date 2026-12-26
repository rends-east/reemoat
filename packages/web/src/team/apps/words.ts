/** Apps and their accounts in words; no React, so the checks can run it. */
import { ApiError } from "../../http.js";
import { refusalWords } from "../tools/model.js";
import type { Account, AccountScope, App, AppBody, AppCall, AppClass, AppLevel } from "./types.js";

export const CLASS_NAME: Record<AppClass, string> = { read: "Read", write: "Create and change", send: "Send messages and invitations", delete: "Delete and archive", share: "Share with others" };

export const STATE_WORDS: Record<Account["state"], string> = { active: "Connected", expired: "Needs signing in again", revoked: "Ended" };

export const OUTCOME_WORDS: Record<AppCall["outcome"], string> = { ok: "Done", error: "Failed", blocked: "Blocked", rate_limited: "Too many at once" };

export const SCOPE_NAME: Record<AccountScope, string> = { personal: "Each person's own account", team: "The team's account" };

export const LEVEL_NAME: Record<AppLevel, string> = { read: "Only reading", write: "Everything" };

export const PERSONAL_MEANS = "With each person's own account, whoever starts a run has the agent use their account.";

export const NO_CONTENTS = "Only which tool was called and how it ended is kept, for 30 days: nothing of what was sent or answered.";

export const REMOVAL = "Every agent loses it, every account connected to it is disconnected, and requests for it end.";

export const accountsOf = (accounts: readonly Account[], serverId: string, me: string | undefined): { mine: Account | undefined; team: Account | undefined } => ({
  mine: accounts.find((one) => one.serverId === serverId && one.scope === "personal" && one.userId === me),
  team: accounts.find((one) => one.serverId === serverId && one.scope === "team"),
});

export function appRefusal(cause: unknown, staff: boolean): string {
  if (!ApiError.isApiError(cause)) return refusalWords(cause);
  switch (cause.code) {
    case "public_url_missing":
      return staff
        ? "This server's own address is not set (REEMOAT_TEAM_PUBLIC_URL), so nobody can sign in to an app yet. Whoever runs it has to set it."
        : "Connecting apps is not set up on this server yet. Ask the workspace's owner or an admin.";
    case "apps_not_configured":
      return "This server cannot keep an app's sign-in yet, so apps are off. Whoever runs it has to set it up.";
    case "upstream_unavailable":
      return "The app's sign-in did not answer as it should. Check the address, or try again later.";
    case "secret_unreadable":
      return "A stored secret of this app cannot be opened. It has to be entered again.";
    case "signin_invalid":
      return "That sign-in is over, or was not this one. Begin again.";
    case "request_resolved":
      return "That request is no longer waiting.";
    case "forbidden":
      return cause.message.includes("finish") ? "Only whoever began this sign-in may finish it." : "Your role does not allow this.";
    default:
      return refusalWords(cause);
  }
}

export interface AppFields {
  name: string;
  url: string;
  clientId: string;
  /** Written only; empty leaves what is saved. */
  clientSecret: string;
}

export const appFields = (app: App | null): AppFields => ({ name: app?.name ?? "", url: app?.url ?? "", clientId: app?.clientId ?? "", clientSecret: "" });

/** A new app whole; of an old one only what was changed. */
export function appBody(fields: AppFields, app: App | null): { body: AppBody } | { error: string } {
  const name = fields.name.trim();
  const url = fields.url.trim();
  const clientId = fields.clientId.trim();
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(name) || name.toLowerCase() === "reemoat") return { error: "A name is 1 to 40 letters, digits, - or _, and not reemoat." };
  if (url === "") return { error: "Give the address." };
  if (fields.clientSecret !== "" && clientId === "") return { error: "A client secret goes with its client id." };
  if (app !== null && clientId === "" && (app.clientId ?? "") !== "") return { error: "A client id can be changed but not removed. Delete the app to start without one." };
  const before = appFields(app);
  const body: AppBody = {};
  if (app === null || name !== before.name) body.name = name;
  if (app === null || url !== before.url) body.url = url;
  if (clientId !== "" && (app === null || clientId !== before.clientId)) body.clientId = clientId;
  if (fields.clientSecret !== "") body.clientSecret = fields.clientSecret;
  return { body };
}

export interface RequestDetails {
  agent: string;
  requestId: string;
  serverId: string;
  server: string;
  scope: AccountScope;
  note: string;
}

export function requestOfRow(details: unknown): RequestDetails | null {
  const held = (details ?? {}) as Record<string, unknown>;
  const { title, requestId, serverId, server, scope, note } = held;
  if (typeof requestId !== "string" || typeof serverId !== "string" || typeof server !== "string") return null;
  return { agent: typeof title === "string" ? title : "An agent", requestId, serverId, server, scope: scope === "team" ? "team" : "personal", note: typeof note === "string" ? note : "" };
}

export type RequestAct = "connect" | "allow" | "staff_only";

/** What answers a request: allowing an account that is there, else connecting one. */
export function requestAct(scope: AccountScope, mine: Account | undefined, agentId: string, othersMachine: boolean, staff: boolean): RequestAct {
  if (scope === "team") return staff ? "connect" : "staff_only";
  return mine?.state === "active" && othersMachine && !(mine.agents ?? []).includes(agentId) ? "allow" : "connect";
}
