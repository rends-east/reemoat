import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

const STEP_MS = 30_000;
const DIGITS = 6;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const RECOVERY = "abcdefghjkmnpqrstuvwxyz23456789";

export const MIN_SECRET_KEY_CHARS = 32;

export function base32(bytes: Buffer): string {
  let bits = 0;
  let held = 0;
  let out = "";
  for (const byte of bytes) {
    held = ((held << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += BASE32[(held >>> bits) & 31];
    }
  }
  return bits === 0 ? out : out + BASE32[(held << (5 - bits)) & 31];
}

export function fromBase32(text: string): Buffer {
  let bits = 0;
  let held = 0;
  const out: number[] = [];
  for (const char of text.toUpperCase()) {
    const value = BASE32.indexOf(char);
    if (value === -1) continue;
    held = ((held << 5) | value) & 0xffff;
    bits += 5;
    if (bits < 8) continue;
    bits -= 8;
    out.push((held >>> bits) & 0xff);
  }
  return Buffer.from(out);
}

export const newTotpSecret = (): string => base32(randomBytes(20));

export const totpStep = (now: number): number => Math.floor(now / STEP_MS);

export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", fromBase32(secret)).update(counter).digest();
  const at = (mac[mac.length - 1] as number) & 0x0f;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 10 ** DIGITS).padStart(DIGITS, "0");
}

/** The step the code belongs to, one either side of now and after the last one used; null otherwise. */
export function totpMatch(secret: string, code: string, now: number, lastStep: number): number | null {
  const given = Buffer.from(code.replaceAll(/\s/g, ""));
  if (given.length !== DIGITS) return null;
  let found: number | null = null;
  for (const step of [totpStep(now) - 1, totpStep(now), totpStep(now) + 1]) {
    if (timingSafeEqual(given, Buffer.from(totpCode(secret, step))) && step > lastStep) found ??= step;
  }
  return found;
}

export function otpauthUri(secret: string, issuer: string, account: string): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_MS / 1000}`;
}

/** The key TOTP secrets are sealed under; null where REEMOAT_CP_SECRET_KEY is too short to be one. */
export function sealingKey(secretKey: string | null): Buffer | null {
  if (secretKey === null || secretKey.length < MIN_SECRET_KEY_CHARS) return null;
  return createHash("sha256").update(`reemoat second factor\0${secretKey}`).digest();
}

export function seal(key: Buffer, userId: string, plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(userId));
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

export function unseal(key: Buffer, userId: string, sealed: string): string | null {
  const [version, iv, tag, body] = sealed.split(".");
  if (version !== "v1" || iv === undefined || tag === undefined || body === undefined) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"), { authTagLength: 16 }).setAAD(Buffer.from(userId));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    // Another secret key, or another account's row.
    return null;
  }
}

export function newRecoveryCodes(count = 10): string[] {
  const half = (): string => Array.from({ length: 5 }, () => RECOVERY[randomInt(RECOVERY.length)]).join("");
  return Array.from({ length: count }, () => `${half()}-${half()}`);
}

/** As typed back: case, spaces and the dash carry nothing. */
export const foldRecoveryCode = (code: string): string => code.toLowerCase().replaceAll(/[\s-]/g, "");
