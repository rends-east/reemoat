import { createHash } from "node:crypto";
import { jwkToPublicKey } from "./token.js";
import { describeError } from "./http.js";
import { weighAnnouncement } from "./keyset.js";

export type EnrollErrorCode =
  | "unreachable"
  | "local_network"
  | "timeout"
  | "code_rejected"
  | "bad_response"
  | "no_usable_keys";

function localNetworkBlocked(error: unknown): boolean {
  const cause = error instanceof Error ? (error as { cause?: unknown }).cause : undefined;
  if (!(cause instanceof Error)) return false;
  const code = (cause as { code?: unknown }).code;
  if (code !== "EHOSTUNREACH" && code !== "ENETUNREACH") return false;
  const address = (cause as { address?: unknown }).address;
  return typeof address === "string" && isPrivateAddress(address);
}

function isPrivateAddress(address: string): boolean {
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/.exec(address);
  if (v4 !== null) {
    const first = Number(v4[1]);
    const second = Number(v4[2]);
    return (
      first === 10 ||
      (first === 172 && second >= 16 && second <= 31) ||
      (first === 192 && second === 168) ||
      (first === 169 && second === 254)
    );
  }
  const v6 = address.toLowerCase();
  return /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6);
}

function causeOf(error: unknown): string {
  const cause = error instanceof Error ? (error as { cause?: unknown }).cause : undefined;
  if (!(cause instanceof Error)) return "";
  const code = (cause as { code?: unknown }).code;
  return ` (${typeof code === "string" && code.length > 0 ? `${code}: ` : ""}${cause.message})`;
}

export class EnrollError extends Error {
  constructor(
    readonly code: EnrollErrorCode,
    message: string,
    readonly detail: unknown = null,
  ) {
    super(message);
    this.name = "EnrollError";
  }
}

export interface EnrollResult {
  machineId: string;
  issuer: string;
  keys: { kid: string; jwk: unknown }[];
  tunnelKey: string | null;
  root: { kid: string; jwk: unknown } | null;
  keysetVersion: number | null;
}

export interface EnrollOptions {
  controlPlane: string;
  code: string;
  machineKey?: string;
  timeoutMs?: number;
}

const DEFAULT_ENROLL_TIMEOUT_MS = 15_000;

export function codeFingerprint(code: string): string {
  return createHash("sha256").update(code.trim(), "utf8").digest("hex").slice(0, 32);
}

export async function enroll(options: EnrollOptions): Promise<EnrollResult> {
  const url = new URL("/v1/enroll", options.controlPlane);
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? DEFAULT_ENROLL_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const machineKey = options.machineKey?.trim() ?? "";
  const payload: Record<string, unknown> = { code: options.code.trim() };
  if (machineKey.length > 0) payload["machineKey"] = machineKey;

  let body: unknown;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    body = await response.json().catch((error: unknown) => {
      if (controller.signal.aborted) throw error;
      return null;
    });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new EnrollError("timeout", `the control plane at ${url.origin} did not answer within ${timeoutMs / 1000}s`);
    }
    throw new EnrollError(
      localNetworkBlocked(error) ? "local_network" : "unreachable",
      `could not reach the control plane at ${url.origin}: ${describeError(error)}${causeOf(error)}`,
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const detail = readError(body);
    throw new EnrollError(
      "code_rejected",
      `the control plane refused this enrollment code (${response.status}${detail ? `: ${detail}` : ""})`,
      body,
    );
  }

  return parseEnrollResponse(body);
}

export function parseEnrollResponse(body: unknown): EnrollResult {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new EnrollError("bad_response", "the control plane did not return a JSON object");
  }
  const fields = body as Record<string, unknown>;
  const machineId = fields["machineId"];
  const issuer = fields["issuer"];
  const rawKeys = fields["keys"];

  if (typeof machineId !== "string" || machineId.length === 0) {
    throw new EnrollError("bad_response", "the enrollment response carried no machineId");
  }
  if (typeof issuer !== "string" || issuer.length === 0) {
    throw new EnrollError("bad_response", "the enrollment response carried no issuer");
  }
  if (!Array.isArray(rawKeys) || rawKeys.length === 0) {
    throw new EnrollError("bad_response", "the enrollment response carried no keys");
  }

  const keys: { kid: string; jwk: unknown }[] = [];
  for (const entry of rawKeys) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const kid = record["kid"];
    const jwk = record["jwk"];
    if (typeof kid !== "string" || kid.length === 0) continue;
    if (jwkToPublicKey(jwk) === null) continue;
    keys.push({ kid, jwk });
  }

  if (keys.length === 0) {
    throw new EnrollError(
      "no_usable_keys",
      "the control plane returned keys, but none of them was a usable Ed25519 public key",
    );
  }

  const rawTunnelKey = fields["tunnelKey"];
  const tunnelKey = typeof rawTunnelKey === "string" && rawTunnelKey.length > 0 ? rawTunnelKey : null;

  const root = readRoot(fields["root"]);
  const keyset = fields["keyset"];
  const weighed = weighAnnouncement(
    { issuer, keys, root, keysetVersion: null },
    { statement: typeof keyset === "string" && keyset.length > 0 ? keyset : null, endorsements: [] },
  );

  return {
    machineId,
    issuer,
    keys: [...weighed.next.keys],
    tunnelKey,
    root,
    keysetVersion: weighed.next.keysetVersion,
  };
}

function readRoot(value: unknown): { kid: string; jwk: unknown } | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const kid = record["kid"];
  if (typeof kid !== "string" || kid.length === 0) return null;
  return jwkToPublicKey(record["jwk"]) === null ? null : { kid, jwk: record["jwk"] };
}

function readError(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null;
  const error = (body as Record<string, unknown>)["error"];
  if (typeof error !== "object" || error === null) return null;
  const fields = error as Record<string, unknown>;
  const code = fields["code"];
  const message = fields["message"];
  if (typeof code === "string" && typeof message === "string") return `${code} — ${message}`;
  return typeof code === "string" ? code : null;
}

