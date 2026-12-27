#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Prints the rules whose `paths:` match the files or folders named, or what is not committed, nearest match first. For programs that do not load `.claude/rules` by themselves. */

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

const git = (...args: string[]): string[] => execFileSync("git", ["-C", ROOT, ...args, "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
const changed = (): string[] => [...git("diff", "HEAD", "--name-only", "--no-renames"), ...git("ls-files", "--others", "--exclude-standard")];

const named = process.argv.slice(2).map((path) => relative(ROOT, resolve(path)).replaceAll(sep, "/"));
const asked = named.length > 0 ? named : changed();
if (asked.length === 0) {
  process.stdout.write("nothing is changed; name files or folders: node scripts/rules-for.ts packages/team/src/labels.ts\n");
  process.exit(0);
}

const found = readdirSync(join(ROOT, RULES)).filter((name) => name.endsWith(".md")).flatMap((name) => {
  const text = readFileSync(join(ROOT, RULES, name), "utf8").replaceAll("\r\n", "\n");
  const globs = [...(/^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? "").matchAll(/^\s*-\s+(.+?)\s*$/gm)].map((one) => one[1] ?? "");
  const hits = globs.filter((glob) => asked.some((path) => globToRe(glob).test(path) || (isFolder(path) && (path === "" || glob.startsWith(`${path}/`)))));
  if (hits.length === 0) return [];
  const near = Math.max(...hits.map((glob) => (glob.includes("*") ? glob.indexOf("*") : 1000)));
  return [{ name, near, title: [...text.matchAll(/^##? (.+)$/gm)].map((one) => one[1]).join(" | "), kb: (text.length / 1000).toFixed(1) }];
});

function isFolder(path: string): boolean {
  const at = join(ROOT, path);
  return existsSync(at) && statSync(at).isDirectory();
}

for (const one of found.sort((a, b) => b.near - a.near || Number(a.kb) - Number(b.kb))) process.stdout.write(`${RULES}/${one.name}  ${one.kb} KB  ${one.title}\n`);
if (found.length === 0) process.stdout.write("no rule covers these\n");
