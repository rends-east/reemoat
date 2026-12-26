import type { AuthFailure } from "./account";
import { authFailure, WrongAccount } from "./account";
import type { Asking, MadeVouch, SentVouch } from "./approvals";
import { ApiError, readJson, withTimeout } from "./http";
import { parseInstanceConfig } from "./instance";
import type { CpInit } from "./native";
import {
  bindNativeCredential,
  clearNativeCredential,
  cpSend,
  deviceLabel,
  inNativeShell,
  nativeBoot,
  setNativeDevice,
} from "./native";
import { dropTrust, startTrust } from "./trust";
import { getPasskey, type CreationOptions, type PasskeyAnswer, type RequestOptions } from "./webauthn";
import type { ConfigField, InstanceConfig } from "./instance";
import type {
  AdminUser,
  CreatedMachine,
  CreatedUser,
  DeviceRecord,
  EnrollmentCode,
  IssuedToken,
  MachineLinkAnswer,
  MachinePermissions,
  HiddenMachine,
  MachineRecord,
  MachineVisibility,
  Me,
  SessionRecord,
  SessionToken,
} from "./wire";

const CREDENTIAL_STORAGE = "reemoat.credential";

/** What earlier builds left in a browser, newest first: adopted under the name above and swept, so a rename signs nobody out. */
// Never renamed with the product: with one string in both, `setSession` deletes the credential it has just written (Q7.71).
const LEGACY_STORAGE = ["remoslop.credential", "remoslop.apiKey"];

/** This browser's device on this origin. A key of its own because it outlives a sign-out: the next sign-in re-binds its row. */
const DEVICE_STORAGE = "reemoat.device";

const CP_TIMEOUT_MS = 10_000;

export type CredentialKind = "session" | "api_key";

export interface Credential {
  value: string;
  kind: CredentialKind;
}

export function credentialKind(value: string): CredentialKind {
  return value.startsWith("rk_") ? "api_key" : "session";
}

export function pickStored(
  fresh: string | null,
  legacy: string | null,
): { value: string; kind: CredentialKind; migrated: boolean } | null {
  if (fresh !== null && fresh.length > 0) {
    return { value: fresh, kind: credentialKind(fresh), migrated: false };
  }
  if (legacy !== null && legacy.length > 0) {
    return { value: legacy, kind: credentialKind(legacy), migrated: true };
  }
  return null;
}

export function authHeader(credential: Credential | null): Record<string, string> | null {
  if (credential === null) return null;
  return { authorization: `Bearer ${credential.value}` };
}

// Native: the credential lives in the OS keyring keyed by server and account, and arrives async via adoptHydratedCredential (Q1.651).
let credential: Credential | null = inNativeShell() ? null : readStoredCredential();

/** A credential adopted meanwhile is newer than the keyring's and wins. */
export function adoptHydratedCredential(value: string | null): void {
  if (value === null || credential !== null) return;
  credential = { value, kind: credentialKind(value) };
}

function readStoredCredential(): Credential | null {
  try {
    const picked = pickStored(
      window.localStorage.getItem(CREDENTIAL_STORAGE),
      LEGACY_STORAGE.map((key) => window.localStorage.getItem(key)).find(
        (value) => value !== null && value.length > 0,
      ) ?? null,
    );
    if (picked === null) return null;
    if (picked.migrated) {
      window.localStorage.setItem(CREDENTIAL_STORAGE, picked.value);
      for (const key of LEGACY_STORAGE) window.localStorage.removeItem(key);
    }
    return { value: picked.value, kind: picked.kind };
  } catch {
    return null;
  }
}

export function currentCredential(): Credential | null {
  return credential;
}

export function setSession(token: string): void {
  credential = { value: token.trim(), kind: credentialKind(token.trim()) };
  // Native: memory only. The host already filed the token against its account, and webview storage must hold no copy.
  if (inNativeShell()) return;
  try {
    window.localStorage.setItem(CREDENTIAL_STORAGE, credential.value);
    // Sweep the legacy names on every write, or the next load re-adopts a token somebody signed out of.
    for (const key of LEGACY_STORAGE) window.localStorage.removeItem(key);
  } catch {
    // See above: in-memory is a usable degraded mode, an exception here is not.
  }
}

