/** Skills in words, and what is compared or kept of them; no React, so the checks can run it. */
import { ApiError, errorText } from "../../http";
import type { Skill, SkillLink, SkillSnapshot, SkillVersion } from "./types";

export const MAIN_FILE = "SKILL.md";

export function searched<S extends Pick<Skill, "name" | "description">>(skills: readonly S[], query: string): S[] {
  const needle = query.trim().toLowerCase();
  return needle === "" ? [...skills] : skills.filter((one) => `${one.name}\n${one.description}`.toLowerCase().includes(needle));
}

export function audienceWords(skill: Pick<Skill, "visibility" | "people">): string {
  if (skill.visibility === "workspace") return "Everybody in the workspace";
  const n = skill.people.length;
  return n === 0 ? "Only its creator and admins" : `Its creator, admins and ${n} ${n === 1 ? "other person" : "other people"}`;
}

export function refreshedWords(before: { content: number }, after: { content: number }): string {
  return before.content === after.content ? "Read again. Nothing an agent reads has changed." : "Read again. The skill now reads as its source does, and agents wait for it to be accepted.";
}

export function sourceWords(source: Skill["source"]): string {
  if (source.type === "archive") return "Imported from an archive";
  if (source.type === "github") return "From GitHub";
  if (source.type === "machine") return "From a machine";
  return "Written here";
}

export function stateWords(link: Pick<SkillLink, "state">, mine: boolean): string {
  if (link.state === "active") return "In use";
  if (link.state === "disabled") return "Switched off";
  if (link.state === "changed") return `Changed since it was accepted, so not used until ${mine ? "you accept" : "the machine's owner accepts"} it`;
  return `Waits for ${mine ? "you" : "the machine's owner"} to accept`;
}

export const waitsAcceptance = (link: Pick<SkillLink, "state">): boolean => link.state === "pending" || link.state === "changed";

const WHY: Record<string, string> = {
  tools_unsupported: "this agent cannot use tools",
  not_accepted: "the machine's owner has not accepted it",
  restricted: "not everybody behind the run may see it",
  too_large: "it is too large",
};

/** A reason that is a whole sentence, so it is not said as "Left out: …, because …". */
export const GITHUB_UNAVAILABLE = "GitHub's App did not answer, so the machine's git was used";
export const GITHUB_GIT_TOO_OLD = "The machine's git is older than 2.32, so it worked by its own keys";

export const whyWords = (why: string): string => WHY[why] ?? why.replaceAll("_", " ");

const SKIPPED: Record<string, string> = {
  link: "a link",
  hidden: "a hidden file",
  unsafe_path: "its path is not allowed",
  license: "a licence file",
  binary: "not a text file",
  main_file_name: `a second ${MAIN_FILE}`,
  too_large: "larger than 1 MiB",
  unreadable: "could not be read",
};

export const skippedWords = (why: string): string => SKIPPED[why] ?? why.replaceAll("_", " ");

const BINARY = /\.(png|jpe?g|gif|webp|bmp|ico|avif|pdf|docx?|xlsx?|pptx?|zip|gz|tgz|7z|rar|tar|jar|exe|dll|so|dylib|bin|wasm|pyc|mp[34]|wav|mov|woff2?|ttf|otf|sqlite|db)$/i;

/** Read as text on the server, so bytes that were none show as replacement or control characters. */
export const isBinary = (path: string, content: string): boolean => BINARY.test(path) || /[\u0000-\u0008\u000E-\u001A\uFFFD]/.test(content);

/** Null for a path a file of a skill may have, as the server judges it. */
export function pathProblem(path: string, taken: readonly string[]): string | null {
  if (path === "") return "Name the file.";
  if (path.includes("\\") || /^[A-Za-z]:/.test(path) || path.split("/").some((part) => part === "" || part === "." || part === "..")) {
    return "Use a relative path with /, without . or .. parts.";
  }
  if (path.toLowerCase() === MAIN_FILE.toLowerCase()) return `${MAIN_FILE} is the skill's own text.`;
  return taken.some((one) => one.toLowerCase() === path.toLowerCase()) ? "There is a file with that path already." : null;
}

export interface Change {
  path: string;
  oldText: string | null;
  newText: string;
  what: "added" | "removed" | "changed";
}

/** What differs from `before` to `after`; a null `before` is a first reading, where all of it is new. */
export function changes(before: SkillSnapshot | null, after: SkillSnapshot): Change[] {
  const parts = (one: SkillSnapshot): Map<string, string> => new Map([["Name", one.name], ["Description", one.description], [MAIN_FILE, one.text], ...one.files.map((file): [string, string] => [file.path, file.content])]);
  const old = before === null ? new Map<string, string>() : parts(before);
  const now = parts(after);
  const out: Change[] = [];
  for (const [path, newText] of now) {
    const oldText = old.get(path) ?? null;
    if (before === null && path === "Description" && newText === "") continue;
    if (oldText !== newText) out.push({ path, oldText, newText, what: oldText === null ? "added" : "changed" });
  }
  for (const [path, oldText] of old) if (!now.has(path)) out.push({ path, oldText, newText: "", what: "removed" });
  return out;
}

