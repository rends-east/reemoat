import * as cp from "../../cp.js";
import { call } from "../api.js";
import type { AdminUserRow, ApiKeyRecord, DisabledAnswer, InviteAnswer, MachineLimitAnswer, NewKey, Proof, Security, SettingsAnswer } from "../../cp.js";
import type { InstanceConfig } from "../../instance.js";
import type { CreatedUser, Me, SessionRecord } from "../../wire.js";
import { createPasskey } from "../../webauthn.js";
import { demoAccount } from "../demoAccount.js";

/** What identity answers these two pages: its own routes, or the demo's stand-in. */
/** Present where this is the first factor, to be kept: they are not shown again. */
export interface Added {
  recoveryCodes?: string[];
}

export interface AccountApi {
  me(): Promise<Me>;
  config(): Promise<InstanceConfig>;
  sessions(): Promise<SessionRecord[]>;
  revokeSession(id: string, proof: Proof | undefined): Promise<unknown>;
  revokeOtherSessions(proof: Proof | undefined): Promise<number>;
  keys(): Promise<ApiKeyRecord[]>;
  mintKey(proof: Proof | undefined, wanted: NewKey): Promise<{ apiKey: string }>;
  revokeKey(id: string): Promise<unknown>;
  changePassword(proof: Proof | undefined, next: string): Promise<unknown>;
  setEmail(email: string, proof: Proof | undefined): Promise<unknown>;
  deleteAccount(proof: Proof | undefined): Promise<void>;
  users(): Promise<AdminUserRow[]>;
  createUser(name: string, isAdmin: boolean, email: string | undefined, proof: Proof | undefined): Promise<CreatedUser>;
  invite(userId: string): Promise<InviteAnswer>;
  sendReset(email: string): Promise<void>;
  setDisabled(userId: string, disabled: boolean): Promise<DisabledAnswer>;
  deleteUser(userId: string): Promise<{ name: string }>;
  setMachineLimit(userId: string, max: number): Promise<MachineLimitAnswer>;
  clearMachineLimit(userId: string): Promise<MachineLimitAnswer>;
  settings(): Promise<SettingsAnswer>;
  saveSettings(patch: { set?: Record<string, string>; clear?: string[] }): Promise<SettingsAnswer>;
  testMail(to: string | undefined): Promise<{ id: string; to: string }>;
  mailOutcome(id: string): Promise<{ sent: boolean; error: string | null } | null>;
  security(): Promise<Security>;
  proofPasskey(): Promise<Proof>;
  totpBegin(proof: Proof | undefined): Promise<{ secret: string; uri: string }>;
  totpConfirm(code: string): Promise<Added>;
  totpRemove(proof: Proof | undefined): Promise<unknown>;
  renewRecoveryCodes(proof: Proof | undefined): Promise<{ recoveryCodes: string[] }>;
  disableSecondFactor(proof: Proof | undefined): Promise<unknown>;
  addPasskey(proof: Proof | undefined, name: string): Promise<Added>;
  renamePasskey(id: string, name: string): Promise<unknown>;
  removePasskey(id: string, proof: Proof | undefined): Promise<unknown>;
  /** Answers where to send the browser; empty where there is nowhere to go. */
  googleStart(purpose: "link" | "proof", proof: Proof | undefined, to: string): Promise<{ url: string }>;
  googleUnlink(proof: Proof | undefined): Promise<unknown>;
  rename(name: string, proof?: Proof): Promise<unknown>;
  putPicture(picture: Blob): Promise<unknown>;
  removePicture(): Promise<unknown>;
  adminDisableSecondFactor(userId: string): Promise<unknown>;
}

const real: AccountApi = {
  me: cp.me,
  config: cp.instanceConfig,
  sessions: cp.sessions,
  revokeSession: cp.revokeSession,
  revokeOtherSessions: cp.revokeOtherSessions,
  keys: cp.myKeys,
  // A key held to a workspace is made through the team server, which checks the membership.
  mintKey: (proof, wanted) =>
    wanted.workspaceId === null ? cp.mintMyKey(proof, wanted) : call<{ apiKey: string }>("POST", `/workspaces/${encodeURIComponent(wanted.workspaceId)}/keys`, { ...wanted, proof }),
  revokeKey: cp.revokeMyKey,
  changePassword: cp.changePassword,
  setEmail: cp.setMyEmail,
  deleteAccount: cp.deleteAccount,
  users: cp.adminUsers,
  createUser: cp.adminCreateUser,
  invite: cp.adminInviteUser,
  sendReset: cp.requestPasswordReset,
  setDisabled: cp.adminSetDisabled,
  deleteUser: cp.adminDeleteUser,
  setMachineLimit: cp.adminSetMachineLimit,
  clearMachineLimit: cp.adminClearMachineLimit,
  settings: cp.adminSettings,
  saveSettings: cp.adminSaveSettings,
  testMail: cp.adminTestMail,
  mailOutcome: cp.adminMailOutcome,
  security: cp.security,
  proofPasskey: cp.proofPasskey,
  totpBegin: cp.totpBegin,
  totpConfirm: cp.totpConfirm,
  totpRemove: cp.totpRemove,
  renewRecoveryCodes: cp.renewRecoveryCodes,
  disableSecondFactor: cp.disableSecondFactor,
  addPasskey: async (proof, name) => {
    const begun = await cp.passkeyBegin(proof);
    return cp.passkeyFinish(begun.ceremony, name, await createPasskey(begun.options));
  },
  renamePasskey: cp.renamePasskey,
  removePasskey: cp.removePasskey,
  googleStart: cp.googleStart,
  googleUnlink: cp.googleUnlink,
  rename: cp.renameMe,
  putPicture: cp.putPicture,
  removePicture: cp.removePicture,
  adminDisableSecondFactor: cp.adminDisableSecondFactor,
};

let demo: AccountApi | null = null;

export const accountApi = (isDemo: boolean): AccountApi => (isDemo ? (demo ??= demoAccount()) : real);
