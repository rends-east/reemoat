/** The browser's half of a passkey: the server's base64url in, the browser's bytes out, and back. */

const bytes = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0));

const text = (buffer: ArrayBuffer): string => btoa(String.fromCharCode(...new Uint8Array(buffer))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

export const passkeysSupported = (): boolean => typeof window !== "undefined" && typeof window.PublicKeyCredential === "function";

export interface PasskeyAnswer {
  id: string;
  response: Record<string, string>;
}

interface Listed {
  type: "public-key";
  id: string;
}

export interface CreationOptions {
  rp: { id: string; name: string };
  user: { id: string; name: string; displayName: string };
  challenge: string;
  pubKeyCredParams: { type: "public-key"; alg: number }[];
  timeout: number;
  attestation: "none";
  authenticatorSelection: AuthenticatorSelectionCriteria;
  excludeCredentials: Listed[];
}

export interface RequestOptions {
  challenge: string;
  rpId: string;
  timeout: number;
  userVerification: "required";
  allowCredentials: Listed[];
}

const listed = (all: Listed[]): PublicKeyCredentialDescriptor[] => all.map((one) => ({ type: one.type, id: bytes(one.id) }));

export async function createPasskey(options: CreationOptions): Promise<PasskeyAnswer> {
  const made = (await navigator.credentials.create({
    publicKey: { ...options, challenge: bytes(options.challenge), user: { ...options.user, id: bytes(options.user.id) }, excludeCredentials: listed(options.excludeCredentials) },
  })) as PublicKeyCredential;
  const response = made.response as AuthenticatorAttestationResponse;
  return { id: made.id, response: { clientDataJSON: text(response.clientDataJSON), attestationObject: text(response.attestationObject) } };
}

export async function getPasskey(options: RequestOptions): Promise<PasskeyAnswer> {
  const got = (await navigator.credentials.get({
    publicKey: { ...options, challenge: bytes(options.challenge), allowCredentials: listed(options.allowCredentials) },
  })) as PublicKeyCredential;
  const response = got.response as AuthenticatorAssertionResponse;
  return {
    id: got.id,
    response: {
      clientDataJSON: text(response.clientDataJSON),
      authenticatorData: text(response.authenticatorData),
      signature: text(response.signature),
      ...(response.userHandle === null ? {} : { userHandle: text(response.userHandle) }),
    },
  };
}

/** A dismissed or timed-out prompt, which is not worth an error. */
export const passkeyCancelled = (error: unknown): boolean => error instanceof Error && (error.name === "NotAllowedError" || error.name === "AbortError");
