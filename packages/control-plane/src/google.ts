import { createHash, createPublicKey, randomBytes, verify, type JsonWebKey, type KeyObject } from "node:crypto";

export interface GoogleEndpoints {
  authorize: string;
  token: string;
  keys: string;
  issuers: string[];
}

export interface GoogleOptions {
  clientId: string;
  clientSecret: string;
  /** A stand-in's, in a check. */
  endpoints?: GoogleEndpoints;
}

const GOOGLE: GoogleEndpoints = {
  authorize: "https://accounts.google.com/o/oauth2/v2/auth",
  token: "https://oauth2.googleapis.com/token",
  keys: "https://www.googleapis.com/oauth2/v3/certs",
  issuers: ["https://accounts.google.com", "accounts.google.com"],
};

const TIMEOUT_MS = 15_000;
const KEYS_TTL_MS = 60 * 60 * 1000;
const KEYS_REFETCH_MS = 60_000;
const SKEW_S = 60;

export class GoogleRefused extends Error {
  constructor(readonly code: "google_unreachable" | "google_refused", message: string) {
    super(message);
    this.name = "GoogleRefused";
  }
}

export interface GoogleIdentity {
  sub: string;
  email: string | null;
  emailVerified: boolean;
}

export const randomToken = (): string => randomBytes(32).toString("base64url");

export class Google {
  private keys = new Map<string, KeyObject>();
  private keysAt = 0;

  private constructor(
    private readonly options: GoogleOptions,
    private readonly endpoints: GoogleEndpoints,
  ) {}

  static create(options: GoogleOptions): Google {
    return new Google(options, options.endpoints ?? GOOGLE);
  }

  authorizeUrl(input: { redirect: string; state: string; nonce: string; verifier: string }): string {
    const url = new URL(this.endpoints.authorize);
    const query = {
      response_type: "code",
      client_id: this.options.clientId,
      redirect_uri: input.redirect,
      scope: "openid email",
      state: input.state,
      nonce: input.nonce,
      code_challenge: createHash("sha256").update(input.verifier).digest("base64url"),
      code_challenge_method: "S256",
      prompt: "select_account",
    };
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    return url.toString();
  }

  private async ask(url: string, init: RequestInit): Promise<{ status: number; body: Record<string, unknown> }> {
    try {
      const response = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
      return { status: response.status, body: ((await response.json()) ?? {}) as Record<string, unknown> };
    } catch {
      // Refused, timed out, or not JSON.
      throw new GoogleRefused("google_unreachable", "Google did not answer");
    }
  }

  private async key(kid: string): Promise<KeyObject> {
    const age = Date.now() - this.keysAt;
    if (age > KEYS_TTL_MS || (!this.keys.has(kid) && age > KEYS_REFETCH_MS)) {
      const { status, body } = await this.ask(this.endpoints.keys, {});
      const listed = body["keys"];
      if (status !== 200 || !Array.isArray(listed)) throw new GoogleRefused("google_unreachable", "Google did not give its keys");
      this.keys = new Map();
      for (const one of listed as (JsonWebKey & { kid?: unknown })[]) {
        if (typeof one.kid !== "string" || one.kty !== "RSA") continue;
        this.keys.set(one.kid, createPublicKey({ key: one, format: "jwk" }));
      }
      this.keysAt = Date.now();
    }
    const found = this.keys.get(kid);
    if (found === undefined) throw new GoogleRefused("google_refused", "the token is signed by a key Google does not list");
    return found;
  }

  /** Spends the code and reads who it was from the id token, checked against Google's keys. */
  async identify(input: { code: string; redirect: string; verifier: string; nonce: string }): Promise<GoogleIdentity> {
    const { status, body } = await this.ask(this.endpoints.token, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: input.code,
        code_verifier: input.verifier,
        client_id: this.options.clientId,
        client_secret: this.options.clientSecret,
        redirect_uri: input.redirect,
      }).toString(),
    });
    const token = body["id_token"];
    if (status !== 200 || typeof token !== "string") throw new GoogleRefused("google_refused", "Google did not take that code");
    return this.read(token, input.nonce);
  }

  private async read(token: string, nonce: string): Promise<GoogleIdentity> {
    const bad = (why: string): never => {
      throw new GoogleRefused("google_refused", why);
    };
    const parts = token.split(".");
    if (parts.length !== 3) bad("that is not a token");
    const [head, payload, signature] = parts as [string, string, string];
    const part = (text: string): Record<string, unknown> => {
      try {
        return (JSON.parse(Buffer.from(text, "base64url").toString("utf8")) ?? {}) as Record<string, unknown>;
      } catch {
        return bad("that is not a token");
      }
    };
    const header = part(head);
    if (header["alg"] !== "RS256" || typeof header["kid"] !== "string") bad("an algorithm Google does not sign with");
    const key = await this.key(String(header["kid"]));
    if (!verify("sha256", Buffer.from(`${head}.${payload}`), key, Buffer.from(signature, "base64url"))) bad("the token's signature is wrong");
    const claims = part(payload);
    if (!this.endpoints.issuers.includes(String(claims["iss"]))) bad("the token is another issuer's");
    const audience = Array.isArray(claims["aud"]) ? claims["aud"] : [claims["aud"]];
    if (!audience.includes(this.options.clientId) || (audience.length > 1 && claims["azp"] !== this.options.clientId)) bad("the token is for another client");
    if (claims["nonce"] !== nonce) bad("the token answers another request");
    if (typeof claims["exp"] !== "number" || claims["exp"] + SKEW_S < Date.now() / 1000) bad("the token has expired");
    const sub = claims["sub"];
    if (typeof sub !== "string" || sub === "" || sub.length > 255) bad("the token names nobody");
    return {
      sub: sub as string,
      email: typeof claims["email"] === "string" ? claims["email"] : null,
      emailVerified: claims["email_verified"] === true || claims["email_verified"] === "true",
    };
  }
}
