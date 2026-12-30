import type { Context } from "hono";
import { badRequest, clean, notFound, Refusal } from "./refusal.js";
import { longerThan } from "./text.js";

/** The readers of what a request carries: each answers the value or refuses it. */

type Refused = (message: string) => Refusal;

export const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export const isId = (value: unknown): value is string => typeof value === "string" && /^\w{1,100}$/.test(value);

/** An id that could not be one is one that does not exist. */
export function id(value: unknown): string {
  if (!isId(value)) throw notFound();
  return value;
}

/** An id out of the path. */
export function part(c: Context<any>, key: string, refused: () => Refusal = notFound): string {
  const value = c.req.param(key) ?? "";
  if (!isId(value)) throw refused();
  return value;
}

export function string(value: unknown, what: string): string {
  if (typeof value !== "string") throw badRequest(`${what} must be a string`);
  return clean(value);
}

export function text(value: unknown, what: string, max: number, min = 0): string {
  const read = string(value, what);
  if (read.length < min || read.length > max) throw badRequest(`${what} must be ${min} to ${max} characters`);
  return read;
}

export function sized(value: unknown, what: string, max: number, empty = true): string {
  const read = string(value, what);
  if (longerThan(read, max)) throw new Refusal(413, "field_too_long", `${what} is at most ${max} characters`);
  if (!empty && read.trim() === "") throw badRequest(`${what} must not be empty`);
  return read;
}

export function oneOf<T extends string>(value: unknown, allowed: readonly T[], what: string, code = "bad_request"): T {
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) throw new Refusal(400, code, `${what} must be one of ${allowed.join(", ")}`);
  return value as T;
}

export function fields(value: unknown, what: string, refused: Refused = badRequest): Record<string, unknown> {
  if (!isObject(value)) throw refused(`${what} must be an object`);
  return value;
}

export function whole(value: unknown, what: string, min: number, max: number, said = "must be"): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) throw badRequest(`${what} ${said} ${min} to ${max}`);
  return value;
}
