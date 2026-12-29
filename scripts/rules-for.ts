#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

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
const paths = review
  ? [...git("diff", "-z", "--name-only", "--no-renames", ...(args[1] ? ["--merge-base", args[1]] : ["HEAD"]), "--"),
     ...git("ls-files", "-z", "--others", "--exclude-standard")]
  : args.map((path) => relative(ROOT, resolve(path)).replaceAll(sep, "/"));
const asked = [...new Set(paths)];
if (asked.length === 0) {
  process.stdout.write("nothing is changed; name files or folders: node scripts/rules-for.ts packages/team/src/labels.ts\n");
  process.exit(0);
}

// A review checks every statement against a diff. An edit usually needs only a few passages.
const [short, space] = review ? [6_000, 16_000] : [1_500, 3_000];
let room = space;
const WHOLE_CHARS = 600;
const files = new Set(asked.filter((path) => /\.\w+$/.test(path)).map((path) => path.split("/").pop() ?? path));
const names = [...files].map((name) => new RegExp(`(?<![\\w.-])${name.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`));

function isFolder(path: string): boolean {
  const at = join(ROOT, path);
  return existsSync(at) && statSync(at).isDirectory();
}

const folders = new Set(review ? [] : asked.filter(isFolder));

function statements(lines: string[]) {
  const out: { at: number; end: number; text: string }[] = [];
  let open = false;
  let skipped = false;
  for (const [n, line] of lines.entries()) {
    // A listing or a note to the writer is no statement.
    if (/^(```|<!--)/.test(line) || skipped) {
      skipped = /^```/.test(line) ? !skipped : !line.includes("-->") && (skipped || line.startsWith("<!--"));
      open = false;
      continue;
    }
    const previous = out.at(-1);
    if (line.trim() === "" || /^\|[\s|:-]*\|$/.test(line)) open = false;
    else if (/^(#|[-*] |\||\d+\. )/.test(line) || !open || !previous) {
      out.push({ at: n + 1, end: n + 1, text: line });
      open = !/^(#|\|)/.test(line);
    } else {
      previous.text += ` ${line.trim()}`;
      previous.end = n + 1;
    }
  }
  return out;
}

function lead(text: string): string {
  const row = /^\|\s*([^|]+)\|/.exec(text)?.[1]?.trim();
  const bold = /^(?:[-*] )?\*\*(.+?)\*\*/.exec(text)?.[1];
  const plain = (row || (bold && bold.length >= 12 ? bold : text)).replace(/^[-*] /, "").replaceAll("**", "");
  if (plain.length <= 76) return plain;
  const first = plain.slice(0, 76);
  const end = /[.:;](?= [A-Z`(])/.exec(first)?.index ?? -1;
  return end > 18 ? first.slice(0, end + 1) : `${first.replace(/ \S*$/, "")}…`;
}

const found = readdirSync(join(ROOT, RULES)).filter((name) => name.endsWith(".md")).flatMap((name) => {
  const text = readFileSync(join(ROOT, RULES, name), "utf8").replaceAll("\r\n", "\n");
  const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? "";
  const also = front.search(/^also:/m);
  let close = false;
  const matches = new Set<string>();
  for (const item of front.matchAll(/^\s*-\s+(.+?)\s*$/gm)) {
    const glob = item[1]!;
    const re = globToRe(glob);
    for (const path of asked) {
      if (re.test(path)) {
        matches.add(path);
        if (also < 0 || item.index < also) close = true;
      } else if (folders.has(path) && (path === "" || glob.startsWith(`${path}/`))) matches.add(path);
    }
  }
  const covered = matches.size;
  if (covered === 0) return [];
  const lines = text.split("\n");
  lines.fill("", 0, front.split("\n").length + 2);
  return [{ name, covered, close, size: text.length, lines }];
});

let printed = "";
for (const one of found.sort((a, b) => b.covered - a.covered || a.size - b.size)) {
  const whole = one.close && one.size <= Math.min(short, room);
  printed += `\n== ${RULES}/${one.name}, ${whole ? "whole" : "lines"}\n`;
  if (whole) {
    room -= one.size;
    printed += `${one.lines.join("\n").trim()}\n`;
    continue;
  }
  for (const { at, end, text } of statements(one.lines)) {
    const named = text.length <= WHOLE_CHARS && names.some((name) => name.test(text));
    const range = at === end ? at : `${at}-${end}`;
    printed += /^#/.test(text) ? `${text}\n` : `${range}: ${named ? text.replace(/^[-*] /, "") : lead(text)}\n`;
  }
}
process.stdout.write(found.length === 0 ? "no rule covers these\n" : printed);
