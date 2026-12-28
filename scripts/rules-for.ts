#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Prints the rules covering the files or folders named, or what is not committed: short ones whole, of a long one each statement by its line. */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RULES = ".claude/rules";

function globToRe(glob: string): RegExp {
  const re = glob
    .replaceAll(/[.+^${}()|[\]\\]/g, "\\$&")
    .replaceAll("**/*", "\0")
    .replaceAll("**", "\0")
    .replaceAll("*", "[^/]*")
    .replaceAll("\0", ".*");
  return new RegExp(`^${re}(?:/.*)?$`);
}

const git = (...args: string[]): string[] => execFileSync("git", ["-C", ROOT, ...args], { encoding: "utf8" }).split("\0").filter(Boolean);
const args = process.argv.slice(2);
const review = args.length === 0 || args[0] === "--base";
if (args[0] === "--base" && (args.length !== 2 || !args[1] || args[1].startsWith("-"))) {
  throw new Error("usage: node scripts/rules-for.ts [--base <ref> | paths...]");
}
const asked = review
  ? [...git("diff", "-z", "--name-only", "--no-renames", ...(args[1] ? ["--merge-base", args[1]] : ["HEAD"]), "--"),
     ...git("ls-files", "-z", "--others", "--exclude-standard")]
  : args.map((path) => relative(ROOT, resolve(path)).replaceAll(sep, "/"));
if (asked.length === 0) {
  process.stdout.write("nothing is changed; name files or folders: node scripts/rules-for.ts packages/team/src/labels.ts\n");
  process.exit(0);
}

/** Rules up to `short` are printed whole, while all of them fit in `room`: a review holds a diff against what they say, so it is given more. */
const [short, space] = review ? [6_000, 16_000] : [4_000, 8_000];
let room = space;
/** Past this a statement that names a file is cut to its first words, as every other one is. */
const WHOLE_CHARS = 600;
const files = new Set(asked.filter((path) => /\.\w+$/.test(path)).map((path) => path.split("/").pop() ?? path));
const names = [...files].map((name) => new RegExp(`(?<![\\w.-])${name.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`));

function isFolder(path: string): boolean {
  const at = join(ROOT, path);
  return existsSync(at) && statSync(at).isDirectory();
}

const folders = new Set(review ? [] : asked.filter(isFolder));
const covers = (glob: string, path: string): boolean => globToRe(glob).test(path) || (folders.has(path) && (path === "" || glob.startsWith(`${path}/`)));

/** The statements of a rule with their lines: a bullet, a paragraph or a row of a table is one. */
function statements(lines: string[]): { at: number; text: string }[] {
  const out: { at: number; text: string }[] = [];
  let open = false;
  let skipped = false;
  for (const [n, line] of lines.entries()) {
    // A listing or a note to the writer is no statement.
    if (/^(```|<!--)/.test(line) || skipped) {
      skipped = /^```/.test(line) ? !skipped : !line.includes("-->") && (skipped || line.startsWith("<!--"));
      open = false;
      continue;
    }
    if (line.trim() === "" || /^\|[\s|:-]*\|$/.test(line)) open = false;
    else if (/^(#|[-*] |\||\d+\. )/.test(line) || !open) {
      out.push({ at: n + 1, text: line });
      open = !/^(#|\|)/.test(line);
    } else (out.at(-1) ?? { text: "" }).text += ` ${line.trim()}`;
  }
  return out;
}

function lead(text: string): string {
  const bold = /^(?:[-*] |\| )?\*\*(.+?)\*\*/.exec(text)?.[1];
  if (bold !== undefined && bold.length > 24) return bold;
  const plain = text.replace(/^([-*] |\| ?)/, "").replaceAll("**", "");
  const end = /[.:;](?= [A-Z`(]|$)/.exec(plain.slice(0, 150))?.index ?? -1;
  return end > 24 ? plain.slice(0, end) : `${plain.slice(0, 110).replace(/ \S*$/, "")}…`;
}

const found = readdirSync(join(ROOT, RULES)).filter((name) => name.endsWith(".md")).flatMap((name) => {
  const text = readFileSync(join(ROOT, RULES, name), "utf8").replaceAll("\r\n", "\n");
  const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? "";
  const globs = [...front.matchAll(/^\s*-\s+(.+?)\s*$/gm)].map((one) => one[1] ?? "");
  const covered = asked.filter((path) => globs.some((glob) => covers(glob, path))).length;
  if (covered === 0) return [];
  // `also:` is a weaker tie, and a folder names more rules than its files need.
  const own = front.slice(0, front.search(/^also:/m) >>> 0).split("\n").map((line) => line.replace(/^\s*- /, "").trim());
  const close = asked.some((path) => own.some((glob) => glob !== "" && globToRe(glob).test(path)));
  const lines = text.split("\n");
  for (let n = 0; n < front.split("\n").length + 2; n += 1) lines[n] = "";
  return [{ name, covered, close, size: text.length, body: lines.join("\n").trim(), says: statements(lines) }];
});

let printed = "";
for (const one of found.sort((a, b) => b.covered - a.covered || a.size - b.size)) {
  const whole = one.close && one.size <= Math.min(short, room);
  printed += `\n== ${RULES}/${one.name}, ${whole ? "whole" : `${(one.size / 1000).toFixed(0)} KB: its statements by line`}\n`;
  if (whole) {
    room -= one.size;
    printed += `${one.body}\n`;
    continue;
  }
  for (const { at, text } of one.says) {
    const named = names.some((name) => name.test(text));
    if (/^\|/.test(text) && !named) continue;
    printed += /^#/.test(text) ? `${text}\n` : `${at}: ${named && text.length <= WHOLE_CHARS ? text.replace(/^[-*] /, "") : lead(text)}\n`;
  }
}
process.stdout.write(found.length === 0 ? "no rule covers these\n" : printed);
