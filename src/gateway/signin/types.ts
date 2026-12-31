export interface IdentityTransport {
  postForm(url: string, form: Record<string, string>, signal: AbortSignal): Promise<IdentityAnswer>;
  getJson(url: string, signal: AbortSignal): Promise<IdentityAnswer>;
}

export interface IdentityAnswer {
  status: number;
  body: unknown;
}

export interface SignInTokens {
  clientId: string;
  access: string;
  refresh: string;
  expiresAt: number;
  account: string | null;
}

export interface SignInAttempt {
  authorizeUrl: string;
  state: string;
  verifier: string;
  nonce: string;
  redirectUri: string;
  hostId: string;
}

export class SignInError extends Error {
  constructor(
    readonly code: "sign_in_refused" | "sign_in_not_eligible" | "sign_in_unreachable" | "sign_in_malformed",
    message: string,
  ) {
    super(message);
    this.name = "SignInError";
  }
}

export interface SignInFlow {
  id: string;
  authorizeOrigin: string;
  begin(input: { redirectUri: string; hostId: string }): SignInAttempt;
  complete(
    attempt: SignInAttempt,
    redirected: URLSearchParams,
    transport: IdentityTransport,
    now: number,
    signal: AbortSignal,
  ): Promise<SignInTokens>;
  refresh(held: SignInTokens, transport: IdentityTransport, now: number, signal: AbortSignal): Promise<SignInTokens | "signed_out">;
}
