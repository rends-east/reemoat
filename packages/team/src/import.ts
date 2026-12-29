import type { Actor } from "./actor.js";
import type { Feed } from "./feed.js";
import { Outside, OutsideError, type OutsideAnswer } from "./outside.js";
import { badRequest, clean, Refusal } from "./refusal.js";
import {
  BINARY,
  called,
  changeable,
  FILE_BYTES,
  FILES_BYTES,
  FILES_MAX,
  filesOf,
  fullOf,
  importSnapshot,
  isMain,
  LICENSE,
  MAIN_FILE,
  save,
  skillPath,
  write,
  type Conflict,
  type Imported,
  type Skipped,
  type Snapshot,
  type Visibility,
} from "./skills.js";

/** A skill taken from an address: all of its files or none, from the four hosts of one forge and nowhere else. */

const HOSTS = ["github.com", "api.github.com", "raw.githubusercontent.com", "codeload.github.com"];
const WHOLE_MS = 45_000;
const LIST_BYTES = 8 * 1024 * 1024;
const AT_ONCE = 6;
/** A branch may hold slashes: this many of the address's parts are tried as one. */
const REF_PARTS = 5;

interface Address {
  owner: string;
  repo: string;
  /** What follows `tree/` or `blob/`: a ref and then a path, not told apart by the address itself. */
  rest: string[];
  blob: boolean;
  /** The skill's name in the catalogue's form of an address. */
  skill: string | null;
}

export interface Importer {
  feed: Feed;
  outside: Outside;
}

const invalid = (why = "that is not the address of a skill"): Refusal => new Refusal(422, "bad_source", why);
const unavailable = (): Refusal => new Refusal(502, "upstream_unavailable", "the source did not answer as it should");

export function parseAddress(address: string): Address {
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(address) ? address : `https://${address}`);
  } catch {
    // Not an address at all.
    throw invalid();
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (!["http:", "https:"].includes(url.protocol) || (host !== "github.com" && host !== "skills.sh")) throw badRequest("a skill is imported from github.com or skills.sh");
  if (url.username !== "" || url.password !== "") throw invalid();
  let parts: string[];
  try {
    parts = url.pathname.split("/").filter((part) => part !== "").map(decodeURIComponent);
  } catch {
    // A stray percent sign.
    throw invalid();
  }
  if (parts.some((part) => part === "." || part === ".." || part.includes("/") || part.includes("\\"))) throw invalid();
  const [owner, repo, ...rest] = parts;
  const named = repo?.replace(/\.git$/, "");
  if (owner === undefined || named === undefined || !/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(named) || /^\.+$/.test(named)) throw invalid();
  if (host === "skills.sh") {
    if (rest.length !== 1) throw invalid();
    return { owner, repo: named, rest: [], blob: false, skill: rest[0] as string };
  }
  if (rest.length === 0) return { owner, repo: named, rest: [], blob: false, skill: null };
  const [kind, ...path] = rest;
  if ((kind !== "tree" && kind !== "blob") || path.length === 0) throw invalid();
  return { owner, repo: named, rest: path, blob: kind === "blob", skill: null };
}

interface Entry {
  path: string;
  type: string;
  mode: string;
  size?: number;
}

interface Fetched extends Snapshot {
  skipped: Skipped[];
  path: string;
}

async function get(importer: Importer, url: string, maxBytes: number, signal: AbortSignal, accept: string): Promise<OutsideAnswer> {
  try {
    return await importer.outside.send(url, { headers: { accept, "user-agent": "reemoat" }, timeoutMs: WHOLE_MS, maxBytes, signal, redirects: 3, hosts: HOSTS });
  } catch (error) {
    if (signal.aborted) throw new Refusal(504, "upstream_timeout", "the source did not answer in time");
    if (error instanceof OutsideError && error.code === "too_large") throw new Refusal(413, "payload_too_large", "the source is larger than a skill may be");
    if (error instanceof OutsideError) throw unavailable();
    throw error;
  }
}

/** Null for what is not there. */
function found(answer: OutsideAnswer): Buffer | null {
  if (answer.status === 200) return answer.body;
  if (answer.status === 404 || answer.status === 422) return null;
  if (answer.status === 429 || (answer.status === 403 && answer.headers["x-ratelimit-remaining"] === "0")) {
    throw new Refusal(503, "upstream_limited", "the source takes no more requests for now; try later");
  }
  throw unavailable();
}

function json(body: Buffer | null): Record<string, unknown> {
  if (body === null) throw invalid("there is no such repository, branch or folder");
  try {
    return JSON.parse(body.toString("utf8")) as Record<string, unknown>;
  } catch {
    // Not the answer its API gives.
    throw unavailable();
  }
}

