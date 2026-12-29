import { ApiError } from "../http.js";
import type { AdminUserRow, ApiKeyRecord, Proof, Security, SettingsAnswer } from "../cp.js";
import { domainsProblem, type ConfigField } from "../instance.js";
import type { Me, SessionRecord } from "../wire.js";
import type { AccountApi } from "./account/api.js";
import { ME } from "./demoData.js";

const DAY = 86_400_000;
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";
const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile Safari/604.1";

/** Identity's answers behind `?demo=1`; the password it takes is any but "wrong", the code any six digits but zeros. */
export function demoAccount(): AccountApi {
  const now = Date.now();
  const me: Me = { id: ME, name: ME, isAdmin: true, hasPassword: true, passwordChangedAt: now - 40 * DAY, email: `${ME.toLowerCase()}@example.com`, emailVerified: true, via: "session" };
  let sessions: SessionRecord[] = [
    { id: "s_here", createdAt: now - 3 * DAY, expiresAt: now + 27 * DAY, lastSeenAt: now, ip: "192.168.1.20", userAgent: MAC, current: true },
    { id: "s_phone", createdAt: now - 9 * DAY, expiresAt: now + 21 * DAY, lastSeenAt: now - 2 * 3_600_000, ip: "10.0.0.7", userAgent: PHONE, deviceName: "Pocket phone", current: false },
    { id: "s_old", createdAt: now - 25 * DAY, expiresAt: now + 5 * DAY, lastSeenAt: now - 12 * DAY, ip: "unknown", userAgent: null, current: false },
  ];
  const keys: ApiKeyRecord[] = [{ id: "k_1", prefix: "7f3a91c2", createdAt: now - 60 * DAY, revokedAt: null, lastUsedAt: now - DAY, name: "Laptop script", scopes: ["full"], workspaceId: null, expiresAt: null, expired: false }];
  const person = (id: string, name: string, more: Partial<AdminUserRow> = {}): AdminUserRow => ({
    id, name, isAdmin: false, createdAt: now - 30 * DAY, disabled: false, hasPassword: true, sessions: 1, email: `${name.toLowerCase()}@example.com`, emailVerified: true,
    machines: 1, machineLimit: 5, machineLimitSource: "default", machineLimitDefault: 5, machinesOverLimit: 0, ...more,
  });
  let users: AdminUserRow[] = [
    person(ME, ME, { isAdmin: true, machines: 3 }),
    person("u_mira", "Mira", { machines: 2 }),
    person("u_tom", "Tom", { hasPassword: false, emailVerified: false, sessions: 0, machines: 0 }),
    person("u_ana", "Ana", { disabled: true, email: null, emailVerified: false }),
    Object.assign(person("u_kai", "Kai"), { twoFactor: true }),
  ];
  const stored = new Map<string, string>([
    ["registration.enabled", "false"], ["machines.per_user", "5"], ["smtp.host", "smtp.example.com"], ["smtp.port", "587"],
    ["smtp.security", "starttls"], ["smtp.username", "post@example.com"], ["smtp.password", "secret"], ["mail.from", "post@example.com"], ["mail.public_url", "https://team.example.com"],
  ]);
  const KEYS = ["machines.per_user", "registration.enabled", "registration.email_domains", "mail.from", "mail.public_url", "smtp.host", "smtp.port", "smtp.security", "smtp.username", "smtp.password"];
  // `?mail=none`: no mail set, and the public address comes from the environment.
  const env = new Map<string, string>();
  if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("mail") === "none") {
    for (const key of [...stored.keys()]) if (/^(smtp|mail)\./.test(key)) stored.delete(key);
    env.set("mail.public_url", "https://team.example.com");
  }
  const read = (key: string): string | undefined => stored.get(key) ?? env.get(key);
  const missing = (): string[] => [
    ...(["smtp.host", "mail.from"] as const).filter((key) => read(key) === undefined).map((key) => `${key} is not set`),
    ...(read("mail.public_url") === undefined ? ["mail.public_url is not set, so links in messages would have nowhere to point"] : []),
    ...(read("smtp.username") === undefined ? ["smtp.username is not set — most servers want the full mailbox address"] : []),
    ...(read("smtp.password") === undefined ? ["smtp.password is not set"] : []),
  ];
  const settings = (): SettingsAnswer => ({
    settings: KEYS.map((key): ConfigField => {
      const secret = key === "smtp.password";
      const value = read(key);
      const source = stored.has(key) ? "database" : env.has(key) ? "environment" : "unset";
      return { key, secret, value: secret ? null : (value ?? null), ...(secret && { set: value !== undefined }), source, envName: key.toUpperCase().replace(".", "_"), envSet: env.has(key) };
    }),
    mail: { configured: missing().length === 0, problems: missing() },
    registration: { enabled: stored.get("registration.enabled") === "true", requiresEmail: missing().length === 0 },
  });
  let serial = 0;
  // `?second=1`: the account already has its second step.
  let totp = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("second") === "1";
  let recoveryLeft = totp ? 10 : 0;
  let linked: { email: string | null } | null = null;
  let picture: number | null = null;
  let passkeys: Security["passkeys"]["list"] = [];
  const factor = (): boolean => totp || passkeys.length > 0;
  const codes = (): string[] => {
    recoveryLeft = 10;
    return Array.from({ length: 10 }, (_, index) => `demo${index}-code${index}`);
  };
  const firstFactor = (): { recoveryCodes?: string[] } => (factor() ? {} : { recoveryCodes: codes() });
  const prove = (proof: Proof | undefined): void => {
    if (factor()) {
      const methods = [...(totp ? ["totp"] : []), ...(passkeys.length > 0 ? ["passkey"] : []), "recovery"];
      if (proof?.kind !== "totp" && proof?.kind !== "recovery" && proof?.kind !== "passkey") throw new ApiError(403, "proof_required", "confirm it is you first", { methods });
      if (proof.kind === "totp" && (!/^\d{6}$/.test(proof.code) || proof.code === "000000")) throw new ApiError(403, "invalid_code", "that code was not accepted");
      if (proof.kind === "recovery" && proof.code === "wrong") throw new ApiError(403, "invalid_code", "that code was not accepted");
      return;
    }
    if (proof?.kind !== "password" || proof.password === "") throw new ApiError(400, "password_required", "this needs your current password");
    if (proof.password === "wrong") throw new ApiError(401, "invalid_password", "that is not your current password");
  };
  const userOf = (id: string): AdminUserRow => {
    const found = users.find((one) => one.id === id);
    if (found === undefined) throw new ApiError(404, "user_not_found", "no such user");
    return found;
  };
  const limited = (user: AdminUserRow, max: number, source: "default" | "user") => {
    Object.assign(user, { machineLimit: max, machineLimitSource: source === "user" ? "override" : "default", machinesOverLimit: Math.max(0, (user.machines ?? 0) - max) });
    return { userId: user.id, maxMachines: max, source, instanceDefault: 5, owned: user.machines ?? 0, suspended: [] };
  };

  return {
    me: async () => ({ ...me }),
    config: async () => ({ registration: stored.get("registration.enabled") === "true" ? "open" : "off", email: missing().length === 0, source: null, catalogue: null, legal: false }),
    sessions: async () => sessions.map((one) => ({ ...one })),
    revokeSession: async (id, proof) => {
      prove(proof);
      sessions = sessions.filter((one) => one.id !== id);
    },
    revokeOtherSessions: async (proof) => {
      prove(proof);
      const ended = sessions.filter((one) => !one.current).length;
      sessions = sessions.filter((one) => one.current);
      return ended;
    },
    keys: async () => keys.map((one) => ({ ...one })),
    mintKey: async (proof, wanted) => {
      prove(proof);
      const prefix = `d3m0${String((serial += 1)).padStart(4, "0")}`;
      const expiresAt = wanted.days === 0 ? null : Date.now() + wanted.days * DAY;
      keys.push({ id: `k_new${serial}`, prefix, createdAt: Date.now(), revokedAt: null, lastUsedAt: null, name: wanted.name, scopes: wanted.scopes, workspaceId: wanted.workspaceId, expiresAt, expired: false });
      return { apiKey: `rk_${prefix}_demo-secret-shown-once` };
    },
    revokeKey: async (id) => {
      const key = keys.find((one) => one.id === id);
      if (key !== undefined) key.revokedAt = Date.now();
    },
    changePassword: async (proof) => {
      prove(proof);
      me.passwordChangedAt = Date.now();
      sessions = sessions.filter((one) => one.current);
    },
    setEmail: async (email, proof) => {
      prove(proof);
      Object.assign(me, { email, emailVerified: false });
    },
    deleteAccount: async (proof) => prove(proof),
    users: async () => users.map((one) => ({ ...one })),
    createUser: async (name, isAdmin, email, proof) => {
      if (isAdmin) prove(proof);
      if (users.some((one) => one.name === name)) throw new ApiError(409, "user_exists", "a user with that name already exists");
      const invited = (email ?? "") !== "";
      const id = `u_new${(serial += 1)}`;
      users.push(person(id, name, { isAdmin, hasPassword: !invited, mustChangePassword: !invited, email: invited ? (email ?? null) : null, emailVerified: false, sessions: 0, machines: 0 }));
      return { id, name, isAdmin, invited, ...(invited ? { email: email ?? "" } : { password: "demo-password-shown-once" }) };
    },
    invite: async (id) => ({ email: userOf(id).email ?? "", mailQueued: true, expiresAt: Date.now() + 7 * DAY }),
    sendReset: async () => {},
    setDisabled: async (id, disabled) => {
      userOf(id).disabled = disabled;
      return { disabled };
    },
    deleteUser: async (id) => {
      const { name } = userOf(id);
      users = users.filter((one) => one.id !== id);
      return { name };
    },
    setMachineLimit: async (id, max) => limited(userOf(id), max, "user"),
    clearMachineLimit: async (id) => limited(userOf(id), 5, "default"),
    settings: async () => settings(),
    saveSettings: async (patch) => {
      const wrong = domainsProblem(patch.set?.["registration.email_domains"] ?? "");
      if (wrong !== null) throw new ApiError(400, "bad_request", "registration.email_domains takes domains, such as example.com");
      for (const [key, value] of Object.entries(patch.set ?? {})) stored.set(key, value);
      for (const key of patch.clear ?? []) stored.delete(key);
      return settings();
    },
    testMail: async (to) => {
      const address = to ?? me.email ?? "";
      if (!/^[^@\s]+@[^@\s]+$/.test(address)) throw new ApiError(400, "bad_request", "that is not an email address");
      return { id: `mail_${(serial += 1)}`, to: address };
    },
    mailOutcome: async () => ({ sent: true, error: null }),
    security: async (): Promise<Security> => ({
      hasPassword: true,
      twoFactor: { available: true, on: factor(), totp, recoveryLeft: factor() ? recoveryLeft : 0, methods: [...(totp ? ["totp"] : []), ...(passkeys.length > 0 ? ["passkey"] : []), ...(factor() ? ["recovery"] : [])] },
      passkeys: { available: false, limit: 20, list: passkeys.map((one) => ({ ...one })) },
      google: { available: true, linked },
      picture,
    }),
    proofPasskey: async () => ({ kind: "passkey", ceremony: "demo", credential: { id: "demo", response: {} } }),
    totpBegin: async (proof) => {
      prove(proof);
      const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
      return { secret, uri: `otpauth://totp/Reemoat:${me.name}?secret=${secret}&issuer=Reemoat` };
    },
    totpConfirm: async (code) => {
      if (!/^\d{6}$/.test(code)) throw new ApiError(403, "invalid_code", "that code is not right");
      const added = firstFactor();
      totp = true;
      return added;
    },
    totpRemove: async (proof) => {
      prove(proof);
      totp = false;
    },
    renewRecoveryCodes: async (proof) => {
      prove(proof);
      return { recoveryCodes: codes() };
    },
    disableSecondFactor: async (proof) => {
      prove(proof);
      totp = false;
      passkeys = [];
    },
    addPasskey: async (proof, name) => {
      prove(proof);
      const added = firstFactor();
      passkeys.push({ id: `pk_${(serial += 1)}`, name, createdAt: Date.now(), lastUsedAt: null });
      return added;
    },
    renamePasskey: async (id, name) => {
      passkeys = passkeys.map((one) => (one.id === id ? { ...one, name } : one));
    },
    removePasskey: async (id, proof) => {
      prove(proof);
      passkeys = passkeys.filter((one) => one.id !== id);
    },
    googleStart: async (purpose, proof) => {
      if (purpose === "link") {
        prove(proof);
        linked = { email: me.email ?? null };
      }
      return { url: "" };
    },
    googleUnlink: async (proof) => {
      prove(proof);
      linked = null;
    },
    rename: async (name, proof) => {
      prove(proof);
      if (users.some((one) => one.name === name && one.id !== ME)) throw new ApiError(409, "name_taken", "that name is taken");
      Object.assign(me, { name });
      userOf(ME).name = name;
      return { name };
    },
    putPicture: async () => {
      picture = (picture ?? 0) + 1;
      return { picture };
    },
    removePicture: async () => {
      picture = null;
    },
    adminDisableSecondFactor: async (id) => {
      Object.assign(userOf(id), { twoFactor: false });
    },
  };
}