export function clearSession(): void {
  credential = null;
  // The device is deliberately kept: signing out ends a session, not this computer's registration.
  if (inNativeShell()) {
    clearNativeCredential();
    return;
  }
  try {
    window.localStorage.removeItem(CREDENTIAL_STORAGE);
    for (const key of LEGACY_STORAGE) window.localStorage.removeItem(key);
  } catch {
    // Nothing to do; the in-memory value is already cleared.
  }
}

/** Drops only the in-memory credential, for a server switch; the keyring entry stays so switching back asks nothing (Q7.148). */
export function detachSession(): void {
  credential = null;
}

export function currentDevice(): string | null {
  if (inNativeShell()) return nativeBoot()?.deviceId ?? null;
  try {
    const held = window.localStorage.getItem(DEVICE_STORAGE);
    return held === null || held.length === 0 ? null : held;
  } catch {
    return null;
  }
}

export function deviceBound(): boolean {
  return !inNativeShell() || nativeBoot()?.deviceBound !== false;
}

export function rememberDevice(id: string): void {
  if (inNativeShell()) {
    setNativeDevice(id);
    return;
  }
  try {
    window.localStorage.setItem(DEVICE_STORAGE, id);
  } catch {
    // See `currentDevice`: in-memory-only is a working degraded mode.
  }
}

export function forgetDevice(): void {
  const held = currentDevice();
  if (held !== null) dropTrust(held);
  if (inNativeShell()) {
    setNativeDevice(null);
    return;
  }
  try {
    window.localStorage.removeItem(DEVICE_STORAGE);
  } catch {
    // Nothing to do.
  }
}

let signedOutHandler: ((failure: AuthFailure) => void) | null = null;

export function onSignedOut(handler: (failure: AuthFailure) => void): void {
  signedOutHandler = handler;
}

let passwordOwedHandler: (() => void) | null = null;

/** Told when a call is refused because the account's password must be changed first. */
export function onPasswordOwed(handler: () => void): void {
  passwordOwedHandler = handler;
}

async function cpFetch<T>(path: string, init: CpInit = {}): Promise<T> {
  // Attribute a refusal to the credential this request carried, not to whatever is current when it lands.
  const sent = credential;
  const headers = authHeader(sent);
  if (headers === null) throw new ApiError(401, "missing_api_key", "not signed in");
  if (init.body !== undefined) headers["content-type"] = "application/json";

  const response = await cpSend(path, { ...init, headers, signal: withTimeout(CP_TIMEOUT_MS) });
  try {
    return await readJson<T>(response);
  } catch (error) {
    if (ApiError.isApiError(error) && error.code === "password_change_required" && credential === sent) passwordOwedHandler?.();
    const failure = authFailure(error);
    if (failure !== null && credential === sent) {
      clearSession();
      signedOutHandler?.(failure);
    }
    throw error;
  }
}

async function publicPost<T>(path: string, body: unknown): Promise<T> {
  const response = await cpSend(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: withTimeout(CP_TIMEOUT_MS),
  });
  return await readJson<T>(response);
}

/** Parsed, never cast: the server's shape is not InstanceConfig's, and an unreadable body throws. */
export async function instanceConfig(): Promise<InstanceConfig> {
  const response = await cpSend("/v1/instance", { signal: withTimeout(CP_TIMEOUT_MS) });
  const config = parseInstanceConfig(await readJson<unknown>(response));
  if (config === null) throw new Error("this control plane described itself in a shape this client cannot read");
  return config;
}

export type RegisterAnswer =
  | { kind: "session"; session: SessionToken }
  | { kind: "sent"; expiresAt: number };

export async function register(input: {
  name: string;
  password: string;
  email?: string;
  acceptedTerms?: boolean;
}): Promise<RegisterAnswer> {
  const body = await publicPost<SessionToken & { pending: boolean; expiresAt: number }>("/v1/register", input);
  if (body.pending) return { kind: "sent", expiresAt: body.expiresAt };
  return { kind: "session", session: body };
}

