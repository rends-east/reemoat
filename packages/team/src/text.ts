import { clean, Refusal } from "./refusal.js";

export const TEXT_MAX = 65_536;

const EXCERPT = 200;
const BEFORE = 60;

export const longerThan = (text: string, max: number): boolean => text.length > max && [...text].length > max;

export function excerpt(text: string, needles: string[]): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const lower = flat.toLowerCase();
  const at = needles.map((needle) => lower.indexOf(needle.toLowerCase())).find((i) => i >= 0) ?? 0;
  const from = Math.max(0, at - BEFORE);
  return clean(flat.slice(from, from + EXCERPT));
}

const ESCAPED = /^[ \t>]*(`{3,}(?![^\n`]*`)|~{3,})[\s\S]*?(?:^[ \t>]*\1[`~]*[ \t]*$|(?![\s\S]))|\\([!-/:-@[-`{-~])|\\(?=\n)|(?<!`)(`+)(?!`)(?:(?!\n\n)[\s\S])*?(?<!`)\3(?!`)|\[(?:\\.|[^[\]\\\n])*\]\(mention:\/\/[^)\s[]*\)|&#x([0-9a-f]+);|^ {4}(?=<)/gm;

export const asTyped = (source: string): string =>
  source.replace(ESCAPED, (all, _fence, escaped: string | undefined, _ticks, entity: string | undefined) => {
    if (escaped !== undefined) return escaped;
    if (entity !== undefined) return String.fromCodePoint(Math.min(parseInt(entity, 16), 0x10ffff));
    return /^(\\| {4})$/.test(all) ? "" : all;
  });

export function longText(value: unknown, what: string, before = ""): string {
  if (typeof value !== "string") throw new Refusal(400, "bad_request", `${what} must be a string`);
  const read = clean(value);
  if (longerThan(read, Math.max(TEXT_MAX, [...before].length))) throw new Refusal(413, "field_too_long", `${what} is at most ${TEXT_MAX} characters`);
  return read;
}

export interface TextEdit {
  old: string;
  new: string;
  all: boolean;
}

export const EDITS_MAX = 100;

export const notEdits = (): Refusal => new Refusal(400, "bad_request", `edits must be 1 to ${EDITS_MAX} of {old, new, all?}`);

export function editsOf(value: unknown): TextEdit[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > EDITS_MAX) throw notEdits();
  return value.map((one: unknown) => {
    const read = (typeof one === "object" && one !== null ? one : {}) as Record<string, unknown>;
    if (typeof read["old"] !== "string" || typeof read["new"] !== "string" || (read["all"] !== undefined && typeof read["all"] !== "boolean")) throw notEdits();
    return { old: clean(read["old"]), new: clean(read["new"]), all: read["all"] === true };
  });
}

export function applyEdits(
  before: string,
  edits: TextEdit[],
  limit: number,
  refused: (failure: { reason: string; index: number; matches?: number }) => Error,
  grown: (units: number) => Error,
): string {
  let content = before;
  for (const [index, edit] of edits.entries()) {
    const pieces = edit.old === "" ? [] : content.split(edit.old);
    const matches = Math.max(0, pieces.length - 1);
    const reason = edit.old === "" ? "empty" : matches === 0 ? "not_found" : matches > 1 && !edit.all ? "ambiguous" : null;
    if (reason !== null) throw refused({ reason, index, ...(reason === "empty" ? {} : { matches }) });
    const units = content.length + matches * (edit.new.length - edit.old.length);
    if (units > limit) throw grown(units);
    content = pieces.join(edit.new);
  }
  return content;
}
