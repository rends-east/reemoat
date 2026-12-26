import { createHash, createPublicKey, verify, type JsonWebKey } from "node:crypto";
import { isIP } from "node:net";
import { decodeCbor, type Cbor } from "./cbor.js";

/** COSE algorithm numbers, in the order they are offered. */
export const ALGORITHMS = [-7, -8, -257] as const;
export type Algorithm = (typeof ALGORITHMS)[number];

const UP = 0x01;
const UV = 0x04;
const AT = 0x40;
const MAX_CREDENTIAL_ID = 1023;

export interface RelyingParty {
  rpId: string;
  origin: string;
}

export class PasskeyRefused extends Error {
  constructor(readonly reason: string) {
    super(`passkey refused: ${reason}`);
    this.name = "PasskeyRefused";
  }
}

/** Passkeys exist at https with a name, or at localhost; an override may only widen to a parent domain. */
export function relyingParty(publicUrl: string, override: string | null): RelyingParty | null {
  let url: URL;
  try {
    url = new URL(publicUrl);
  } catch {
    return null;
  }
  const host = url.hostname;
  const named = url.protocol === "https:" && isIP(host.replace(/^\[|\]$/g, "")) === 0;
  if (!named && !(host === "localhost" && url.protocol === "http:")) return null;
  const parent = override !== null && override.includes(".") && host.endsWith(`.${override}`);
  return { rpId: parent || override === host ? (override as string) : host, origin: url.origin };
}

interface ClientData {
  type: string;
  challenge: string;
  origin: string;
  crossOrigin: boolean;
}

function readClientData(raw: Buffer): ClientData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.toString("utf8"));
  } catch {
    throw new PasskeyRefused("client data is not JSON");
  }
  const data = (typeof parsed === "object" && parsed !== null ? parsed : {}) as Record<string, unknown>;
  return { type: String(data["type"]), challenge: String(data["challenge"]), origin: String(data["origin"]), crossOrigin: data["crossOrigin"] === true };
}

export interface Credential {
  id: string;
  clientData: Buffer;
  attestation: Buffer;
  authenticatorData: Buffer;
  signature: Buffer;
  userHandle: string | null;
}

/** The browser's answer as the page sends it: every binary field base64url. */
export function readCredential(raw: unknown): Credential | null {
  if (typeof raw !== "object" || raw === null) return null;
  const body = raw as Record<string, unknown>;
  const response = (typeof body["response"] === "object" && body["response"] !== null ? body["response"] : {}) as Record<string, unknown>;
  const id = body["id"];
  if (typeof id !== "string" || id.length === 0 || id.length > 1400) return null;
  const bytes = (value: unknown): Buffer => Buffer.from(typeof value === "string" ? value : "", "base64url");
  const handle = response["userHandle"];
  return {
    id,
    clientData: bytes(response["clientDataJSON"]),
    attestation: bytes(response["attestationObject"]),
    authenticatorData: bytes(response["authenticatorData"]),
    signature: bytes(response["signature"]),
    userHandle: typeof handle === "string" && handle !== "" ? Buffer.from(handle, "base64url").toString("utf8") : null,
  };
}

function checkClientData(raw: Buffer, type: string, challenge: string, party: RelyingParty): void {
  const data = readClientData(raw);
  if (data.type !== type) throw new PasskeyRefused("wrong type");
  if (data.challenge !== challenge) throw new PasskeyRefused("wrong challenge");
  if (data.origin !== party.origin || data.crossOrigin) throw new PasskeyRefused("wrong origin");
}

function readFlags(authData: Buffer, party: RelyingParty): { flags: number; counter: number } {
  if (authData.length < 37) throw new PasskeyRefused("authenticator data is cut short");
  if (!authData.subarray(0, 32).equals(createHash("sha256").update(party.rpId).digest())) throw new PasskeyRefused("wrong relying party");
  const flags = authData[32] as number;
  if ((flags & UP) === 0) throw new PasskeyRefused("the person was not present");
  if ((flags & UV) === 0) throw new PasskeyRefused("the person was not verified");
  return { flags, counter: authData.readUInt32BE(33) };
}

