import { createHash, timingSafeEqual, type KeyObject } from "node:crypto";
import { decodeToken, jwkToPublicKey, looksLikeSignedToken, parseClaims, verifySignature } from "./token.js";

export type Scope = "session:read" | "session:write" | "machine:admin" | "session:message" | "task:handoff";

export const ALL_SCOPES: readonly Scope[] = ["session:read", "session:write", "machine:admin"];

export const LINK_SCOPE: Scope = "session:message";
export const HANDOFF_SCOPE: Scope = "task:handoff";

function isScope(value: string): value is Scope {
  return value === LINK_SCOPE || value === HANDOFF_SCOPE || (ALL_SCOPES as readonly string[]).includes(value);
}

export const AUTH_LEEWAY_MS = 60_000;

const SKEW_DIAGNOSTIC_LIMIT_MS = 5 * AUTH_LEEWAY_MS;

export interface Principal {
  subject: string;
  scopes: readonly Scope[];
  machineId: string | null;
  expiresAt: number | null;
  tokenId: string | null;
  deviceId: string | null;
  keyThumbprint: string | null;
  via: "shared_secret" | "signed";
  link: { id: string; sourceMachineId: string; sourceLabel: string } | null;
}

export interface ChannelIdentity {
  peerKeyThumbprint: string | null;
}

export type AuthFailureCode =
  | "missing_token"
  | "malformed_token"
  | "bad_credential"
  | "bad_signature"
  | "unknown_key"
  | "wrong_issuer"
  | "wrong_machine"
  | "unbound_capability"
  | "wrong_device"
  | "token_expired"
  | "token_not_yet_valid";

export type VerifyResult =
  | { ok: true; principal: Principal }
  | {
      ok: false;
      code: AuthFailureCode;
      message: string;
      skewMs?: number;
    };

export interface TokenVerifier {
  readonly mode: "shared_secret" | "signed" | "both";
  verify(token: string | null, now?: number, channel?: ChannelIdentity): VerifyResult;
}

export const NO_CHANNEL: ChannelIdentity = { peerKeyThumbprint: null };

export class SharedSecretVerifier implements TokenVerifier {
  readonly mode = "shared_secret";

  constructor(private readonly secret: string) {}

  verify(token: string | null, _now?: number, channel: ChannelIdentity = NO_CHANNEL): VerifyResult {
    if (token === null || token.length === 0) {
      return { ok: false, code: "missing_token", message: "missing bearer token" };
    }
    if (channel.peerKeyThumbprint !== null) {
      return { ok: false, code: "unbound_capability", message: "the shared secret names no device key, so it opens no channel" };
    }
    if (!secretMatches(token, this.secret)) {
      return { ok: false, code: "bad_credential", message: "invalid bearer token" };
    }
    return {
      ok: true,
      principal: {
        subject: "shared-secret",
        scopes: ALL_SCOPES,
        machineId: null,
        expiresAt: null,
        tokenId: null,
        deviceId: null,
        keyThumbprint: null,
        via: "shared_secret",
        link: null,
      },
    };
  }
}

function secretMatches(provided: string, expected: string): boolean {
  const a = sha256(provided);
  const b = sha256(expected);
  return timingSafeEqual(a, b);
}

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

export interface MachineIdentity {
  machineId: string;
  issuer: string;
  keys: readonly { kid: string; jwk: unknown }[];
}

export interface SignedVerifierOptions {
  identity: MachineIdentity;
  leewayMs?: number;
  onSuspectedClockSkew?: (detail: string) => void;
  onUnknownKey?: () => void;
}

export class SignedTokenVerifier implements TokenVerifier {
  readonly mode = "signed";

  private keys: Map<string, KeyObject>;
  private readonly leewayMs: number;
  private readonly onSuspectedClockSkew: ((detail: string) => void) | undefined;

  constructor(private readonly options: SignedVerifierOptions) {
    this.keys = usableKeys(options.identity.keys);
    this.leewayMs = options.leewayMs ?? AUTH_LEEWAY_MS;
    this.onSuspectedClockSkew = options.onSuspectedClockSkew;
  }

  replaceKeys(keys: readonly { kid: string; jwk: unknown }[]): boolean {
    const next = usableKeys(keys);
    if (next.size === 0) return false;
    this.keys = next;
    return true;
  }

  get keyCount(): number {
    return this.keys.size;
  }

