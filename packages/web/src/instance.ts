import type { MailDelivery } from "./cp";
import { optional } from "./values.js";

export interface InstanceConfig {
  registration: "off" | "open";
  email: boolean;
  source: { url: string; version: string | null } | null;
  catalogue: string | null;

  legal: boolean;

  google?: boolean;
  passkeys?: boolean;
}

function isAbsoluteHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function parseInstanceConfig(body: unknown): InstanceConfig | null {
  const read = (value: unknown, key: string): unknown =>
    typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;

  const enabled = read(read(body, "registration"), "enabled");
  const configured = read(read(body, "mail"), "configured");
  if (typeof enabled !== "boolean" || typeof configured !== "boolean") return null;

  const url = read(read(body, "source"), "url");
  const version = read(read(body, "source"), "version");
  const source =
    typeof url === "string" && isAbsoluteHttpUrl(url)
      ? { url, version: optional(version) }
      : null;

  const catalogue = read(read(body, "plugins"), "catalogue");
  const legal = read(read(body, "legal"), "documents");
  return {
    registration: enabled ? "open" : "off",
    email: configured,
    source,
    catalogue: typeof catalogue === "string" && isAbsoluteHttpUrl(catalogue) ? catalogue : null,
    legal: legal === true,
    ...(read(read(body, "signIn"), "google") === true && { google: true }),
    ...(read(read(body, "signIn"), "passkeys") === true && { passkeys: true }),
  };
}

export function catalogueUrl(config: InstanceConfig | null): string | null {
  return config?.catalogue ?? null;
}

export type SignupMode = "closed" | "open_local" | "open_verified";

export function signupMode(config: InstanceConfig | null): SignupMode | null {
  if (config === null) return null;
  if (config.registration !== "open") return "closed";
  return config.email ? "open_verified" : "open_local";
}

export function adminMayInvite(config: InstanceConfig | null): boolean {
  return config?.email === true;
}

export function mailUsable(config: InstanceConfig | null): boolean {
  return config === null || config.email;
}

export const MAIL_BACKLOG_WARN_MS = 60 * 60 * 1000;

export type MailTrouble =
  | { kind: "paused"; text: string }
  | { kind: "failed"; text: string }
  | { kind: "backlog"; text: string };

export function mailTrouble(delivery: MailDelivery | undefined): MailTrouble | null {
  if (delivery === undefined) return null;
  if (delivery.paused) {
    return {
      kind: "paused",
      text: "Delivery paused after five failures. It will retry.",
    };
  }
  if (delivery.failed > 0) {
    const many = delivery.failed === 1 ? "1 message has" : `${delivery.failed} messages have`;
    return { kind: "failed", text: `${many} failed to send.` };
  }
  if (delivery.oldestPendingMs !== null && delivery.oldestPendingMs >= MAIL_BACKLOG_WARN_MS) {
    return {
      kind: "backlog",
      text: `${delivery.pending} message${delivery.pending === 1 ? "" : "s"} queued for over an hour.`,
    };
  }
  return null;
}

export interface ConfigField {
  key: string;
  secret: boolean;
  value: string | null;
  set?: boolean;
  source: "database" | "environment" | "unset";
  envName: string;
  envValue?: string | null;
  envSet: boolean;
}

export type FieldOrigin = "env" | "overrides_env" | "stored" | "unset";

export function fieldOrigin(field: ConfigField): FieldOrigin {
  if (field.source === "environment") {
    return field.envSet ? "env" : "unset";
  }
  if (field.source === "database") return field.envSet ? "overrides_env" : "stored";
  return "unset";
}

export function secretFieldText(field: ConfigField | undefined): string | null {
  if (field === undefined) return null;
  if (field.set === true) {
    return field.envSet
      ? "A password is set here, overriding the environment."
      : "A password is set here.";
  }
  return field.envSet ? "A password is set in the environment." : "No password is set.";
}

export function secretPresent(field: ConfigField | undefined): boolean {
  return field !== undefined && (field.set === true || field.envSet);
}

export function originBadge(...fields: (ConfigField | undefined)[]): "env" | "overrides env" | null {
  const origins = fields.filter((field) => field !== undefined).map(fieldOrigin);
  if (origins.includes("overrides_env")) return "overrides env";
  return origins.includes("env") ? "env" : null;
}

export function originText(origin: FieldOrigin): string {
  switch (origin) {
    case "env":
      return "from the environment";
    case "overrides_env":
      return "set here, overriding the environment";
    case "stored":
      return "set here";
    case "unset":
      return "not set";
  }
}

export function canResetField(field: ConfigField): boolean {
  return fieldOrigin(field) === "overrides_env";
}

export interface SmtpDraft {
  host: string;
  port: string;
  security: string;
  username: string;
  from: string;
  publicUrl: string;
}

export const SMTP_DRAFT_FIELD: Readonly<Record<string, keyof SmtpDraft>> = {
  "smtp.host": "host",
  "smtp.port": "port",
  "smtp.security": "security",
  "smtp.username": "username",
  "mail.from": "from",
  "mail.public_url": "publicUrl",
};

export function draftAfterClear(draft: SmtpDraft, key: string, answerDraft: SmtpDraft): SmtpDraft {
  const field = SMTP_DRAFT_FIELD[key];
  if (field === undefined) return draft;
  return { ...draft, [field]: answerDraft[field] };
}

export function seedPublicUrl(
  draft: SmtpDraft,
  field: ConfigField | undefined,
  origin: string,
): { draft: SmtpDraft; dirty: boolean } {
  const unset = field === undefined || fieldOrigin(field) === "unset";
  if (!unset || !/^https?:\/\//.test(origin)) return { draft, dirty: false };
  return { draft: { ...draft, publicUrl: origin }, dirty: true };
}

export function smtpProblem(draft: SmtpDraft): string | null {
  const empty =
    draft.host.trim().length === 0 &&
    draft.from.trim().length === 0 &&
    draft.publicUrl.trim().length === 0 &&
    draft.username.trim().length === 0;
  if (empty) return null;

  if (draft.port.trim().length > 0) {
    const port = Number.parseInt(draft.port, 10);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return "Port must be between 1 and 65535.";
  }
  if (draft.from.trim().length > 0 && !draft.from.includes("@")) {
    return "The from address needs an @.";
  }
  if (draft.publicUrl.trim().length > 0 && !/^https?:\/\//.test(draft.publicUrl.trim())) {
    return "The public URL must start with http:// or https://.";
  }
  return null;
}

const DOMAIN = /^(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?\.)+[\p{L}\p{N}-]{2,63}$/u;

export function domainsProblem(value: string): string | null {
  const wrong = value.split(",").map((part) => part.trim().replace(/^@/, "")).find((part) => part !== "" && !DOMAIN.test(part));
  return wrong === undefined ? null : `"${wrong}" is not a domain, such as example.com.`;
}

export function senderMismatch(draft: SmtpDraft): boolean {
  const username = draft.username.trim().toLowerCase();
  const from = draft.from.trim().toLowerCase();
  return username.includes("@") && from.length > 0 && username !== from;
}