/** The newest version that reads as the accepted content did. */
export const acceptedVersion = (versions: readonly SkillVersion[], accepted: number | null | undefined): number | null =>
  accepted == null ? null : (versions.filter((one) => one.content === accepted).sort((a, b) => b.number - a.number)[0]?.number ?? null);

export interface Fields {
  name: string;
  description: string;
  text: string;
}

/** What is typed, over the skill as it was when the typing began. */
export interface Editing {
  base: Fields & { revision: number };
  mine: Fields;
}

const KEYS = ["name", "description", "text"] as const;

export const editingOf = (skill: Fields & { revision: number }): Editing => ({
  base: { name: skill.name, description: skill.description, text: skill.text, revision: skill.revision },
  mine: { name: skill.name, description: skill.description, text: skill.text },
});

/** Only what was typed over, so that another's change of the rest stays. */
export function patchOf(editing: Editing): Partial<Fields> {
  return Object.fromEntries(KEYS.filter((key) => editing.mine[key] !== editing.base[key]).map((key) => [key, editing.mine[key]]));
}

export const dirty = (editing: Editing): boolean => Object.keys(patchOf(editing)).length > 0;

/**
 * The skill read again: an untouched form takes it, a typed one moves to it only where the words are as they were.
 * Otherwise the old base stays, and the next save is refused.
 */
export function rebase(editing: Editing, server: Fields & { revision: number }): Editing {
  if (server.revision === editing.base.revision) return editing;
  if (!dirty(editing) || KEYS.every((key) => server[key] === editing.mine[key])) return editingOf(server);
  return KEYS.every((key) => server[key] === editing.base[key]) ? { ...editing, base: { ...editing.base, revision: server.revision } } : editing;
}

/** Their save is in: mine are kept over it, only for what I typed over. */
export function overTheirs(editing: Editing, theirs: Fields & { revision: number }): Editing {
  const typed = patchOf(editing);
  const next = editingOf(theirs);
  return { ...next, mine: { ...next.mine, ...typed } };
}

export const conflicted = (cause: unknown): boolean => ApiError.isApiError(cause) && cause.code === "revision_conflict";

export function refusalWords(cause: unknown): string {
  if (!ApiError.isApiError(cause)) return errorText(cause);
  if (cause.code === "skill_access_denied") return "This skill is shared with particular people, and you are not one of them.";
  if (cause.code === "skill_name_taken") return "Another skill here has that name. Choose another one.";
  if (cause.code === "revision_conflict") return "It has changed since you read it.";
  if (cause.code === "bad_source") return `The address did not work: ${cause.message}.`;
  if (cause.code === "upstream_unavailable") return "The source did not answer as it should. Try again later.";
  if (cause.code === "upstream_limited") return "The source takes no more requests for now. Try again later.";
  if (cause.code === "upstream_timeout") return "The source did not answer in time. Try again.";
  if (cause.code === "payload_too_large") return "It is larger than a skill may be.";
  if (cause.code === "too_many_skills") return "There are as many skills as there may be.";
  return errorText(cause);
}

export interface Line {
  kind: "same" | "add" | "del";
  text: string;
}

const MAX_CELLS = 4_000_000;

/** Every line of both sides, none left out: what is accepted is read from this. */
export function lineDiff(before: string, after: string): Line[] {
  const [a, b] = [before === "" ? [] : before.split("\n"), after === "" ? [] : after.split("\n")];
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  const [x, y] = [a.slice(head, a.length - tail), b.slice(head, b.length - tail)];
  const say = (kind: Line["kind"], lines: string[]): Line[] => lines.map((text) => ({ kind, text }));
  const middle: Line[] = [];
  if (x.length * y.length > MAX_CELLS) middle.push(...say("del", x), ...say("add", y));
  else {
    const width = y.length + 1;
    const common = new Uint32Array((x.length + 1) * width);
    for (let i = x.length - 1; i >= 0; i -= 1) {
      for (let j = y.length - 1; j >= 0; j -= 1) {
        common[i * width + j] = x[i] === y[j] ? common[(i + 1) * width + j + 1]! + 1 : Math.max(common[(i + 1) * width + j]!, common[i * width + j + 1]!);
      }
    }
    let [i, j] = [0, 0];
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) {
        middle.push({ kind: "same", text: x[i]! });
        i += 1;
        j += 1;
      } else if (i < x.length && (j === y.length || common[(i + 1) * width + j]! >= common[i * width + j + 1]!)) middle.push({ kind: "del", text: x[i++]! });
      else middle.push({ kind: "add", text: y[j++]! });
    }
  }
  return [...say("same", a.slice(0, head)), ...middle, ...say("same", a.slice(a.length - tail))];
}