  verify(token: string | null, now = Date.now(), channel: ChannelIdentity = NO_CHANNEL): VerifyResult {
    if (token === null || token.length === 0) {
      return { ok: false, code: "missing_token", message: "missing bearer token" };
    }

    const decoded = decodeToken(token);
    if (!decoded.ok) {
      return { ok: false, code: "malformed_token", message: decoded.message };
    }

    const key = this.keys.get(decoded.header.kid);
    if (key === undefined) {
      this.options.onUnknownKey?.();
      return {
        ok: false,
        code: "unknown_key",
        message: `token signed by unknown key ${decoded.header.kid}`,
      };
    }

    if (!verifySignature(decoded, key)) {
      return { ok: false, code: "bad_signature", message: "token signature does not verify" };
    }

    const claims = parseClaims(decoded.payloadJson);
    if (claims === null) {
      return { ok: false, code: "malformed_token", message: "token claims are missing or malformed" };
    }

    if (claims.iss !== this.options.identity.issuer) {
      return { ok: false, code: "wrong_issuer", message: "token was issued by a different control plane" };
    }

    if (claims.aud !== this.options.identity.machineId) {
      return { ok: false, code: "wrong_machine", message: "token was issued for a different machine" };
    }

    if (channel.peerKeyThumbprint !== null) {
      const bound = claims.cnf?.jkt;
      if (bound === undefined) {
        return {
          ok: false,
          code: "unbound_capability",
          message: "this capability names no device key, so nothing can be bound to it",
        };
      }
      if (bound !== channel.peerKeyThumbprint) {
        return {
          ok: false,
          code: "wrong_device",
          message: "this capability was issued to a different device",
        };
      }
    }

    const nbfMs = claims.nbf * 1000;
    const expMs = claims.exp * 1000;

    if (now < nbfMs - this.leewayMs) {
      const skewMs = nbfMs - this.leewayMs - now;
      this.reportSkew("not yet valid", skewMs, now);
      return { ok: false, code: "token_not_yet_valid", message: "token is not valid yet", skewMs };
    }
    if (now > expMs + this.leewayMs) {
      const skewMs = now - (expMs + this.leewayMs);
      this.reportSkew("expired", skewMs, now);
      return { ok: false, code: "token_expired", message: "token has expired", skewMs };
    }

    const scopes = claims.scp.filter(isScope);

    return {
      ok: true,
      principal: {
        subject: claims.sub,
        scopes,
        machineId: claims.aud,
        expiresAt: expMs,
        tokenId: claims.jti,
        deviceId: claims.dev ?? null,
        keyThumbprint: claims.cnf?.jkt ?? null,
        via: "signed",
        link:
          claims.lnk === undefined || claims.src === undefined || claims.srcl === undefined
            ? null
            : { id: claims.lnk, sourceMachineId: claims.src, sourceLabel: claims.srcl },
      },
    };
  }

  private reportSkew(what: string, skewMs: number, now: number): void {
    if (this.onSuspectedClockSkew === undefined) return;
    if (skewMs > SKEW_DIAGNOSTIC_LIMIT_MS) return;
    this.onSuspectedClockSkew(
      `a token was rejected as ${what} by ${Math.round(skewMs / 1000)}s, which is within ` +
        `${Math.round(SKEW_DIAGNOSTIC_LIMIT_MS / 1000)}s of the acceptance window — ` +
        `this machine's clock is probably wrong (it reads ${new Date(now).toISOString()})`,
    );
  }
}

function usableKeys(entries: readonly { kid: string; jwk: unknown }[]): Map<string, KeyObject> {
  const keys = new Map<string, KeyObject>();
  for (const entry of entries) {
    const key = jwkToPublicKey(entry.jwk);
    if (key !== null) keys.set(entry.kid, key);
  }
  return keys;
}

export class CompositeVerifier implements TokenVerifier {
  readonly mode = "both";

  constructor(
    private readonly signed: SignedTokenVerifier,
    private readonly shared: SharedSecretVerifier,
  ) {}

  verify(token: string | null, now: number = Date.now(), channel: ChannelIdentity = NO_CHANNEL): VerifyResult {
    if (token === null || token.length === 0) {
      return { ok: false, code: "missing_token", message: "missing bearer token" };
    }
    return looksLikeSignedToken(token) ? this.signed.verify(token, now, channel) : this.shared.verify(token, now, channel);
  }
}

export function hasScope(principal: Principal, scope: Scope): boolean {
  return principal.scopes.includes(scope);
}

export function enrollmentIgnored(
  authEnv: string | undefined,
  identity: { machineId: string } | null,
): string | null {
  if (identity === null) return null;
  if ((authEnv ?? "").trim().length > 0) return null;
  return (
    `this daemon enrolled as ${identity.machineId}, but REEMOAT_AUTH is not set, so it is\n` +
    "  running as shared_secret and ignoring that enrollment: control-plane tokens will not\n" +
    "  verify, and no team server link will be dialled. Set REEMOAT_AUTH=signed (or both, which\n" +
    "  also keeps REEMOAT_TOKEN working)."
  );
}
