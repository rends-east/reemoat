export const MAX_EMAIL_CHARS = 254;

const STRUCTURAL = new Set([",", ";", "<", ">", '"', "\\"]);

export function foldEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export type AddressCheck =
  | { ok: true; address: string; folded: string }
  | { ok: false; message: string };

export function checkEmailAddress(raw: unknown): AddressCheck {
  if (typeof raw !== "string") return { ok: false, message: "an email address is required" };
  const address = raw.trim();

  if (address.length === 0) return { ok: false, message: "an email address is required" };
  if (address.length > MAX_EMAIL_CHARS) {
    return { ok: false, message: `an email address may be at most ${MAX_EMAIL_CHARS} characters` };
  }

  if (/[\x00-\x1f\x7f]/.test(address)) {
    return { ok: false, message: "an email address may not contain control characters" };
  }
  if (/\s/.test(address)) {
    return { ok: false, message: "an email address may not contain spaces" };
  }
  for (const character of address) {
    if (STRUCTURAL.has(character)) {
      return { ok: false, message: `an email address may not contain ${character}` };
    }
  }

  const at = address.indexOf("@");
  if (at < 0 || at !== address.lastIndexOf("@")) {
    return { ok: false, message: "an email address needs exactly one @" };
  }
  if (at === 0) return { ok: false, message: "an email address needs something before the @" };
  if (at === address.length - 1) return { ok: false, message: "an email address needs a domain after the @" };

  if ([...address].some((character) => character.charCodeAt(0) > 0x7f && /^[a-z]/.test(character.toLowerCase()))) {
    return { ok: false, message: "that email address is not one this server can use" };
  }

  return { ok: true, address, folded: foldEmail(address) };
}

export function domainOf(emailFolded: string): string {
  const at = emailFolded.lastIndexOf("@");
  return at < 0 ? "" : emailFolded.slice(at + 1);
}
