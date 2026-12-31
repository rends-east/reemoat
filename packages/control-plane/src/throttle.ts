import { MAX_ADDRESS_CHARS, countedAddress } from "./net.js";

export interface ThrottleOptions {
  threshold: number;
  windowMs: number;
  baseBlockMs: number;
  maxBlockMs: number;
  maxEntries: number;
}

export const DEFAULT_THROTTLE: ThrottleOptions = {
  threshold: 5,
  windowMs: 15 * 60 * 1000,
  baseBlockMs: 30 * 1000,
  maxBlockMs: 15 * 60 * 1000,
  maxEntries: 10_000,
};

export const ADDRESS_THROTTLE: ThrottleOptions = {
  threshold: 30,
  windowMs: 15 * 60 * 1000,
  baseBlockMs: 30 * 1000,
  maxBlockMs: 15 * 60 * 1000,
  maxEntries: 10_000,
};

export const MAIL_THROTTLE: ThrottleOptions = {
  threshold: 3,
  windowMs: 60 * 60 * 1000,
  baseBlockMs: 15 * 60 * 1000,
  maxBlockMs: 6 * 60 * 60 * 1000,
  maxEntries: 10_000,
};

export const RESET_MAIL_THROTTLE: ThrottleOptions = {
  threshold: 3,
  windowMs: 60 * 60 * 1000,
  baseBlockMs: 15 * 60 * 1000,
  maxBlockMs: 15 * 60 * 1000,
  maxEntries: 10_000,
};

export const WRITE_THROTTLE: ThrottleOptions = {
  threshold: 60,
  windowMs: 60 * 1000,
  baseBlockMs: 10 * 1000,
  maxBlockMs: 10 * 1000,
  maxEntries: 10_000,
};

export const ACCOUNT_WRITE_THROTTLE: ThrottleOptions = { ...WRITE_THROTTLE, threshold: 240 };

const DAY = 24 * 60 * 60 * 1000;

export const SECOND_DAY_THROTTLE: ThrottleOptions = { threshold: 24, windowMs: DAY, baseBlockMs: DAY, maxBlockMs: DAY, maxEntries: 10_000 };

export const WRONG_PASSWORD_NOTICE: ThrottleOptions = { ...SECOND_DAY_THROTTLE, threshold: 19 };

const PRUNE_EVERY = 256;

interface Entry {
  failures: number;
  firstAt: number;
  blockedUntil: number;
}

export interface ThrottleDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

const ALLOWED: ThrottleDecision = { allowed: true, retryAfterSeconds: 0 };

export class LoginThrottle {
  private readonly options: ThrottleOptions;
  private readonly entries = new Map<string, Entry>();
  private sincePrune = 0;

  constructor(options: Partial<ThrottleOptions> = {}) {
    this.options = { ...DEFAULT_THROTTLE, ...options };
  }

  check(key: string, now = Date.now()): ThrottleDecision {
    this.maybePrune(now);
    const entry = this.entries.get(normalize(key));
    if (entry === undefined) return ALLOWED;
    if (entry.blockedUntil <= now) return ALLOWED;
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.blockedUntil - now) / 1000)),
    };
  }

  fail(key: string, now = Date.now()): void {
    const id = normalize(key);
    const existing = this.entries.get(id);

    const entry =
      existing === undefined || now - existing.firstAt > this.options.windowMs
        ? { failures: 0, firstAt: now, blockedUntil: 0 }
        : existing;

    entry.failures += 1;
    if (entry.failures > this.options.threshold) {
      const over = entry.failures - this.options.threshold - 1;
      const doubling = 2 ** Math.min(over, 30);
      entry.blockedUntil = now + Math.min(this.options.baseBlockMs * doubling, this.options.maxBlockMs);
    }

    this.entries.set(id, entry);
    this.enforceCap(now);
  }

  succeed(key: string): void {
    this.entries.delete(normalize(key));
  }

  forgive(key: string): void {
    const id = normalize(key);
    const entry = this.entries.get(id);
    if (entry === undefined) return;
    entry.failures = Math.max(0, entry.failures - 1);
    if (entry.failures < this.options.threshold) entry.blockedUntil = 0;
    if (entry.failures === 0) this.entries.delete(id);
    else this.entries.set(id, entry);
  }

  size(): number {
    return this.entries.size;
  }

  private maybePrune(now: number): void {
    this.sincePrune += 1;
    if (this.sincePrune < PRUNE_EVERY) return;
    this.sincePrune = 0;
    this.dropSettled(now);
  }

  private dropSettled(now: number): void {
    for (const [id, entry] of this.entries) {
      if (entry.blockedUntil <= now && now - entry.firstAt > this.options.windowMs) {
        this.entries.delete(id);
      }
    }
  }

  private enforceCap(now: number): void {
    if (this.entries.size <= this.options.maxEntries) return;
    this.dropSettled(now);
    if (this.entries.size > this.options.maxEntries) this.entries.clear();
  }
}

