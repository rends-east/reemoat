import { blake2s } from "@noble/hashes/blake2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import type { StaticKey } from "./noise.js";

// One device a machine already knows says another key is its owner's too (Q1.668). The proof is keyed by the secret the
// approving device and that machine share, so whoever carries it, the server included, can neither make one nor move it.

/** Inside the proof: a machine let in to message its agents must not be able to enter as a device, which may do anything. */
export type VouchKind = "device" | "machine";

/** Also inside: "told" is a key the approving device was only told of, which opens nothing where the owner turned the lock on. */
export type VouchWord = "compared" | "told";

/** `by` is the approving device's public key, `at` its clock; both are inside the proof. */
export interface Vouch {
  by: string;
  at: number;
  mac: string;
}

/** Offered at once: one per approving device, so the last to approve does not displace one the machine would have taken. */
export const MAX_VOUCHES = 8;

/** An approval nobody used goes stale; the approving app writes a fresh one long before (VOUCH_RENEW_MS). */
export const VOUCH_TTL_MS = 90 * 24 * 60 * 60 * 1000;
export const VOUCH_RENEW_MS = 30 * 24 * 60 * 60 * 1000;

/** How far ahead of the machine's clock an approving device's may run. */
export const VOUCH_SKEW_MS = 24 * 60 * 60 * 1000;

const KEY_TEXT = /^[A-Za-z0-9_-]{43}$/;
const BASE64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

const encoder = new TextEncoder();

function toText(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const [a = 0, b, c] = [bytes[i], bytes[i + 1], bytes[i + 2]];
    const word = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += BASE64URL[(word >> 18) & 63]! + BASE64URL[(word >> 12) & 63]!;
    if (b !== undefined) out += BASE64URL[(word >> 6) & 63]!;
    if (c !== undefined) out += BASE64URL[word & 63]!;
  }
  return out;
}

/** 32 bytes in their one spelling, or null: the last character carries two bits that must be zero. */
function fromText(text: string): Uint8Array | null {
  if (!KEY_TEXT.test(text)) return null;
  const out = new Uint8Array(32);
  let held = 0;
  let bits = 0;
  let at = 0;
  for (const char of text) {
    held = ((held << 6) | BASE64URL.indexOf(char)) & 0xffff;
    bits += 6;
    if (bits >= 8 && at < 32) {
      out[at++] = (held >> (bits - 8)) & 255;
      bits -= 8;
    }
  }
  return toText(out) === text ? out : null;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function stamp(at: number): Uint8Array {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, BigInt(at));
  return out;
}

/** Every field is fixed-length, so the joined bytes have one reading. */
function proof(shared: Uint8Array, machine: Uint8Array, by: Uint8Array, asker: Uint8Array, kind: VouchKind, word: VouchWord, at: number): Uint8Array {
  const key = blake2s(concat(encoder.encode("reemoat/vouch-key/1"), shared));
  return blake2s(concat(encoder.encode("reemoat/vouch/1"), machine, by, asker, Uint8Array.of((kind === "device" ? 1 : 2) + (word === "compared" ? 0 : 2)), stamp(at)), { key });
}

function usableTime(at: unknown): at is number {
  return typeof at === "number" && Number.isSafeInteger(at) && at > 0;
}

/** The approving device's half: `machine` is the key it holds for that machine, never one it was just told. */
export async function makeVouch(approver: StaticKey, machine: Uint8Array, asker: Uint8Array, kind: VouchKind, at: number, word: VouchWord = "compared"): Promise<Vouch> {
  if (machine.length !== 32 || asker.length !== 32 || !usableTime(at)) throw new Error("a vouch names two keys and a time");
  const shared = await approver.dh(machine);
  return { by: toText(approver.publicKey), at, mac: toText(proof(shared, machine, approver.publicKey, asker, kind, word, at)) };
}

/** The machine's half: what `by` said of this key to this machine, or null where it said nothing. Whether `by` may is the machine's list. */
export async function readVouch(machine: StaticKey, asker: Uint8Array, kind: VouchKind, vouch: Vouch): Promise<VouchWord | null> {
  const by = fromText(vouch.by);
  const given = fromText(vouch.mac);
  if (by === null || given === null || asker.length !== 32 || !usableTime(vouch.at)) return null;
  let shared: Uint8Array;
  try {
    shared = await machine.dh(by);
  } catch {
    // A point of low order: no device holds such a key.
    return null;
  }
  for (const word of ["compared", "told"] as const) {
    const wanted = proof(shared, machine.publicKey, by, asker, kind, word, vouch.at);
    let differs = 0;
    for (let i = 0; i < wanted.length; i += 1) differs |= wanted[i]! ^ given[i]!;
    if (differs === 0) return word;
  }
  return null;
}

/** What arrived from outside, cut to what may be offered; anything malformed is left out rather than refusing the rest. */
export function readVouches(value: unknown): Vouch[] {
  if (!Array.isArray(value)) return [];
  const out: Vouch[] = [];
  for (const entry of value.slice(0, MAX_VOUCHES)) {
    if (typeof entry !== "object" || entry === null) continue;
    const { by, at, mac } = entry as Record<string, unknown>;
    if (typeof by === "string" && typeof mac === "string" && fromText(by) !== null && fromText(mac) !== null && usableTime(at)) {
      out.push({ by, at, mac });
    }
  }
  return out;
}

/** The RFC 7638 thumbprint a capability's `cnf.jkt` and a machine's list name a key by; null for text that is no key. */
export function keyThumbprint(publicKey: string): string | null {
  if (fromText(publicKey) === null) return null;
  return toText(sha256(encoder.encode(`{"crv":"X25519","kty":"OKP","x":"${publicKey}"}`)));
}