const segments = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** The commit an address speaks of, the folder under it and every file of the repository. */
async function locate(importer: Importer, address: Address, signal: AbortSignal): Promise<{ sha: string; folder: string[]; entries: Entry[] }> {
  const api = `https://api.github.com/repos/${address.owner}/${address.repo}`;
  const ask = async (url: string, accept = "application/vnd.github+json"): Promise<Buffer | null> => found(await get(importer, url, LIST_BYTES, signal, accept));
  const commit = async (ref: string): Promise<string | null> => {
    const sha = (await ask(`${api}/commits/${encodeURIComponent(ref)}`, "application/vnd.github.sha"))?.toString("utf8").trim() ?? null;
    if (sha !== null && !/^[0-9a-f]{40,64}$/.test(sha)) throw unavailable();
    return sha;
  };
  let sha: string | null = null;
  let folder: string[] = [];
  if (address.rest.length === 0) {
    const branch = json(await ask(api))["default_branch"];
    if (typeof branch !== "string") throw unavailable();
    sha = await commit(branch);
  } else {
    for (let n = 1; n <= Math.min(address.rest.length, REF_PARTS) && sha === null; n += 1) {
      sha = await commit(address.rest.slice(0, n).join("/"));
      if (sha !== null) folder = address.rest.slice(n);
    }
  }
  if (sha === null) throw invalid("there is no such branch");
  const tree = json(await ask(`${api}/git/trees/${sha}?recursive=1`));
  if (tree["truncated"] === true) throw new Refusal(413, "payload_too_large", "that repository is too large to list");
  const entries = (Array.isArray(tree["tree"]) ? (tree["tree"] as Entry[]) : []).filter((one) => typeof one?.path === "string" && one.type === "blob");
  return { sha, folder, entries };
}

async function fetchSkill(importer: Importer, address: Address): Promise<Fetched> {
  const signal = AbortSignal.timeout(WHOLE_MS);
  const found_ = await locate(importer, address, signal);
  const { sha, entries } = found_;
  let folder = found_.folder;
  if (address.blob) {
    if (folder.length === 0 || !isMain(folder.at(-1)!)) throw invalid(`a file's address is that of a ${MAIN_FILE}`);
    folder = folder.slice(0, -1);
  }
  const mains = entries.filter((one) => isMain(one.path.split("/").at(-1)!) && one.mode !== "120000");
  const depth = (one: Entry): number => one.path.split("/").length;
  const wanted =
    address.skill === null
      ? mains.filter((one) => one.path.split("/").slice(0, -1).join("/") === folder.join("/"))
      : mains.filter((one) => one.path.split("/").at(-2) === address.skill).sort((a, b) => depth(a) - depth(b) || (a.path < b.path ? -1 : 1));
  const main = wanted[0] ?? (address.skill !== null && mains.length === 1 && depth(mains[0]!) === 1 ? mains[0] : undefined);
  if (main === undefined) throw invalid(`there is no ${MAIN_FILE} there`);
  const root = main.path.slice(0, main.path.lastIndexOf("/") + 1);

  const skipped: Skipped[] = [];
  const taken: { entry: Entry; path: string }[] = [];
  for (const entry of entries) {
    if (entry === main || !entry.path.startsWith(root)) continue;
    const rest = entry.path.slice(root.length);
    const parts = rest.split("/");
    const last = parts.at(-1)!;
    const path = skillPath(rest);
    const why =
      entry.mode === "120000" ? "link" : parts.some((part) => part.startsWith(".") || part === "__MACOSX") ? "hidden" : path === null ? "unsafe_path" : LICENSE.test(last) ? "license" : BINARY.test(last) ? "binary" : isMain(last) ? "main_file_name" : null;
    if (why !== null || path === null) skipped.push({ path: rest, why: why ?? "unsafe_path" });
    else taken.push({ entry, path });
  }
  const large = (): Refusal => new Refusal(413, "payload_too_large", "the skill is larger than one may be");
  const sizes = [main, ...taken.map((one) => one.entry)].map((one) => one.size ?? 0);
  if (taken.length > FILES_MAX || sizes.some((size) => size > FILE_BYTES) || sizes.reduce((sum, size) => sum + size, 0) - sizes[0]! > FILES_BYTES) throw large();

  let total = 0;
  const download = async (path: string): Promise<string> => {
    const body = found(await get(importer, `https://raw.githubusercontent.com/${address.owner}/${address.repo}/${sha}/${segments(path)}`, FILE_BYTES, signal, "*/*"));
    if (body === null) throw unavailable();
    total += body.length;
    if (total > FILES_BYTES + FILE_BYTES) throw large();
    return clean(body.toString("utf8"));
  };
  const body = await download(main.path);
  const files: { path: string; content: string }[] = [];
  let next = 0;
  let broken = false;
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      while (next < taken.length && !broken) {
        const one = taken[next++]!;
        try {
          files.push({ path: one.path, content: await download(one.entry.path) });
        } catch (error) {
          broken = true;
          throw error;
        }
      }
    }),
  );
  const name = called(body, root.split("/").filter((part) => part !== "").at(-1) ?? address.repo);
  if (name.name === "") throw invalid(`give ${MAIN_FILE} a \`name\``);
  return { ...name, body, files: filesOf(files), skipped, path: root.replace(/\/$/, "") };
}

