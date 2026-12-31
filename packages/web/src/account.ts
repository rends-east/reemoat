import { ApiError } from "./http";

export type AuthFailure = "credentials" | "disabled" | "expired" | "device_revoked";

export function authFailure(error: unknown): AuthFailure | null {
  if (!ApiError.isApiError(error)) return null;
  if (error.status === 403) {
    return error.code === "user_disabled" ? "disabled" : null;
  }
  if (error.status !== 401) return null;
  if (error.code === "invalid_password" || error.code === "invalid_login") return null;
  if (error.code === "session_expired") return "expired";
  if (error.code === "device_revoked") return "device_revoked";
  return "credentials";
}

export function retryAfter(error: unknown): number | null {
  if (!ApiError.isApiError(error)) return null;
  const detail = error.detail as { retryAfterSeconds?: unknown } | null;
  const seconds = detail?.retryAfterSeconds;
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) return null;
  return Math.ceil(seconds);
}

export function waitText(seconds: number): string {
  if (seconds < 60) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

export function tooManyAttemptsText(error: unknown): string {
  const seconds = retryAfter(error);
  if (seconds === null) return "Too many attempts. Wait a moment and try again.";
  return `Too many attempts. Wait ${waitText(seconds)} and try again.`;
}

export function signedOutText(failure: AuthFailure): string {
  switch (failure) {
    case "expired":
      return "Your session expired. Sign in again.";
    case "disabled":
      return "This account has been disabled.";
    case "credentials":
      return "You were signed out. Sign in again.";
    case "device_revoked":
      return "This device was signed out and retired. Sign in again to use it.";
  }
}

export const CONTROL_PLANE_UNREACHABLE = "Cannot reach the server.";

export function signInError(error: unknown): string {
  if (!ApiError.isApiError(error)) {
    return `${CONTROL_PLANE_UNREACHABLE} This is not your password.`;
  }
  switch (error.code) {
    case "invalid_login":
      return "Those sign-in details do not match.";
    case "user_disabled":
      return "This account has been disabled.";
    case "too_many_attempts":
      return tooManyAttemptsText(error);
    default:
      return error.message;
  }
}

export function signInReady(name: string, password: string): boolean {
  return name.trim().length > 0 && password.length > 0;
}

export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 256;

export type PasswordProblem = "too_short" | "too_long" | "mismatch" | "unchanged";

export function passwordProblem(current: string, next: string, confirm: string): PasswordProblem | null {
  if (next.length < PASSWORD_MIN) return "too_short";
  if (next.length > PASSWORD_MAX) return "too_long";
  if (current.length > 0 && next === current) return "unchanged";
  if (next !== confirm) return "mismatch";
  return null;
}

export function passwordProblemText(problem: PasswordProblem): string {
  switch (problem) {
    case "too_short":
      return `At least ${PASSWORD_MIN} characters.`;
    case "too_long":
      return `At most ${PASSWORD_MAX} characters.`;
    case "mismatch":
      return "Those do not match.";
    case "unchanged":
      return "That is the password you already have.";
  }
}

export function linkError(error: unknown): string {
  if (!ApiError.isApiError(error)) return CONTROL_PLANE_UNREACHABLE;
  switch (error.code) {
    case "token_unusable":
      return "This link no longer works. It may have been used already, or it may have expired — ask for a new one.";
    case "email_taken":
      return "Somebody else confirmed that address first. Sign in with the account that has it, or use another address.";
    case "name_taken":
      return "Somebody took that name while this link was waiting. Sign up again with a different one.";
    case "user_disabled":
      return "This account has been disabled.";
    case "weak_password":
      return error.message;
    case "too_many_attempts":
      return tooManyAttemptsText(error);
    default:
      return error.message;
  }
}

export function registerError(error: unknown): string {
  if (!ApiError.isApiError(error)) return CONTROL_PLANE_UNREACHABLE;
  switch (error.code) {
    case "name_taken":
      return "Somebody already has that name. Pick another.";
    case "registration_disabled":
      return "This server does not accept new accounts.";
    case "weak_password":
      return error.message;
    case "too_many_attempts":
      return tooManyAttemptsText(error);
    case "terms_not_accepted":
      return "Tick the box to say you agree, then try again.";
    default:
      return error.message;
  }
}

export type UserState = "disabled" | "no_password" | "temporary_password" | "unverified_email" | null;

export function userState(
  user: { disabled: boolean; hasPassword: boolean; mustChangePassword?: boolean; emailVerified?: boolean; email?: string | null },
  emailEnabled: boolean,
): UserState {
  if (user.disabled) return "disabled";
  if (!user.hasPassword) return "no_password";
  if (user.mustChangePassword === true) return "temporary_password";
  if (emailEnabled && typeof user.email === "string" && user.email.length > 0 && user.emailVerified !== true) {
    return "unverified_email";
  }
  return null;
}

export function userStateText(state: NonNullable<UserState>): string {
  switch (state) {
    case "disabled":
      return "disabled";
    case "no_password":
      return "no password";
    case "temporary_password":
      return "temporary password";
    case "unverified_email":
      return "unconfirmed email";
  }
}

export function changePasswordError(error: unknown): string {
  if (!ApiError.isApiError(error)) return CONTROL_PLANE_UNREACHABLE;
  switch (error.code) {
    case "invalid_password":
      return "That is not your current password.";
    case "password_required":
      return "This needs your current password.";
    case "proof_required":
      return "Confirm it is you first.";
    case "invalid_code":
      return "That code was not accepted.";
    case "passkey_failed":
      return "That passkey was not accepted.";
    case "too_many_attempts":
      return tooManyAttemptsText(error);
    default:
      return error.message;
  }
}

export function deleteAccountError(error: unknown): string {
  if (!ApiError.isApiError(error)) return CONTROL_PLANE_UNREACHABLE;
  switch (error.code) {
    case "invalid_password":
      return "That is not your current password.";
    case "too_many_attempts":
      return tooManyAttemptsText(error);
    case "last_admin":
      return "You are this server's only admin. Add another before deleting this account.";
    case "sole_owner":
      return "This account is the only owner of a workspace. Make somebody else an owner there first.";
    default:
      return error.status === 404 ? "This server cannot delete an account yet." : error.message;
  }
}

export function thisBrowsersKey(
  credential: { value: string; kind: "session" | "api_key" } | null,
  prefix: string,
): boolean {
  return credential !== null && credential.kind === "api_key" && credential.value.slice(3, 11) === prefix;
}

export function ageText(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return "<1m";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 60) return `${days}d`;
  const months = Math.round(days / 30);
  if (months < 24) return `${months}mo`;
  return `${Math.round(days / 365)}y`;
}