function normalize(key: string): string {
  return key.trim().slice(0, MAX_KEY_CHARS).toLowerCase();
}

const LOGIN_NS = "login";
const ADDRESS_NS = "addr";
const PASSWORD_CHANGE_NS = "pwchg";
const REGISTER_NS = "reg";
const MAIL_NS = "mail";
const CONFIRM_NS = "confirm";
const RESET_NS = "reset";
const RESET_MAIL_NS = "resetmail";
const MAIL_TEST_NS = "mailtest";
const ENROLL_NS = "enroll";
const PROVISION_NS = "provision";
const WRITE_NS = "write";
const SECOND_NS = "second";
const SEPARATOR = "|";

const MAX_NAME_KEY_CHARS = 120;

const MAX_EMAIL_KEY_CHARS = 254;

const keyChars = (namespace: string, ...fields: number[]): number =>
  namespace.length + fields.reduce((total, max) => total + SEPARATOR.length + max, 0);

export const MAX_KEY_CHARS = Math.max(
  keyChars(LOGIN_NS, MAX_EMAIL_KEY_CHARS, MAX_ADDRESS_CHARS),
  keyChars(ADDRESS_NS, MAX_ADDRESS_CHARS),
  keyChars(PASSWORD_CHANGE_NS, MAX_NAME_KEY_CHARS),
  keyChars(REGISTER_NS, MAX_NAME_KEY_CHARS, MAX_ADDRESS_CHARS),
  keyChars(MAIL_NS, MAX_EMAIL_KEY_CHARS),
  keyChars(RESET_MAIL_NS, MAX_EMAIL_KEY_CHARS),
  keyChars(CONFIRM_NS, MAX_ADDRESS_CHARS),
  keyChars(RESET_NS, MAX_ADDRESS_CHARS),
  keyChars(MAIL_TEST_NS, MAX_NAME_KEY_CHARS),
  keyChars(ENROLL_NS, MAX_ADDRESS_CHARS),
  keyChars(PROVISION_NS, MAX_ADDRESS_CHARS),
  keyChars(WRITE_NS, MAX_NAME_KEY_CHARS, MAX_NAME_KEY_CHARS),
  keyChars(SECOND_NS, MAX_NAME_KEY_CHARS),
);

function field(value: string, max: number): string {
  return normalize(value).slice(0, max).replaceAll(SEPARATOR, "_");
}

const where = (address: string): string => field(countedAddress(address), MAX_ADDRESS_CHARS);

export function loginKey(identifier: string, address: string): string {
  return [LOGIN_NS, field(identifier, MAX_EMAIL_KEY_CHARS), where(address)].join(SEPARATOR);
}

export function addressKey(address: string): string {
  return [ADDRESS_NS, where(address)].join(SEPARATOR);
}

export function passwordChangeKey(credentialId: string): string {
  return [PASSWORD_CHANGE_NS, field(credentialId, MAX_NAME_KEY_CHARS)].join(SEPARATOR);
}

export function registerKey(name: string, address: string): string {
  return [REGISTER_NS, field(name, MAX_NAME_KEY_CHARS), where(address)].join(SEPARATOR);
}

export function mailKey(emailFolded: string): string {
  return [MAIL_NS, field(emailFolded, MAX_EMAIL_KEY_CHARS)].join(SEPARATOR);
}

export function resetMailKey(emailFolded: string): string {
  return [RESET_MAIL_NS, field(emailFolded, MAX_EMAIL_KEY_CHARS)].join(SEPARATOR);
}

export function confirmKey(address: string): string {
  return [CONFIRM_NS, where(address)].join(SEPARATOR);
}

export function resetKey(address: string): string {
  return [RESET_NS, where(address)].join(SEPARATOR);
}

export function mailTestKey(userId: string): string {
  return [MAIL_TEST_NS, field(userId, MAX_NAME_KEY_CHARS)].join(SEPARATOR);
}

export function enrollKey(address: string): string {
  return [ENROLL_NS, where(address)].join(SEPARATOR);
}

export function provisionKey(address: string): string {
  return [PROVISION_NS, where(address)].join(SEPARATOR);
}

export function writeKey(who: string, what: string): string {
  return [WRITE_NS, field(what, MAX_NAME_KEY_CHARS), field(who, MAX_NAME_KEY_CHARS)].join(SEPARATOR);
}

export function secondKey(who: string): string {
  return [SECOND_NS, field(who, MAX_NAME_KEY_CHARS)].join(SEPARATOR);
}
