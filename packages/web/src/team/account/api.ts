import * as cp from "../../cp.js";
import type { AdminUserRow, ApiKeyRecord, DisabledAnswer, InviteAnswer, MachineLimitAnswer, SettingsAnswer } from "../../cp.js";
import type { InstanceConfig } from "../../instance.js";
import type { CreatedUser, Me, SessionRecord } from "../../wire.js";
import { demoAccount } from "../demoAccount.js";

/** What identity answers these two pages: its own routes, or the demo's stand-in. */
export interface AccountApi {
  me(): Promise<Me>;
  config(): Promise<InstanceConfig>;
  sessions(): Promise<SessionRecord[]>;
  revokeSession(id: string, current: string | undefined): Promise<unknown>;
  revokeOtherSessions(current: string | undefined): Promise<number>;
  keys(): Promise<ApiKeyRecord[]>;
  mintKey(current: string | undefined): Promise<{ apiKey: string }>;
  revokeKey(id: string): Promise<unknown>;
  changePassword(current: string | undefined, next: string): Promise<unknown>;
  setEmail(email: string, current: string | undefined): Promise<unknown>;
  deleteAccount(current: string | undefined): Promise<void>;
  users(): Promise<AdminUserRow[]>;
  createUser(name: string, isAdmin: boolean, email: string | undefined, current: string | undefined): Promise<CreatedUser>;
  invite(userId: string): Promise<InviteAnswer>;
  sendReset(email: string): Promise<void>;
  setDisabled(userId: string, disabled: boolean): Promise<DisabledAnswer>;
  deleteUser(userId: string): Promise<{ name: string }>;
  setMachineLimit(userId: string, max: number): Promise<MachineLimitAnswer>;
  clearMachineLimit(userId: string): Promise<MachineLimitAnswer>;
  settings(): Promise<SettingsAnswer>;
  saveSettings(patch: { set?: Record<string, string>; clear?: string[] }): Promise<SettingsAnswer>;
  testMail(to: string | undefined): Promise<{ to: string }>;
  hasProvisioningKey(): Promise<boolean>;
  mintProvisioningKey(): Promise<{ key: string }>;
}

const real: AccountApi = {
  me: cp.me,
  config: cp.instanceConfig,
  sessions: cp.sessions,
  revokeSession: cp.revokeSession,
  revokeOtherSessions: cp.revokeOtherSessions,
  keys: cp.myKeys,
  mintKey: cp.mintMyKey,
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
  hasProvisioningKey: cp.adminHasProvisioningKey,
  mintProvisioningKey: cp.adminMintProvisioningKey,
};

let demo: AccountApi | null = null;

export const accountApi = (isDemo: boolean): AccountApi => (isDemo ? (demo ??= demoAccount()) : real);
