import type { VouchKind } from "@reemoat/protocol";

// The keys this device takes as its owner's, kept on it (Q1.668). Apart from approvals.ts, because cp.ts writes it and the gate's bundle carries cp.ts.

export interface Trusted {
  key: string;
  kind: VouchKind;
  /** On the server's word, when this list began: nobody has compared a code, so a lock turned on by hand stays shut to it. */
  seeded?: true;
}

export interface TrustList {
  /** By device id, API key id or machine id: another key under a ref is another device, and is asked about again. */
  keys: Record<string, Trusted>;
  /** Machines somebody said "Not now" to, by the key it was said of. */
  later: Record<string, string>;
}

const STORAGE_PREFIX = "reemoat.trusted.";
const KEY = /^[A-Za-z0-9_-]{43}$/;

/** Refused by storage, the list still governs this sitting. */
const unsaved = new Map<string, TrustList>();

function readList(text: string): TrustList | null {
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== "object" || parsed === null) return null;
  const { keys, later } = parsed as { keys?: unknown; later?: unknown };
  const out: TrustList = { keys: {}, later: {} };
  for (const [ref, one] of Object.entries(typeof keys === "object" && keys !== null ? keys : {})) {
    const { key, kind, seeded } = (one ?? {}) as Partial<Trusted>;
    if (typeof key === "string" && KEY.test(key) && (kind === "device" || kind === "machine")) {
      // Kept however it is spelled: losing it would read as a code compared.
      out.keys[ref] = { key, kind, ...(seeded === undefined ? {} : { seeded: true }) };
    }
  }
  for (const [ref, key] of Object.entries(typeof later === "object" && later !== null ? later : {})) {
    if (typeof key === "string" && KEY.test(key)) out.later[ref] = key;
  }
  return out;
}

/** Null where this device has never kept one, which is a device from before there was one (`seedTrust`). */
export function trustOf(device: string): TrustList | null {
  try {
    const text = window.localStorage.getItem(STORAGE_PREFIX + device);
    if (text !== null) return readList(text);
  } catch {
    // Private mode or a hand-edited value: what this sitting holds, or nothing.
  }
  return unsaved.get(device) ?? null;
}

export function saveTrust(device: string, list: TrustList): void {
  try {
    window.localStorage.setItem(STORAGE_PREFIX + device, JSON.stringify(list));
    unsaved.delete(device);
  } catch {
    unsaved.set(device, list);
  }
}

/** A device the server has just named for the first time vouches for nobody until somebody presses here. */
export function startTrust(device: string): void {
  saveTrust(device, { keys: {}, later: {} });
}

export function dropTrust(device: string): void {
  unsaved.delete(device);
  try {
    window.localStorage.removeItem(STORAGE_PREFIX + device);
  } catch {
    // Nothing kept, nothing to drop.
  }
}
