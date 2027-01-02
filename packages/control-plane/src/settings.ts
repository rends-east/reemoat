import type { DatabaseSync } from "node:sqlite";
import { checkEmailAddress } from "./mail/address.js";
import { MAX_MACHINES_PER_USER } from "./machines.js";

export const SETTING_KEYS = [
  "machines.per_user",
  "registration.enabled",
  "registration.email_domains",
  "mail.from",
  "mail.from_name",
  "mail.reply_to",
  "mail.public_url",
  "smtp.host",
  "smtp.port",
  "smtp.security",
  "smtp.username",
  "smtp.password",
  "smtp.auth",
  "smtp.tls_reject_unauthorized",
] as const;

export type SettingKey = (typeof SETTING_KEYS)[number];

export const SECRET_SETTING_KEYS: ReadonlySet<SettingKey> = new Set<SettingKey>(["smtp.password"]);

export function isSettingKey(value: string): value is SettingKey {
  return (SETTING_KEYS as readonly string[]).includes(value);
}

export function envNameFor(key: SettingKey): string {
  return `REEMOAT_CP_${key.replace(/\./g, "_").toUpperCase()}`;
}

export type SettingSource = "database" | "environment" | "unset";

export interface Resolved {
  value: string | null;
  source: SettingSource;
}

interface SettingStatements {
  read: ReturnType<DatabaseSync["prepare"]>;
  all: ReturnType<DatabaseSync["prepare"]>;
  write: ReturnType<DatabaseSync["prepare"]>;
  clear: ReturnType<DatabaseSync["prepare"]>;
}

const settingStatements = new WeakMap<DatabaseSync, SettingStatements>();

function statements(db: DatabaseSync): SettingStatements {
  let held = settingStatements.get(db);
  if (held === undefined) {
    held = {
      read: db.prepare("SELECT value FROM instance_settings WHERE key = ?"),
      all: db.prepare("SELECT key, value FROM instance_settings"),
      write: db.prepare(
        "INSERT INTO instance_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) " +
          "ON CONFLICT(key) DO UPDATE SET value = excluded.value, " +
          "updated_at = excluded.updated_at, updated_by = excluded.updated_by",
      ),
      clear: db.prepare("DELETE FROM instance_settings WHERE key = ?"),
    };
    settingStatements.set(db, held);
  }
  return held;
}

export function readSetting(db: DatabaseSync, key: SettingKey): Resolved {
  const row = statements(db).read.get(key);
  if (row !== undefined) return { value: String(row["value"]), source: "database" };
  const fromEnv = (process.env[envNameFor(key)] ?? "").trim();
  if (fromEnv.length > 0) return { value: fromEnv, source: "environment" };
  return { value: null, source: "unset" };
}

export function readString(db: DatabaseSync, key: SettingKey): string | null {
  return readSetting(db, key).value;
}

export function readBoolean(db: DatabaseSync, key: SettingKey, fallback: boolean): boolean {
  const raw = readSetting(db, key).value;
  if (raw === null) return fallback;
  if (raw === "true") return true;
  if (raw === "false") return false;
  return fallback;
}

export function readPort(db: DatabaseSync, key: SettingKey, fallback: number): number {
  return readInteger(db, key, fallback, 1, 65535);
}

export function readInteger(
  db: DatabaseSync,
  key: SettingKey,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = readSetting(db, key).value;
  if (raw === null) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return fallback;
  return parsed;
}

