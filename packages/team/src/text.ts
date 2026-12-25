import { clean, Refusal } from "./refusal.js";

export const TEXT_MAX = 65_536;

/** Code points, not UTF-16 units. */
export const longerThan = (text: string, max: number): boolean => text.length > max && [...text].length > max;

/** A comment's or a description's text; one already longer than allowed may be changed but not grow. */
export function longText(value: unknown, what: string, before = ""): string {
  if (typeof value !== "string") throw new Refusal(400, "bad_request", `${what} must be a string`);
  const read = clean(value);
  if (longerThan(read, Math.max(TEXT_MAX, [...before].length))) throw new Refusal(413, "field_too_long", `${what} is at most ${TEXT_MAX} characters`);
  return read;
}
