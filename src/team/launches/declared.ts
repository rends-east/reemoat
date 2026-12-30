import { constants } from "node:fs";
import { open, readdir, realpath } from "node:fs/promises";
import { hostname } from "node:os";
import { join, sep } from "node:path";

import { TEAM_LAUNCH_LABEL_MAX_CHARS, TEAM_LAUNCH_NAME, TEAM_LAUNCH_REPO_MAX_CHARS, TEAM_LAUNCH_START_MAX_CHARS, TEAM_LAUNCH_URL_MAX_CHARS } from "@reemoat/protocol";

/** `.reemoat/launches.toml`: what a repository says can be started from it. */

export const LAUNCH_FILE = join(".reemoat", "launches.toml");
export const PORT_VAR = "REEMOAT_PORT";

const FILE_BYTES = 64 * 1024;
const PER_FILE = 50;
const FOLDERS_MAX = 200;
const HOUR = 60 * 60_000;
const TTL_MIN = 60_000;
const TTL_MAX = 168 * HOUR;
const KEYS = new Set(["start", "label", "url", "ready", "stop", "ttl"]);

export interface Declared {
  /** The folder under the run's it was found in; empty for the run's own. */
  repo: string;
  /** Where its commands run. */
  dir: string;
  name: string;
  label: string;
  start: string;
  /** With `$REEMOAT_PORT` still in them; empty for none. */
  url: string;
  ready: string;
  stop: string;
  ttlMs: number;
}

export interface Found {
  entries: Declared[];
  /** One line a file or entry that was not taken. */
  errors: string[];
}

export class LaunchFileError extends Error {}

export const withPort = (text: string, port: number): string => text.replaceAll(/\$\{REEMOAT_PORT\}|\$REEMOAT_PORT(?![A-Z0-9_])/g, String(port));

const bad = (line: number, why: string): LaunchFileError => new LaunchFileError(`line ${line}: ${why}`);