export async function importAddress(importer: Importer, workspaceId: string, actor: Actor, url: string, conflict: Conflict, wanted: { visibility?: Visibility; people?: string[] }): Promise<Imported> {
  // Who may not import is told so before anything is asked of anybody.
  await write(importer.feed, workspaceId, actor, async () => undefined);
  const { skipped, path, ...skill } = await fetchSkill(importer, parseAddress(url));
  return importSnapshot(importer.feed, workspaceId, actor, skill, skipped, { type: "github", url, path }, conflict, wanted, false);
}

export async function refreshSkill(importer: Importer, workspaceId: string, actor: Actor, skillId: string): Promise<object> {
  const url = await write(importer.feed, workspaceId, actor, async (unit, view) => {
    const source = (await changeable(unit, view, skillId)).source as { type: string; url?: string };
    if (source.type !== "github" || source.url === undefined) throw invalid("only a skill imported from an address is refreshed");
    return source.url;
  });
  const { skipped, path: _path, ...next } = await fetchSkill(importer, parseAddress(url));
  return write(importer.feed, workspaceId, actor, async (unit, view) => {
    const row = await changeable(unit, view, skillId);
    return { ...(await fullOf(unit.db, await save(unit, workspaceId, actor, row, next, "refresh", null, false), view)), skipped };
  });
}

export interface Fetchable {
  path: string;
  data: Buffer;
}

/** Every plain file of a public github.com folder, within the limits given; `accepts` sees the paths before anything is downloaded. */
export async function fetchFolder(
  importer: Pick<Importer, "outside">,
  url: string,
  limits: { files: number; fileBytes: number; bytes: number },
  accepts: (paths: string[]) => boolean,
): Promise<Fetchable[]> {
  const address = parseAddress(url);
  if (address.skill !== null) throw invalid("that is not a folder of github.com");
  const signal = AbortSignal.timeout(WHOLE_MS);
  const at = { feed: null as unknown as Feed, outside: importer.outside };
  const { sha, folder, entries } = await locate(at, address, signal);
  const named = address.blob ? folder.slice(0, -1) : folder;
  const root = named.length === 0 ? "" : `${named.join("/")}/`;
  const taken: { entry: Entry; path: string }[] = [];
  for (const entry of entries) {
    if (entry.mode === "120000" || !entry.path.startsWith(root)) continue;
    const rest = entry.path.slice(root.length);
    const path = skillPath(rest);
    if (path !== null && !path.split("/").some((part) => part.startsWith(".") || part === "__MACOSX")) taken.push({ entry, path });
  }
  const large = (): Refusal => new Refusal(413, "payload_too_large", "that folder is larger than a package may be");
  const sizes = taken.map((one) => one.entry.size ?? 0);
  if (taken.length > limits.files || sizes.some((size) => size > limits.fileBytes) || sizes.reduce((sum, size) => sum + size, 0) > limits.bytes) throw large();
  if (!accepts(taken.map((one) => one.path))) throw badRequest("that is not a squad's package");
  const out: Fetchable[] = [];
  let total = 0;
  let next = 0;
  let broken = false;
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      while (next < taken.length && !broken) {
        const one = taken[next++]!;
        try {
          const data = found(await get(at, `https://raw.githubusercontent.com/${address.owner}/${address.repo}/${sha}/${segments(one.entry.path)}`, limits.fileBytes, signal, "*/*"));
          if (data === null) throw unavailable();
          total += data.length;
          if (total > limits.bytes) throw large();
          out.push({ path: one.path, data });
        } catch (error) {
          broken = true;
          throw error;
        }
      }
    }),
  );
  return out.sort((a, b) => (a.path < b.path ? -1 : 1));
}