export function confirmRegistration(token: string): Promise<{ user: { name: string } }> {
  return publicPost<{ user: { name: string } }>("/v1/register/confirm", { token });
}

/** Returns nothing, so no screen can reveal whether an address has an account. */
export async function requestPasswordReset(email: string): Promise<void> {
  await publicPost<{ sent: boolean }>("/v1/forgot", { email });
}

export function consumePasswordReset(token: string, newPassword: string): Promise<SessionToken & { apiKeysActive: number }> {
  return publicPost<SessionToken & { apiKeysActive: number }>("/v1/reset", { token, newPassword });
}

export class AccountAlreadyOpen extends Error {
  constructor(readonly account: string | null) {
    super("that account is already on this computer");
    this.name = "AccountAlreadyOpen";
  }
}

export interface SecondStep {
  challenge: string;
  methods: string[];
}

export type SecondAnswer = { method: "totp" | "recovery"; code: string } | { method: "passkey"; ceremony: string; credential: PasskeyAnswer };

/** Asks the person for the second factor; `failed` is why the last answer was refused, and null gives up. */
export type SecondAsker = (step: SecondStep, failed: unknown) => Promise<SecondAnswer | null>;

let secondAsker: SecondAsker | null = null;

/** The sign-in form provides it, so that a sign-in waits for the second step wherever it was started. */
export function askSecondStep(asker: SecondAsker): () => void {
  secondAsker = asker;
  return () => {
    if (secondAsker === asker) secondAsker = null;
  };
}

export class SecondStepLeft extends Error {
  constructor() {
    super("the second step was left");
    this.name = "SecondStepLeft";
  }
}

async function secondStep(error: unknown): Promise<SessionToken> {
  if (!ApiError.isApiError(error) || error.code !== "two_factor_required" || secondAsker === null) throw error;
  const step = error.detail as SecondStep | null;
  if (step === null || typeof step.challenge !== "string") throw error;
  let failed: unknown = null;
  for (;;) {
    const answer: SecondAnswer | null = await secondAsker(step, failed);
    if (answer === null) throw new SecondStepLeft();
    try {
      return await publicPost<SessionToken>("/v1/login/second", { challenge: step.challenge, ...answer });
    } catch (cause) {
      if (!ApiError.isApiError(cause) || !["invalid_code", "passkey_failed", "too_many_attempts"].includes(cause.code)) throw cause;
      failed = cause;
    }
  }
}

interface Ceremony<O> {
  ceremony: string;
  options: O;
}

export async function secondStepPasskey(challenge: string): Promise<SecondAnswer> {
  const begun = await publicPost<Ceremony<RequestOptions>>("/v1/login/second/passkey", { challenge });
  return { method: "passkey", ceremony: begun.ceremony, credential: await getPasskey(begun.options) };
}

/** A passkey alone: no name, no password, no second step. */
export async function passkeySignIn(): Promise<Me> {
  const begun = await publicPost<Ceremony<RequestOptions>>("/v1/passkey/begin", {});
  return login("", "", await publicPost<SessionToken>("/v1/passkey/finish", { ceremony: begun.ceremony, credential: await getPasskey(begun.options) }));
}

export async function googleSignIn(code: string): Promise<Me> {
  return login("", "", await publicPost<SessionToken>("/v1/google/finish", { code }).catch(secondStep));
}

/** What the account page draws of how somebody gets in. */
export interface Security {
  hasPassword: boolean;
  twoFactor: { available: boolean; on: boolean; totp: boolean; recoveryLeft: number; methods: string[] };
  passkeys: { available: boolean; limit: number; list: { id: string; name: string; createdAt: number; lastUsedAt: number | null }[] };
  google: { available: boolean; linked: { email: string | null } | null };
  picture: number | null;
}

export type Proof =
  | { kind: "password"; password: string }
  | { kind: "totp" | "recovery"; code: string }
  | { kind: "passkey"; ceremony: string; credential: PasskeyAnswer }
  | { kind: "google"; code: string };

export const security = (): Promise<Security> => cpFetch<Security>("/v1/me/security");

