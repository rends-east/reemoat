import { createHash, createPublicKey, sign, verify, type KeyObject } from "node:crypto";

export const TOKEN_ALG = "EdDSA";

export const TOKEN_TYP = "reemoat+jwt";

export const KEYSET_TYP = "reemoat-keyset+jwt";
export const ROOT_TYP = "reemoat-root+jwt";

export interface TokenHeader {
  alg: string;
  typ: string;
  kid: string;
}

export interface TokenClaims {
  iss: string;
  sub: string;
  aud: string;
  jti: string;
  iat: number;
  nbf: number;
  exp: number;
  scp: string[];
  cnf?: { jkt: string };
  dev?: string;
  lnk?: string;
  src?: string;
  srcl?: string;
}

export type DecodeFailure =
  | "malformed_token"
  | "bad_header"
  | "bad_alg"
  | "bad_payload";

export type DecodedToken =
  | { ok: true; header: TokenHeader; signingInput: Buffer; signature: Buffer; payloadJson: string }
  | { ok: false; code: DecodeFailure; message: string };

function b64uEncode(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function b64uDecode(input: string): Buffer | null {
  if (input.length === 0) return null;
  const decoded = Buffer.from(input, "base64url");
  if (decoded.toString("base64url") !== input) return null;
  return decoded;
}

export function decodeToken(token: string): DecodedToken {
  return decodeSigned(token, TOKEN_TYP);
}

export function decodeSigned(token: string, expectedTyp: string): DecodedToken {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return { ok: false, code: "malformed_token", message: "token is not a compact JWS" };
  }
  const [rawHeader, rawPayload, rawSignature] = parts as [string, string, string];

  const headerBytes = b64uDecode(rawHeader);
  if (headerBytes === null) {
    return { ok: false, code: "malformed_token", message: "token header is not valid base64url" };
  }

  let header: unknown;
  try {
    header = JSON.parse(headerBytes.toString("utf8"));
  } catch {
    return { ok: false, code: "bad_header", message: "token header is not valid JSON" };
  }
  if (typeof header !== "object" || header === null || Array.isArray(header)) {
    return { ok: false, code: "bad_header", message: "token header is not an object" };
  }
  const fields = header as Record<string, unknown>;
  const alg = fields["alg"];
  const typ = fields["typ"];
  const kid = fields["kid"];

  if (alg !== TOKEN_ALG) {
    return { ok: false, code: "bad_alg", message: `unsupported alg; only ${TOKEN_ALG} is accepted` };
  }
  if (typ !== expectedTyp) {
    return { ok: false, code: "bad_header", message: `unsupported typ; expected ${expectedTyp}` };
  }
  if (typeof kid !== "string" || kid.length === 0) {
    return { ok: false, code: "bad_header", message: "token header has no kid" };
  }

  const signature = b64uDecode(rawSignature);
  if (signature === null) {
    return { ok: false, code: "malformed_token", message: "token signature is not valid base64url" };
  }
  const payloadBytes = b64uDecode(rawPayload);
  if (payloadBytes === null) {
    return { ok: false, code: "malformed_token", message: "token payload is not valid base64url" };
  }

  return {
    ok: true,
    header: { alg, typ, kid },
    signingInput: Buffer.from(`${rawHeader}.${rawPayload}`, "ascii"),
    signature,
    payloadJson: payloadBytes.toString("utf8"),
  };
}

export function verifySignature(decoded: Extract<DecodedToken, { ok: true }>, key: KeyObject): boolean {
  try {
    return verify(null, decoded.signingInput, key, decoded.signature);
  } catch {
    return false;
  }
}

export function parseClaims(payloadJson: string): TokenClaims | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payloadJson);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  const fields = parsed as Record<string, unknown>;

  const iss = fields["iss"];
  const sub = fields["sub"];
  const aud = fields["aud"];
  const jti = fields["jti"];
  const iat = fields["iat"];
  const nbf = fields["nbf"];
  const exp = fields["exp"];
  const scp = fields["scp"];

  if (typeof iss !== "string" || iss.length === 0) return null;
  if (typeof sub !== "string" || sub.length === 0) return null;
  if (typeof aud !== "string" || aud.length === 0) return null;
  if (typeof jti !== "string" || jti.length === 0) return null;
  if (!isFiniteNumber(iat) || !isFiniteNumber(nbf) || !isFiniteNumber(exp)) return null;
  if (!Array.isArray(scp) || !scp.every((entry) => typeof entry === "string")) return null;

  const cnf = fields["cnf"];
  let confirmation: { jkt: string } | undefined;
  if (cnf !== undefined) {
    if (typeof cnf !== "object" || cnf === null || Array.isArray(cnf)) return null;
    const jkt = (cnf as Record<string, unknown>)["jkt"];
    if (typeof jkt !== "string" || jkt.length === 0) return null;
    confirmation = { jkt };
  }

  const dev = fields["dev"];
  if (dev !== undefined && (typeof dev !== "string" || dev.length === 0)) return null;

  const lnk = fields["lnk"];
  const src = fields["src"];
  const srcl = fields["srcl"];
  const linked = lnk !== undefined || src !== undefined || srcl !== undefined;
  if (
    linked &&
    (typeof lnk !== "string" || lnk.length === 0 || typeof src !== "string" || src.length === 0 || typeof srcl !== "string")
  ) {
    return null;
  }

  return {
    iss,
    sub,
    aud,
    jti,
    iat,
    nbf,
    exp,
    scp: scp as string[],
    ...(confirmation === undefined ? {} : { cnf: confirmation }),
    ...(dev === undefined ? {} : { dev: dev as string }),
    ...(linked ? { lnk: lnk as string, src: src as string, srcl: srcl as string } : {}),
  };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function signToken(claims: TokenClaims, kid: string, privateKey: KeyObject): string {
  return signCompact(TOKEN_TYP, claims, kid, privateKey);
}