export function readEnum<T extends string>(
  db: DatabaseSync,
  key: SettingKey,
  allowed: readonly T[],
  fallback: T,
): T {
  const raw = readSetting(db, key).value;
  if (raw === null) return fallback;
  return (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
}

export function writeSetting(
  db: DatabaseSync,
  key: SettingKey,
  value: string,
  updatedBy: string | null,
  now = Date.now(),
): void {
  statements(db).write.run(key, value, now, updatedBy);
}

export function clearSetting(db: DatabaseSync, key: SettingKey): boolean {
  return Number(statements(db).clear.run(key).changes) === 1;
}

export const SMTP_SECURITIES = ["implicit_tls", "starttls", "plaintext"] as const;
export type SmtpSecurity = (typeof SMTP_SECURITIES)[number];

export const SMTP_AUTHS = ["plain", "login", "none"] as const;
export type SmtpAuth = (typeof SMTP_AUTHS)[number];

const DOMAIN = /^(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?\.)+[\p{L}\p{N}-]{2,63}$/u;

export function checkSettingValue(key: SettingKey, value: string): string | null {
  if (value.length > 2048) return `${key} is too long`;
  if (/[\x00-\x1f\x7f]/.test(value)) return `${key} may not contain control characters`;

  switch (key) {
    case "machines.per_user": {
      const parsed = Number.parseInt(value, 10);
      return Number.isInteger(parsed) &&
        String(parsed) === value.trim() &&
        parsed >= 0 &&
        parsed <= MAX_MACHINES_PER_USER
        ? null
        : `machines.per_user must be a whole number between 0 and ${MAX_MACHINES_PER_USER}`;
    }
    case "registration.enabled":
      return value === "true" || value === "false" ? null : "registration.enabled must be 'true' or 'false'";
    case "smtp.tls_reject_unauthorized":
      return value === "true" || value === "false"
        ? null
        : "smtp.tls_reject_unauthorized must be 'true' or 'false'";
    case "smtp.port": {
      const parsed = Number.parseInt(value, 10);
      return Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535
        ? null
        : "smtp.port must be a number between 1 and 65535";
    }
    case "smtp.security":
      return (SMTP_SECURITIES as readonly string[]).includes(value)
        ? null
        : `smtp.security must be one of ${SMTP_SECURITIES.join(", ")}`;
    case "smtp.auth":
      return (SMTP_AUTHS as readonly string[]).includes(value)
        ? null
        : `smtp.auth must be one of ${SMTP_AUTHS.join(", ")}`;
    case "mail.public_url": {
      let parsed: URL;
      try {
        parsed = new URL(value);
      } catch {
        return "mail.public_url must be an absolute URL";
      }
      return parsed.protocol === "http:" || parsed.protocol === "https:"
        ? null
        : "mail.public_url must be http or https";
    }
    case "mail.from":
    case "mail.reply_to": {
      if (value === "") return null;
      const checked = checkEmailAddress(value);
      return checked.ok ? null : `${key}: ${checked.message}`;
    }
    case "registration.email_domains":
      return parseEmailDomains(value).every((domain) => DOMAIN.test(domain)) ? null : "registration.email_domains takes domains, such as example.com";
    case "mail.from_name":
    case "smtp.host":
    case "smtp.username":
    case "smtp.password":
      return null;
  }
}

export interface MailConfig {
  host: string;
  port: number;
  security: SmtpSecurity;
  auth: SmtpAuth;
  username: string | null;
  password: string | null;
  rejectUnauthorized: boolean;
  from: string;
  fromName: string | null;
  replyTo: string | null;
  publicUrl: string;
}

export const DEFAULT_SMTP_PORT = 587;

export function mailConfigured(
  db: DatabaseSync,
  apiOriginServingNoGate?: string | null,
): { configured: boolean; problems: string[] } {
  const problems: string[] = [];
  if (readString(db, "smtp.host") === null) problems.push("smtp.host is not set");
  if (readString(db, "mail.from") === null) problems.push("mail.from is not set");
  if (readString(db, "mail.public_url") === null) {
    problems.push("mail.public_url is not set, so links in messages would have nowhere to point");
  }

  const auth = readEnum<SmtpAuth>(db, "smtp.auth", SMTP_AUTHS, "plain");
  if (auth !== "none") {
    if (!usable(readString(db, "smtp.username"))) {
      problems.push("smtp.username is not set — most servers want the full mailbox address");
    }
    if (!usable(readString(db, "smtp.password"))) problems.push("smtp.password is not set");
  }

  const username = readString(db, "smtp.username");
  const from = readString(db, "mail.from");
  if (
    auth !== "none" &&
    username !== null &&
    from !== null &&
    username.includes("@") &&
    username.toLowerCase() !== from.toLowerCase()
  ) {
    problems.push(
      `mail.from (${from}) is not the mailbox you sign in as (${username}) — ` +
        "many providers refuse that unless it is an alias of it",
    );
  }

  const publicUrl = readString(db, "mail.public_url");
  if (apiOriginServingNoGate !== null && apiOriginServingNoGate !== undefined && publicUrl !== null) {
    let sameOrigin = false;
    try {
      sameOrigin = new URL(publicUrl).origin === new URL(apiOriginServingNoGate).origin;
    } catch {
      sameOrigin = false;
    }
    if (sameOrigin) {
      problems.push(
        `mail.public_url (${publicUrl}) points at this control plane, which is running without its gate ` +
          "bundle — links in messages answer an error rather than a page. Build it with " +
          "pnpm --filter @reemoat/web build:gate, or point mail.public_url at wherever the gate is served",
      );
    }
  }

  return { configured: !problems.some(isMissing), problems };
}

function isMissing(problem: string): boolean {
  return problem.includes("is not set");
}

function usable(value: string | null): boolean {
  return value !== null && value.trim().length > 0;
}

export function mailConfig(db: DatabaseSync): MailConfig | null {
  if (!mailConfigured(db).configured) return null;
  const security = readEnum<SmtpSecurity>(db, "smtp.security", SMTP_SECURITIES, "starttls");
  return {
    host: readString(db, "smtp.host") ?? "",
    port: readPort(db, "smtp.port", DEFAULT_SMTP_PORT),
    security,
    auth: readEnum<SmtpAuth>(db, "smtp.auth", SMTP_AUTHS, "plain"),
    username: usable(readString(db, "smtp.username")) ? readString(db, "smtp.username") : null,
    password: usable(readString(db, "smtp.password")) ? readString(db, "smtp.password") : null,
    rejectUnauthorized: readBoolean(db, "smtp.tls_reject_unauthorized", true),
    from: readString(db, "mail.from") ?? "",
    fromName: readString(db, "mail.from_name"),
    replyTo: readString(db, "mail.reply_to"),
    publicUrl: (readString(db, "mail.public_url") ?? "").replace(/\/+$/, ""),
  };
}

export interface RegistrationMode {
  enabled: boolean;
  requiresEmail: boolean;
}

export function registrationMode(db: DatabaseSync): RegistrationMode {
  return {
    enabled: readBoolean(db, "registration.enabled", false),
    requiresEmail: mailConfigured(db).configured,
  };
}

export function parseEmailDomains(raw: string | null): string[] {
  if (raw === null) return [];
  return raw
    .split(",")
    .map((part) => part.trim().replace(/^@/, "").toLowerCase())
    .filter((part) => part.length > 0);
}

export function emailDomainAllowed(emailFolded: string, domains: readonly string[]): boolean {
  if (domains.length === 0) return true;
  const at = emailFolded.lastIndexOf("@");
  if (at < 0) return false;
  const domain = emailFolded.slice(at + 1);
  return domains.includes(domain);
}