const send = <T>(method: string, path: string, body?: unknown): Promise<T> => cpFetch<T>(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

export async function proofPasskey(): Promise<Proof> {
  const begun = await send<Ceremony<RequestOptions>>("POST", "/v1/me/proof/passkey", {});
  return { kind: "passkey", ceremony: begun.ceremony, credential: await getPasskey(begun.options) };
}

export const totpBegin = (proof: Proof): Promise<{ secret: string; uri: string }> => send("POST", "/v1/me/two-factor/totp", { proof });
export const totpConfirm = (code: string): Promise<{ recoveryCodes?: string[] }> => send("POST", "/v1/me/two-factor/totp/confirm", { code });
export const totpRemove = (proof: Proof): Promise<unknown> => send("DELETE", "/v1/me/two-factor/totp", { proof });
export const renewRecoveryCodes = (proof: Proof): Promise<{ recoveryCodes: string[] }> => send("POST", "/v1/me/two-factor/recovery-codes", { proof });
export const disableSecondFactor = (proof: Proof): Promise<unknown> => send("POST", "/v1/me/two-factor/disable", { proof });
export const passkeyBegin = (proof: Proof): Promise<Ceremony<CreationOptions>> => send("POST", "/v1/me/passkeys/begin", { proof });
export const passkeyFinish = (ceremony: string, name: string, credential: PasskeyAnswer): Promise<{ recoveryCodes?: string[] }> =>
  send("POST", "/v1/me/passkeys", { ceremony, name, credential });
export const renamePasskey = (id: string, name: string): Promise<unknown> => send("PATCH", `/v1/me/passkeys/${encodeURIComponent(id)}`, { name });
export const removePasskey = (id: string, proof: Proof): Promise<unknown> => send("DELETE", `/v1/me/passkeys/${encodeURIComponent(id)}`, { proof });
/** Answers Google's address to go to; the cookie that binds the trip to this browser comes with it. */
export const googleStart = (purpose: "link" | "proof", proof: Proof | undefined, to: string): Promise<{ url: string }> =>
  send("POST", "/v1/me/google/start", { purpose, proof, to });
export const googleUnlink = (proof: Proof): Promise<unknown> => send("DELETE", "/v1/me/google", { proof });
export const renameMe = (name: string): Promise<{ name: string }> => send("PATCH", "/v1/me", { name });
export const removePicture = (): Promise<unknown> => send("DELETE", "/v1/me/picture");
export const pictureVersions = (ids: readonly string[]): Promise<Record<string, number>> =>
  cpFetch<{ pictures: Record<string, number> }>(`/v1/pictures?ids=${ids.map(encodeURIComponent).join(",")}`).then((answer) => answer.pictures);
export const adminDisableSecondFactor = (userId: string): Promise<unknown> => send("DELETE", `/v1/admin/users/${encodeURIComponent(userId)}/two-factor`);

/** Bytes rather than JSON, so from a browser only: the native shell's bridge carries text. */
function cpBytes(path: string, init: RequestInit): Promise<Response> {
  const headers = authHeader(credential);
  if (headers === null) throw new ApiError(401, "missing_api_key", "not signed in");
  if (init.body instanceof Blob) headers["content-type"] = init.body.type;
  return fetch(path, { ...init, headers, signal: withTimeout(CP_TIMEOUT_MS) });
}

export async function putPicture(picture: Blob): Promise<{ picture: number }> {
  return readJson<{ picture: number }>(await cpBytes("/v1/me/picture", { method: "PUT", body: picture }));
}

export async function pictureBlob(userId: string, version: number): Promise<Blob | null> {
  if (inNativeShell()) return null;
  const response = await cpBytes(`/v1/users/${encodeURIComponent(userId)}/picture?v=${version}`, {});
  return response.ok ? response.blob() : null;
}

async function passwordSession(name: string, password: string): Promise<SessionToken> {
  // Names no device: in the shell the device belongs to the account this request discovers, so registration follows in bootstrap.
  const response = await cpSend("/v1/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, password }),
    signal: withTimeout(CP_TIMEOUT_MS),
  });
  return readJson<SessionToken>(response).catch(secondStep);
}

