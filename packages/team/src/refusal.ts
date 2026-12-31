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

export const notFound = (): Refusal => new Refusal(404, "not_found", "not found");

export const badRequest = (message: string): Refusal => new Refusal(400, "bad_request", message);

export const newId = (prefix: string): string => `${prefix}_${randomBytes(8).toString("hex")}`;

export const clean = (text: string): string => text.replaceAll("\u0000", "").replace(/\p{Surrogate}/gu, "\uFFFD");

const MAX_DEPTH = 100;

export function cleanJson(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return clean(value);
  if (typeof value !== "object" || value === null) return value;
  if (depth >= MAX_DEPTH) return null;
  if (Array.isArray(value)) return value.map((one) => cleanJson(one, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([key, one]) => [clean(key), cleanJson(one, depth + 1)]));
}

const DRAINED_BYTES = 16 * 1024 * 1024;

export const tooLarge = async (c: Context): Promise<Response> => {
  try {
    let bytes = 0;
    for await (const chunk of c.req.raw.body ?? []) if ((bytes += chunk.length) > DRAINED_BYTES) break;
  } catch {}
  c.header("connection", "close");
  return jsonError(c, 413, "payload_too_large", "that body is too large");
};
