import { generateKeyPairSync } from "node:crypto";
import { jwkThumbprint, x25519Jwk } from "./token.js";
import type { SqliteMachineKeyStore, StoredMachineKey } from "./store/sqlite.js";

export function ensureMachineKey(store: SqliteMachineKeyStore, now = Date.now()): StoredMachineKey {
  const existing = store.active();
  if (existing !== null) return existing;

  const pair = generateKeyPairSync("x25519").privateKey.export({ format: "jwk" });
  const publicKey = new Uint8Array(Buffer.from(pair.x as string, "base64url"));
  const fresh = {
    kth: jwkThumbprint(x25519Jwk(publicKey)),
    publicKey: pair.x as string,
    privateKey: pair.d as string,
    createdAt: now,
  };
  store.save(fresh);

  const stored = store.active();
  if (stored === null) throw new Error("the machine key could not be read back after writing it");
  return stored;
}