/** `answered` is a session got another way, which is adopted the same. */
export async function login(name: string, password: string, answered?: SessionToken): Promise<Me> {
  const body = answered ?? (await passwordSession(name, password));
  if (inNativeShell()) {
    // Native: adopt only once the host answers bound; any other answer leaves the page holding nothing (Q1.651).
    const bound = await bindNativeCredential(body.token);
    if (bound.outcome === "adopted" || bound.outcome === "existing") throw new AccountAlreadyOpen(bound.account);
    if (bound.outcome === "refused") throw new WrongAccount();
    if (bound.outcome !== "bound") throw new Error("this computer did not keep that sign-in");
  }
  setSession(body.token);
  return body.user;
}

function describeDevice(): { id?: string; name: string; platform: string; publicKey?: string } | null {
  const label = deviceLabel();
  if (label === null) return null;
  const held = currentDevice();
  const key = nativeBoot()?.devicePublicKey ?? undefined;
  return {
    ...(held === null ? {} : { id: held }),
    ...label,
    ...(key === undefined ? {} : { publicKey: key }),
  };
}

/** Single-flight: a sign-in and a device_key_required mint can both call it, and two calls would register two rows. */
export function registerDevice(): Promise<string | null> {
  registering ??= registerOnce().finally(() => {
    registering = null;
  });
  return registering;
}

let registering: Promise<string | null> | null = null;

async function registerOnce(): Promise<string | null> {
  const device = describeDevice();
  if (device === null) return null;
  const body = await cpFetch<{ id: string; hasKey?: boolean }>("/v1/me/devices", {
    method: "POST",
    body: JSON.stringify(device),
  });
  rememberDevice(body.id);
  // Named for the first time, it speaks for nobody until somebody presses here; one it already was keeps what it had.
  if (device.id !== body.id) startTrust(body.id);
  noteDeviceNamed(body.id, device.name);
  return body.id;
}

const DEVICE_NAMED = "reemoat.deviceNamed.";

function noteDeviceNamed(id: string, name: string): void {
  try {
    window.localStorage.setItem(DEVICE_NAMED + id, name);
  } catch {
    // Unwritten means the next launch says the name again, which changes nothing.
  }
}

/** The server was last told another name than this device goes by now: every Android phone was "localhost" to it (Q1.665). */
export function deviceNameOwed(): boolean {
  const held = currentDevice();
  const label = deviceLabel();
  if (held === null || label === null) return false;
  try {
    return window.localStorage.getItem(DEVICE_NAMED + held) !== label.name;
  } catch {
    return false;
  }
}

export async function devices(): Promise<{ devices: DeviceRecord[]; limit: number }> {
  return await cpFetch<{ devices: DeviceRecord[]; limit: number }>("/v1/me/devices");
}

/** `current` is asked for every device but this one, by the server too (Q1.667). */
export function revokeDevice(id: string, current?: string): Promise<{ revoked: boolean; sessionsRevoked: number }> {
  return cpFetch<{ revoked: boolean; sessionsRevoked: number }>(`/v1/me/devices/${encodeURIComponent(id)}`, {
    method: "DELETE",
    body: JSON.stringify({ currentPassword: current }),
  });
}

export async function logout(): Promise<void> {
  try {
    await cpFetch<{ revoked: boolean }>("/v1/me/sessions/current", { method: "DELETE" });
  } catch {
    // Expired, an API key, or the service is down: none is a reason to stay signed in.
  } finally {
    clearSession();
  }
}

export async function changePassword(current: string | undefined, next: string): Promise<number> {
  const body = await cpFetch<{ sessionsRevoked: number }>("/v1/me/password", {
    method: "POST",
    body: JSON.stringify({ currentPassword: current, newPassword: next }),
  });
  return body.sessionsRevoked;
}

/** Every sign-in goes with the account, so the credential is dropped here rather than left for a 401 to find. */
export async function deleteAccount(current: string | undefined): Promise<void> {
  await cpFetch<{ deleted: boolean }>("/v1/me/delete", {
    method: "POST",
    body: JSON.stringify({ currentPassword: current }),
  });
  clearSession();
}

