import type { WireError } from "./wire";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly detail: unknown;
  readonly body: unknown;

  constructor(status: number, code: string, message: string, detail: unknown = null, body: unknown = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.detail = detail;
    this.body = body;
  }

  static isApiError(error: unknown): error is ApiError {
    return error instanceof ApiError;
  }
}

const TRANSPORT_TEXT = "the connection failed, and whether the request arrived is not known";

export function errorText(cause: unknown): string {
  if (cause instanceof Error && isTransportFailure(cause)) return TRANSPORT_TEXT;
  return ApiError.isApiError(cause) ? cause.message : String(cause);
}

export function meansMachineGone(error: unknown): boolean {
  if (!ApiError.isApiError(error)) return false;
  return (
    error.code === "no_tunnel" || error.code === "machine_over_limit" || error.code === "owner_disabled"
  );
}

export function meansDeviceKeyMissing(error: unknown): boolean {
  return ApiError.isApiError(error) && error.code === "device_key_required";
}

export function meansWrongMachine(error: unknown): boolean {
  return ApiError.isApiError(error) && error.code === "wrong_machine";
}

export function meansRestartRefused(error: unknown): boolean {
  return ApiError.isApiError(error) && error.code === "turn_in_flight";
}

export function meansRouteAbsent(error: unknown): boolean {
  return ApiError.isApiError(error) && error.status === 404 && error.code === `http_${error.status}`;
}

export function isTransportFailure(error: unknown): boolean {
  return !ApiError.isApiError(error);
}

export function meansLater(error: unknown): boolean {
  if (!ApiError.isApiError(error)) return false;
  return error.code === "unreachable" || error.code === "no_tunnel" || error.code === "tunnel_failed";
}

export function answerAlreadyLanded(error: unknown, expiredCode: string): boolean {
  if (!ApiError.isApiError(error) || error.status !== 409) return false;
  const body = error.body as { repeat?: boolean } | null;
  const detail = error.detail as { repeat?: boolean } | null;
  return body?.repeat === true || detail?.repeat === true || error.code === expiredCode;
}

export function parseBody<T>(status: number, statusText: string, text: string): T {
  let parsed: unknown = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (status < 200 || status >= 300) {
    const envelope = parsed as WireError | null;
    const wire = envelope?.error;
    throw new ApiError(
      status,
      wire?.code ?? `http_${status}`,
      wire?.message ?? (text.slice(0, 200) || statusText || "request failed"),
      wire?.detail ?? null,
      parsed,
    );
  }

  return parsed as T;
}

export async function readJson<T>(response: Response): Promise<T> {
  return parseBody<T>(response.status, response.statusText, await response.text());
}

export function contentTypeFor(body: BodyInit | null | undefined): string | null {
  if (body === undefined || body === null) return null;
  if (typeof body === "string") return "application/json";
  if (body instanceof Blob && body.type.length > 0) return body.type;
  return "application/octet-stream";
}