export function signCompact(typ: string, payload: unknown, kid: string, privateKey: KeyObject): string {
  const header: TokenHeader = { alg: TOKEN_ALG, typ, kid };
  const signingInput = `${b64uEncode(JSON.stringify(header))}.${b64uEncode(JSON.stringify(payload))}`;
  const signature = sign(null, Buffer.from(signingInput, "ascii"), privateKey);
  return `${signingInput}.${b64uEncode(signature)}`;
}

export interface KeysetStatement {
  iss: string;
  v: number;
  iat: number;
  keys: { kid: string; jwk: PublicKeyJwk }[];
}

export interface RootEndorsement {
  iss: string;
  iat: number;
  root: { kid: string; jwk: PublicKeyJwk };
}

export const MAX_STATEMENT_KEYS = 16;

export const MAX_KEYSET_ENDORSEMENTS = 8;

export const MAX_ROOT_HANDOVERS = 4;

export function parseKeysetStatement(payloadJson: string): KeysetStatement | null {
  const fields = parseObject(payloadJson);
  if (fields === null) return null;
  const iss = fields["iss"];
  const v = fields["v"];
  const iat = fields["iat"];
  const listed = fields["keys"];
  if (typeof iss !== "string" || iss.length === 0) return null;
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 1) return null;
  if (!isFiniteNumber(iat)) return null;
  if (!Array.isArray(listed) || listed.length > MAX_STATEMENT_KEYS) return null;
  const keys: { kid: string; jwk: PublicKeyJwk }[] = [];
  for (const entry of listed) {
    const key = readNamedKey(entry);
    if (key !== null && !keys.some((held) => held.kid === key.kid)) keys.push(key);
  }
  return { iss, v, iat, keys };
}

export function parseRootEndorsement(payloadJson: string): RootEndorsement | null {
  const fields = parseObject(payloadJson);
  if (fields === null) return null;
  const iss = fields["iss"];
  const iat = fields["iat"];
  if (typeof iss !== "string" || iss.length === 0) return null;
  if (!isFiniteNumber(iat)) return null;
  const root = readNamedKey(fields["root"]);
  if (root === null) return null;
  return { iss, iat, root };
}

function parseObject(json: string): Record<string, unknown> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  return parsed as Record<string, unknown>;
}

function readNamedKey(entry: unknown): { kid: string; jwk: PublicKeyJwk } | null {
  if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return null;
  const record = entry as Record<string, unknown>;
  const kid = record["kid"];
  if (typeof kid !== "string" || kid.length === 0) return null;
  const key = jwkToPublicKey(record["jwk"]);
  if (key === null) return null;
  return { kid, jwk: publicKeyToJwk(key) };
}

export interface PublicKeyJwk {
  kty: string;
  crv: string;
  x: string;
}

export function publicKeyToJwk(key: KeyObject): PublicKeyJwk {
  const jwk = key.export({ format: "jwk" }) as Record<string, unknown>;
  return { kty: String(jwk["kty"]), crv: String(jwk["crv"]), x: String(jwk["x"]) };
}

export function jwkToPublicKey(jwk: unknown): KeyObject | null {
  if (typeof jwk !== "object" || jwk === null || Array.isArray(jwk)) return null;
  const fields = jwk as Record<string, unknown>;
  if (fields["kty"] !== "OKP" || fields["crv"] !== "Ed25519") return null;
  if (typeof fields["x"] !== "string" || fields["x"].length === 0) return null;
  try {
    return createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: fields["x"] }, format: "jwk" });
  } catch {
    return null;
  }
}

export interface X25519PublicJwk {
  kty: "OKP";
  crv: "X25519";
  x: string;
}

export function x25519Jwk(raw: Uint8Array): X25519PublicJwk {
  return { kty: "OKP", crv: "X25519", x: Buffer.from(raw).toString("base64url") };
}

export function x25519FromJwk(jwk: unknown): Buffer | null {
  if (typeof jwk !== "object" || jwk === null || Array.isArray(jwk)) return null;
  const fields = jwk as Record<string, unknown>;
  if (fields["kty"] !== "OKP" || fields["crv"] !== "X25519") return null;
  const x = fields["x"];
  if (typeof x !== "string" || x.length === 0) return null;
  const raw = b64uDecode(x);
  if (raw === null || raw.length !== X25519_PUBLIC_BYTES) return null;
  return raw;
}

export const X25519_PUBLIC_BYTES = 32;

export function jwkThumbprint(jwk: X25519PublicJwk): string {
  const canonical = `{"crv":"${jwk.crv}","kty":"${jwk.kty}","x":"${jwk.x}"}`;
  return createHash("sha256").update(canonical, "utf8").digest("base64url");
}

export function looksLikeSignedToken(token: string): boolean {
  return token.split(".").length === 3;
}
