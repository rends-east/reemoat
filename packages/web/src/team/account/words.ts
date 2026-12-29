import { authFailure, userState, userStateText } from "../../account.js";
import type { AdminUserRow } from "../../cp.js";
import { describeAgent, deviceLine } from "../../device.js";
import type { SmtpDraft } from "../../instance.js";
import type { SessionRecord } from "../../wire.js";

/** True where a refusal is about the sign-in itself, so the page goes to the form instead of saying it. */
export const endsSession = (cause: unknown): boolean => authFailure(cause) !== null;

export const sessionName = (row: SessionRecord): string => row.deviceName ?? describeAgent(row.userAgent) ?? deviceLine(row.userAgent);

/** The server writes "unknown" where it never learned an address. */
export const sessionPlace = (row: SessionRecord): string | null => (row.ip === null || row.ip === undefined || row.ip === "unknown" ? null : row.ip);

export function findPeople(users: readonly AdminUserRow[], query: string): AdminUserRow[] {
  const wanted = query.trim().toLowerCase();
  return wanted === "" ? [...users] : users.filter((one) => one.name.toLowerCase().includes(wanted) || (one.email ?? "").toLowerCase().includes(wanted));
}

export function personBadge(user: AdminUserRow, mail: boolean): string | null {
  const state = userState(user, mail);
  return state === "disabled" ? "off" : state !== null ? userStateText(state) : user.isAdmin ? "admin" : null;
}

export type PersonAct = "limit" | "invite" | "reset" | "twoFactorOff" | "disable" | "enable" | "delete";

export const hasSecondFactor = (user: AdminUserRow): boolean => (user as AdminUserRow & { twoFactor?: boolean }).twoFactor === true;

/** What identity would take for this person: it refuses the rest, so they are not offered. */
export function personActs(user: AdminUserRow, selfId: string, mail: boolean): PersonAct[] {
  const acts: PersonAct[] = ["limit"];
  const address = typeof user.email === "string" && user.email !== "";
  if (mail && address && !user.disabled && !user.hasPassword) acts.push("invite");
  if (mail && address && !user.disabled && user.hasPassword && user.emailVerified === true) acts.push("reset");
  if (user.id !== selfId && hasSecondFactor(user)) acts.push("twoFactorOff");
  if (user.id !== selfId) acts.push(user.disabled ? "enable" : "disable", "delete");
  return acts;
}

/** An empty field is cleared, not stored: an empty string would shadow the environment. An empty password keeps the stored one. */
export function mailPatch(draft: SmtpDraft, password: string): { set: Record<string, string>; clear: string[] } {
  const wanted: Record<string, string> = {
    "smtp.host": draft.host.trim(), "smtp.port": draft.port.trim(), "smtp.security": draft.security,
    "smtp.username": draft.username.trim(), "mail.from": draft.from.trim(), "mail.public_url": draft.publicUrl.trim(),
  };
  const set: Record<string, string> = password === "" ? {} : { "smtp.password": password };
  const clear: string[] = [];
  for (const [key, value] of Object.entries(wanted)) {
    if (value === "") clear.push(key);
    else set[key] = value;
  }
  return { set, clear };
}

export const KEY_ENDS: Record<"30" | "90" | "365" | "0", string> = { "30": "30 days", "90": "90 days", "365": "365 days", "0": "Never" };

export const KEY_OPENS: Record<"full" | "read" | "write", string> = { full: "Everything", read: "Tools: read", write: "Tools: read and write" };

export const keyScopes = (opens: keyof typeof KEY_OPENS): string[] => (opens === "full" ? ["full"] : [opens === "read" ? "mcp:read" : "mcp:write"]);

export const keyOpens = (scopes: readonly string[]): string => KEY_OPENS[scopes.includes("full") ? "full" : scopes.includes("mcp:write") ? "write" : "read"];