export function me(): Promise<Me> {
  return cpFetch<Me>("/v1/me");
}

export async function sessions(): Promise<SessionRecord[]> {
  const body = await cpFetch<{ sessions: SessionRecord[] }>("/v1/me/sessions");
  return body.sessions;
}

/** Somebody else's sign-in, never this one: that is `logout`, which asks for nothing. */
export function revokeSession(id: string, current: string | undefined): Promise<{ revoked: boolean }> {
  return cpFetch<{ revoked: boolean }>(`/v1/me/sessions/${encodeURIComponent(id)}`, {
    method: "DELETE",
    body: JSON.stringify({ currentPassword: current }),
  });
}

export async function revokeOtherSessions(current: string | undefined): Promise<number> {
  const body = await cpFetch<{ revokedCount: number }>("/v1/me/sessions?keepCurrent=1", {
    method: "DELETE",
    body: JSON.stringify({ currentPassword: current }),
  });
  return body.revokedCount;
}

export interface ApiKeyRecord {
  id: string;
  prefix: string;
  createdAt: number;
  revokedAt: number | null;
  lastUsedAt?: number | null;
  // The key a script reaches machines with; undefined from an older control plane, null while it holds none.
  publicKey?: string | null;
  approved?: boolean;
}

export async function myKeys(): Promise<ApiKeyRecord[]> {
  const body = await cpFetch<{ keys: ApiKeyRecord[] }>("/v1/me/keys");
  return body.keys;
}

/** Allowed on the key you hold; KeysSection then clears the credential and reloads itself (Q3.546). */
export function revokeMyKey(keyId: string): Promise<{ revoked: boolean }> {
  return cpFetch<{ revoked: boolean }>(`/v1/me/keys/${encodeURIComponent(keyId)}`, { method: "DELETE" });
}

/** `current` is undefined only for an account that has no password to give (Q1.667). */
export function mintMyKey(current: string | undefined): Promise<{ apiKey: string }> {
  return cpFetch<{ apiKey: string }>("/v1/me/keys", {
    method: "POST",
    body: JSON.stringify({ currentPassword: current }),
  });
}

/** A confirmation goes out; nothing is verified until it is used. */
export function setMyEmail(email: string, current: string | undefined): Promise<{ email: string; verified: boolean }> {
  return cpFetch<{ email: string; verified: boolean }>("/v1/me/email", {
    method: "PUT",
    body: JSON.stringify({ email, currentPassword: current }),
  });
}

export function verifyMyEmail(token: string): Promise<{ email: string; verified: boolean }> {
  return cpFetch<{ email: string; verified: boolean }>("/v1/me/email/verify", {
    method: "POST",
    body: JSON.stringify({ token }),
  });
}

export interface MachineListing {
  machines: MachineRecord[];
  /** Yours, and not shown to this device; empty from a control plane that hides none (Q1.665). */
  hidden: HiddenMachine[];
  /** Whether this device waits to be said for, and how many wait for it; null from a control plane that asks nobody. */
  approval: Approval | null;
}

export interface Approval {
  /** Null for a sign-in with no device key, about which there is nothing to say. */
  approved: boolean | null;
  waiting: number;
}

export async function machines(): Promise<MachineListing> {
  const body = await cpFetch<{ machines: MachineRecord[]; hidden?: HiddenMachine[]; approval?: Approval }>("/v1/machines");
  return { machines: body.machines, hidden: Array.isArray(body.hidden) ? body.hidden : [], approval: body.approval ?? null };
}

export interface ApprovalsAnswer {
  approved: boolean | null;
  waiting: Asking[];
  made: MadeVouch[];
}

/** Who waits to be said for, and what this device has already said. Empty to a device that is waiting itself (Q1.668). */
export function approvals(): Promise<ApprovalsAnswer> {
  return cpFetch<ApprovalsAnswer>("/v1/me/approvals");
}