export function orderKeys<K extends { createdAt: number; revokedAt: number | null }>(keys: readonly K[]): K[] {
  const live = keys.filter((key) => key.revokedAt === null).sort((a, b) => b.createdAt - a.createdAt);
  const dead = keys.filter((key) => key.revokedAt !== null).sort((a, b) => b.createdAt - a.createdAt);
  return [...live, ...dead];
}

export const REVOKED_KEY_NOTICE = "reemoat.revokedKey";

export function revokedKeyNotice(prefix: string): string {
  return `Key rk_${prefix}… revoked. Sign in again.`;
}

export interface NoticeStorage {
  getItem(name: string): string | null;
  setItem(name: string, value: string): void;
  removeItem(name: string): void;
}

export function rememberRevokedKey(storage: NoticeStorage, prefix: string): void {
  storage.setItem(REVOKED_KEY_NOTICE, prefix);
}

export function peekRevokedKeyNotice(storage: NoticeStorage): string | null {
  const prefix = storage.getItem(REVOKED_KEY_NOTICE);
  if (prefix === null || prefix.length === 0) return null;
  return revokedKeyNotice(prefix);
}

export function clearRevokedKeyNotice(storage: NoticeStorage): void {
  storage.removeItem(REVOKED_KEY_NOTICE);
}
