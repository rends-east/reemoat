import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

export * from "./apply.js";
export * from "./config.js";
export * from "./engine.js";
export * from "./guide.js";
export * from "./presets.js";
export * from "./rules.js";
export * from "./simulate.js";
export * from "./template.js";
export * from "./verdict.js";

export function boardHash(text: string): string {
  return bytesToHex(sha256(utf8ToBytes(text)));
}

export function newerBoard(a: { revision: number; hash: string }, b: { revision: number; hash: string }): boolean {
  return a.revision > b.revision || (a.revision === b.revision && a.hash < b.hash);
}
