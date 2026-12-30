/** Small readers and cuts of a value that more than one module takes. */

export function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

export function whole<T>(value: unknown, fallback: T): number | T {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : fallback;
}

/** Unreadable is null: a row or a line that cannot be read is passed over, never a failure. */
export function parsedJson(value: unknown): unknown {
  if (typeof value !== "string") return null;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    // Not JSON.
    return null;
  }
}

export function shortString(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max && !/[\u0000-\u001f]/.test(value);
}
