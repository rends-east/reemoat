import { randomBytes } from "node:crypto";
import type { Context } from "hono";
import { jsonError, type ErrorStatus } from "../../../src/http.js";

export class Refusal extends Error {
  constructor(
    readonly status: ErrorStatus | 410 | 422 | 500,
    readonly code: string,
    message: string,
    readonly detail: unknown = null,
  ) {
    super(message);
  }
}

/** One answer for what does not exist and what is somebody else's. */
export const notFound = (): Refusal => new Refusal(404, "not_found", "not found");

export const badRequest = (message: string): Refusal => new Refusal(400, "bad_request", message);

/** As the identity service makes its ids. */
export const newId = (prefix: string): string => `${prefix}_${randomBytes(8).toString("hex")}`;

/** PostgreSQL holds neither a NUL nor half a surrogate pair. */
export const clean = (text: string): string => text.replaceAll("\u0000", "").replace(/\p{Surrogate}/gu, "\uFFFD");

const MAX_DEPTH = 100;

/** Every string and key of a JSON value; past the depth a parser's stack is sure of, nothing. */
export function cleanJson(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return clean(value);
  if (typeof value !== "object" || value === null) return value;
  if (depth >= MAX_DEPTH) return null;
  if (Array.isArray(value)) return value.map((one) => cleanJson(one, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([key, one]) => [clean(key), cleanJson(one, depth + 1)]));
}

const DRAINED_BYTES = 16 * 1024 * 1024;

/** What is still coming is let through first, within reason: a caller cut off while sending never reads why. */
export const tooLarge = async (c: Context): Promise<Response> => {
  try {
    let bytes = 0;
    for await (const chunk of c.req.raw.body ?? []) if ((bytes += chunk.length) > DRAINED_BYTES) break;
  } catch {
    // Taken already or cut off: the answer is the same.
  }
  c.header("connection", "close");
  return jsonError(c, 413, "payload_too_large", "that body is too large");
};