export function approve(ref: string, publicKey: string, vouches: readonly SentVouch[]): Promise<{ approved: true; kept: number }> {
  return cpFetch<{ approved: true; kept: number }>("/v1/me/approvals", { method: "POST", body: JSON.stringify({ ref, publicKey, vouches }) });
}

/** Only what is named changes. The asking device is always kept on the list, so this can never hide a machine from itself. */
export function saveVisibility(
  id: string,
  patch: { mode?: MachineVisibility["mode"]; devices?: string[]; agents?: boolean | null },
): Promise<{ machineId: string; visibility: MachineVisibility }> {
  return cpFetch<{ machineId: string; visibility: MachineVisibility }>(`/v1/machines/${encodeURIComponent(id)}/visibility`, {
    method: "PUT",
    body: JSON.stringify(patch),
  });
}

/** For the computer the machine runs on, signed in under a device the list does not hold. */
export function showMachineHere(id: string): Promise<{ machineId: string; visibility: MachineVisibility }> {
  return cpFetch<{ machineId: string; visibility: MachineVisibility }>(`/v1/machines/${encodeURIComponent(id)}/visibility/me`, {
    method: "POST",
  });
}

export function renameMachine(id: string, name: string): Promise<{ id: string; name: string; owned: boolean }> {
  return cpFetch<{ id: string; name: string; owned: boolean }>(`/v1/machines/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ name }),
  });
}

export function mintEnrollment(id: string): Promise<EnrollmentCode> {
  return cpFetch<EnrollmentCode>(`/v1/machines/${encodeURIComponent(id)}/enrollments`, { method: "POST" });
}

/** Every call permanently spends one of the owner's machine slots, so check the limit first. `private` shows it to this device alone. */
export function createMachine(name: string, only: { private: boolean }): Promise<CreatedMachine> {
  return cpFetch<CreatedMachine>("/v1/machines", {
    method: "POST",
    body: JSON.stringify({ name, ...only }),
  });
}

export function revokeMachine(id: string): Promise<{
  revoked: boolean;
  enrollmentCodesInvalidated?: number;
  outstandingTokensExpireWithinSeconds?: number;
}> {
  return cpFetch(`/v1/machines/${encodeURIComponent(id)}/revoke`, { method: "POST" });
}

/** Finds or makes a link from this machine to every other one the caller owns, and mints each a fresh token. */
export async function linkMachine(id: string): Promise<MachineLinkAnswer> {
  const body = await cpFetch<MachineLinkAnswer>(`/v1/machines/${encodeURIComponent(id)}/links`, {
    method: "POST",
  });
  // Only well-typed policy is carried on, so a daemon is never handed a messaging value it would misread.
  return {
    links: body.links,
    ...(typeof body.messaging === "boolean" ? { messaging: body.messaging } : {}),
    ...(typeof body.isolated === "boolean" ? { isolated: body.isolated } : {}),
    ...(typeof body.policyAt === "number" && Number.isFinite(body.policyAt) ? { policyAt: body.policyAt } : {}),
  };
}

/** The account's switch for messages between agents, every machine it owns included. Q2.244. */
export function saveAccountPermissions(agentMessaging: boolean): Promise<{ agentMessaging: boolean; policyAt: number }> {
  return cpFetch<{ agentMessaging: boolean; policyAt: number }>("/v1/me/permissions", {
    method: "PUT",
    body: JSON.stringify({ agentMessaging }),
  });
}

/** One machine's own switches, only the ones named; the answer is that machine's, never the account's. */
export function saveMachinePermissions(
  id: string,
  patch: { agentMessaging?: boolean; isolated?: boolean },
): Promise<MachinePermissions> {
  return cpFetch<MachinePermissions>(`/v1/machines/${encodeURIComponent(id)}/permissions`, {
    method: "PUT",
    body: JSON.stringify(patch),
  });
}

export function mintToken(machine: string): Promise<IssuedToken> {
  return cpFetch<IssuedToken>("/v1/tokens", {
    method: "POST",
    body: JSON.stringify({ machine }),
  });
}

export interface AdminUserRow extends AdminUser {
  machines?: number;
  machineLimit?: number;
  machineLimitSource?: "default" | "override";
  machineLimitDefault?: number;
  machinesOverLimit?: number;
}

export interface MachineLimitAnswer {
  userId: string;
  maxMachines: number;
  source: "default" | "user";
  instanceDefault: number;
  owned: number;
  suspended: { id: string; label: string }[];
}

/** Clearing is its own verb: 0 and no override mean opposite things. */
export function adminSetMachineLimit(userId: string, maxMachines: number): Promise<MachineLimitAnswer> {
  return cpFetch<MachineLimitAnswer>(`/v1/admin/users/${encodeURIComponent(userId)}/machine-limit`, {
    method: "PUT",
    body: JSON.stringify({ maxMachines }),
  });
}

/** A boolean only: nothing ever draws the key or any part of it. */
export async function adminHasProvisioningKey(): Promise<boolean> {
  const body = await cpFetch<{ minted: boolean }>("/v1/admin/provisioning-key");
  return body.minted;
}

export function adminMintProvisioningKey(): Promise<{ key: string }> {
  return cpFetch("/v1/admin/provisioning-key", { method: "POST" });
}

export function adminClearMachineLimit(userId: string): Promise<MachineLimitAnswer> {
  return cpFetch<MachineLimitAnswer>(`/v1/admin/users/${encodeURIComponent(userId)}/machine-limit`, {
    method: "DELETE",
  });
}

export async function adminUsers(): Promise<AdminUserRow[]> {
  const body = await cpFetch<{ users: AdminUserRow[] }>("/v1/admin/users");
  return body.users;
}

export function adminCreateUser(name: string, isAdmin: boolean, email?: string, current?: string): Promise<CreatedUser> {
  const address = email?.trim();
  return cpFetch<CreatedUser>("/v1/admin/users", {
    method: "POST",
    body: JSON.stringify({ name, isAdmin, email: address === "" ? undefined : address, currentPassword: current }),
  });
}

export interface DisabledAnswer {
  disabled: boolean;
  sessionsRevoked?: number;
  enrollmentCodesInvalidated?: number;
  outstandingTokensExpireWithinSeconds?: number;
}

export function adminSetDisabled(userId: string, disabled: boolean): Promise<DisabledAnswer> {
  return cpFetch<DisabledAnswer>(
    `/v1/admin/users/${encodeURIComponent(userId)}/${disabled ? "disable" : "enable"}`,
    { method: "POST" },
  );
}

export interface InviteAnswer {
  email: string;
  mailQueued: boolean;
  expiresAt: number;
}

export function adminInviteUser(userId: string): Promise<InviteAnswer> {
  return cpFetch<InviteAnswer>(`/v1/admin/users/${encodeURIComponent(userId)}/invite`, { method: "POST" });
}

export function adminDeleteUser(userId: string): Promise<{
  name: string;
  machinesRevoked: number;
  enrollmentCodesInvalidated?: number;
}> {
  return cpFetch(`/v1/admin/users/${encodeURIComponent(userId)}`, { method: "DELETE" });
}

export interface MailDelivery {
  pending: number;
  failed: number;
  oldestPendingMs: number | null;
  lastError: string | null;
  lastFailedAt: number | null;
  paused: boolean;
}

export interface SettingsAnswer {
  settings: ConfigField[];
  mail: { configured: boolean; problems: string[]; delivery?: MailDelivery };
  registration: { enabled: boolean; requiresEmail: boolean };
}

export function adminSettings(): Promise<SettingsAnswer> {
  return cpFetch<SettingsAnswer>("/v1/admin/settings");
}

/** Clearing is its own verb because an empty string is a real value; every value is a string. */
export function adminSaveSettings(input: {
  set?: Record<string, string>;
  clear?: string[];
}): Promise<SettingsAnswer> {
  return cpFetch<SettingsAnswer>("/v1/admin/settings", { method: "PUT", body: JSON.stringify(input) });
}

export function adminTestMail(to?: string): Promise<{ id: string; to: string }> {
  return cpFetch<{ id: string; to: string }>("/v1/admin/settings/test", {
    method: "POST",
    body: JSON.stringify(to === undefined ? {} : { to }),
  });
}