/** One string in either quotes, then nothing but a comment. */
function quoted(text: string, line: number): string {
  const quote = text[0];
  if (quote !== '"' && quote !== "'") throw bad(line, "a value must be a string in quotes");
  if (text.startsWith(quote.repeat(3))) throw bad(line, "strings of several lines are not read");
  let value = "";
  for (let at = 1; at < text.length; at += 1) {
    const char = text[at]!;
    if (char === quote) {
      if (!/^\s*(#.*)?$/.test(text.slice(at + 1))) throw bad(line, "something follows the string");
      return value;
    }
    if (quote === '"' && char === "\\") {
      const next = text[(at += 1)];
      const plain: Record<string, string> = { '"': '"', "\\": "\\", n: "\n", t: "\t", r: "\r" };
      if (next === undefined || !Object.hasOwn(plain, next)) throw bad(line, "an escape that is not read");
      value += plain[next];
    } else value += char;
  }
  throw bad(line, "the string is not closed");
}

/** Exactly tables, strings and comments. */
export function readTables(text: string): { name: string; line: number; fields: Map<string, string> }[] {
  const tables: { name: string; line: number; fields: Map<string, string> }[] = [];
  text.replace(/^\uFEFF/, "").split(/\r?\n/).forEach((raw, index) => {
    const line = index + 1;
    const said = raw.trim();
    if (said === "" || said.startsWith("#")) return;
    if (said.startsWith("[")) {
      const head = /^\[\s*([A-Za-z0-9_-]+|"[^"\\]*"|'[^']*')\s*\]\s*(#.*)?$/.exec(said);
      if (head === null) throw bad(line, "not a table name");
      const name = head[1]!.replace(/^["']|["']$/g, "");
      if (!TEAM_LAUNCH_NAME.test(name)) throw bad(line, "a name is lowercase letters, digits, - and _, at most 40");
      if (tables.some((one) => one.name === name)) throw bad(line, `[${name}] is written twice`);
      if (tables.length >= PER_FILE) throw bad(line, `more than ${PER_FILE} tables`);
      tables.push({ name, line, fields: new Map() });
      return;
    }
    const pair = /^([A-Za-z0-9_-]+)\s*=\s*(.*)$/.exec(said);
    const table = tables.at(-1);
    if (pair === null) throw bad(line, "not `key = \"value\"`");
    if (table === undefined) throw bad(line, "a key outside a table");
    const key = pair[1]!;
    if (!KEYS.has(key)) throw bad(line, `${key} is not a key that is known`);
    if (table.fields.has(key)) throw bad(line, `${key} is written twice`);
    table.fields.set(key, quoted(pair[2]!, line));
  });
  return tables;
}

/** Null where it is not an http(s) address; `own` also asks that it be this computer's. */
function address(text: string, own: boolean): URL | null {
  try {
    const url = new URL(withPort(text, 41_000));
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username !== "" || url.password !== "") return null;
    if (!own) return url;
    const host = hostname().toLowerCase();
    const names = new Set(["localhost", "127.0.0.1", "[::1]", host, host.endsWith(".local") ? host.slice(0, -6) : `${host}.local`]);
    return names.has(url.hostname.toLowerCase()) ? url : null;
  } catch {
    return null;
  }
}

function ttl(text: string): number | null {
  const found = /^(\d{1,5})(m|h)$/.exec(text);
  const ms = found === null ? 0 : Number(found[1]) * (found[2] === "h" ? HOUR : 60_000);
  return ms >= TTL_MIN && ms <= TTL_MAX ? ms : null;
}

export function declaredIn(text: string, repo: string, dir: string): Found {
  const out: Found = { entries: [], errors: [] };
  const where = repo === "" ? LAUNCH_FILE : join(repo, LAUNCH_FILE);
  let tables: ReturnType<typeof readTables>;
  try {
    tables = readTables(text);
  } catch (error) {
    if (!(error instanceof LaunchFileError)) throw error;
    return { entries: [], errors: [`${where}: ${error.message}`] };
  }
  for (const { name, line, fields } of tables) {
    const refuse = (why: string): void => void out.errors.push(`${where}: line ${line}: [${name}] ${why}`);
    const start = fields.get("start")?.trim() ?? "";
    const url = fields.get("url") ?? `http://localhost:$${PORT_VAR}`;
    const ready = fields.get("ready") ?? url;
    const life = ttl(fields.get("ttl") ?? "24h");
    // Refused rather than cut: what a person is shown must be all that would run.
    if (start === "" || start.length > TEAM_LAUNCH_START_MAX_CHARS) refuse(`needs \`start\`, at most ${TEAM_LAUNCH_START_MAX_CHARS} characters`);
    else if ((fields.get("stop")?.trim().length ?? 0) > TEAM_LAUNCH_START_MAX_CHARS) refuse(`\`stop\` is at most ${TEAM_LAUNCH_START_MAX_CHARS} characters`);
    else if (url !== "" && (url.length > TEAM_LAUNCH_URL_MAX_CHARS || address(url, false) === null)) refuse("`url` must be an http or https address");
    else if (ready !== "" && address(ready, true) === null) refuse("only an address of this computer is asked whether it is ready");
    else if (life === null) refuse("`ttl` must be from 1m to 168h");
    else out.entries.push({ repo, dir, name, label: (fields.get("label")?.trim() || name).slice(0, TEAM_LAUNCH_LABEL_MAX_CHARS), start, url, ready, stop: fields.get("stop")?.trim() ?? "", ttlMs: life });
  }
  return out;
}

export const inside = (path: string, root: string): boolean => path === root || path.startsWith(`${root}${sep}`);

/** Null where there is none; a link out of the run's folder is not followed. */
async function fileOf(dir: string, root: string): Promise<string | null> {
  try {
    const path = await realpath(join(dir, LAUNCH_FILE));
    if (!inside(path, root)) throw new LaunchFileError("points outside the run's folder");
    const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const found = await handle.stat();
      if (!found.isFile() || found.size > FILE_BYTES) throw new LaunchFileError("is not a file of at most 64 KiB");
      return await handle.readFile("utf8");
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (error instanceof LaunchFileError) throw error;
    return null;
  }
}

/** The run's folder and one level below. */
export async function readDeclared(folder: string): Promise<Found> {
  const out: Found = { entries: [], errors: [] };
  const root = await realpath(folder).catch(() => null);
  if (root === null) return out;
  const below = (await readdir(root, { withFileTypes: true }).catch(() => []))
    .filter((one) => one.isDirectory() && one.name !== ".git" && one.name !== "node_modules" && one.name.length <= TEAM_LAUNCH_REPO_MAX_CHARS && !one.name.includes("\\"))
    .map((one) => one.name)
    .sort()
    .slice(0, FOLDERS_MAX);
  for (const repo of ["", ...below]) {
    const dir = repo === "" ? root : join(root, repo);
    try {
      const text = await fileOf(dir, root);
      if (text === null) continue;
      const found = declaredIn(text, repo, dir);
      out.entries.push(...found.entries);
      out.errors.push(...found.errors);
    } catch (error) {
      out.errors.push(`${join(repo, LAUNCH_FILE)}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return out;
}