function coseKey(map: Cbor): { jwk: JsonWebKey; algorithm: Algorithm } {
  if (!(map instanceof Map)) throw new PasskeyRefused("no public key");
  const bytes = (label: number, length?: number): string => {
    const value = map.get(label);
    if (!Buffer.isBuffer(value) || (length !== undefined && value.length !== length)) throw new PasskeyRefused("a malformed public key");
    return value.toString("base64url");
  };
  const type = map.get(1);
  const algorithm = map.get(3);
  if (type === 2 && algorithm === -7 && map.get(-1) === 1) return { jwk: { kty: "EC", crv: "P-256", x: bytes(-2, 32), y: bytes(-3, 32) }, algorithm };
  if (type === 1 && algorithm === -8 && map.get(-1) === 6) return { jwk: { kty: "OKP", crv: "Ed25519", x: bytes(-2, 32) }, algorithm };
  if (type === 3 && algorithm === -257) return { jwk: { kty: "RSA", n: bytes(-1), e: bytes(-2) }, algorithm };
  throw new PasskeyRefused("an algorithm this server does not take");
}

export interface Registered {
  credentialId: string;
  publicKey: JsonWebKey;
  algorithm: Algorithm;
  counter: number;
}

/** A new credential, checked. The attestation statement is not read: none is asked for and none would be trusted. */
export function verifyRegistration(credential: Credential, challenge: string, party: RelyingParty): Registered {
  checkClientData(credential.clientData, "webauthn.create", challenge, party);
  try {
    const object = decodeCbor(credential.attestation).value;
    const authData = object instanceof Map ? object.get("authData") : null;
    if (!Buffer.isBuffer(authData)) throw new PasskeyRefused("no authenticator data");
    const { flags, counter } = readFlags(authData, party);
    if ((flags & AT) === 0 || authData.length < 55) throw new PasskeyRefused("no credential in it");
    const length = authData.readUInt16BE(53);
    if (length === 0 || length > MAX_CREDENTIAL_ID || 55 + length > authData.length) throw new PasskeyRefused("a malformed credential id");
    const credentialId = authData.subarray(55, 55 + length).toString("base64url");
    if (credentialId !== credential.id) throw new PasskeyRefused("the id is not the credential's");
    const { jwk, algorithm } = coseKey(decodeCbor(authData, 55 + length).value);
    // Refused here rather than at the first sign-in.
    createPublicKey({ key: jwk, format: "jwk" });
    return { credentialId, publicKey: jwk, algorithm, counter };
  } catch (error) {
    if (error instanceof PasskeyRefused) throw error;
    throw new PasskeyRefused("it cannot be read");
  }
}

/** An assertion by a registered key; answers the new counter. */
export function verifyAssertion(
  credential: Credential,
  challenge: string,
  party: RelyingParty,
  held: { publicKey: JsonWebKey; algorithm: number; counter: number },
): number {
  checkClientData(credential.clientData, "webauthn.get", challenge, party);
  const { counter } = readFlags(credential.authenticatorData, party);
  const signed = Buffer.concat([credential.authenticatorData, createHash("sha256").update(credential.clientData).digest()]);
  let good = false;
  try {
    const key = createPublicKey({ key: held.publicKey, format: "jwk" });
    good = verify(held.algorithm === -8 ? null : "sha256", signed, key, credential.signature);
  } catch {
    // A signature the key cannot even read is a wrong one.
    good = false;
  }
  if (!good) throw new PasskeyRefused("wrong signature");
  // Zero on both sides is an authenticator that does not count.
  if ((counter !== 0 || held.counter !== 0) && counter <= held.counter) throw new PasskeyRefused("the counter went back");
  return counter;
}
