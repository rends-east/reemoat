import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, lstat, mkdtemp, readFile, readlink, rm, stat, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { decodePath } from "../../git.js";
import { FolderError, type FolderLimits } from "./errors.js";
import type { Git } from "./git.js";

const ATTEMPTS = 4;

/** What a person sees in their folder, as objects in their repository: the tree and the commit it was read over. */
export interface Snapshot {
  tree: string;
  head: string;
}

class Moved extends Error {}

const under = (top: string, path: Buffer): Buffer => Buffer.concat([Buffer.from(`${top}/`), path]);

/** Runs `work` on a copy of the index, so the one in the folder is only ever read. */
export async function withIndex<T>(git: Git, top: string, work: (env: Record<string, string>) => Promise<T>): Promise<T> {
  const real = await git.text(top, ["rev-parse", "--git-path", "index"]);
  const source = real.startsWith("/") ? real : join(top, real);
  const dir = await mkdtemp(join(tmpdir(), "reemoat-index-"));
  try {
    const index = join(dir, "index");
    try {
      const was = await stat(source);
      await copyFile(source, index, constants.COPYFILE_FICLONE);
      // Never newer than the original: git reads a file again only where it is not older than its index.
      await utimes(index, Math.floor(was.atimeMs / 1000), Math.floor(was.mtimeMs / 1000));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    return await work({ GIT_INDEX_FILE: index });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function refuseWhatCannotBeCopied(git: Git, top: string, env: Record<string, string>, limits: FolderLimits): Promise<Buffer[]> {
  if ((await git.list(top, ["ls-files", "-u", "-z"], { env })).length > 0) throw new FolderError("cannot_copy", "the folder is in the middle of a merge with conflicts");
  const untracked = await git.list(top, ["ls-files", "--others", "--exclude-standard", "-z"], { env });
  if (untracked.length > limits.untrackedFiles) throw new FolderError("cannot_copy", `more than ${limits.untrackedFiles} new files to copy`);
  let bytes = 0;
  for (const path of untracked) {
    const shown = decodePath(path).path;
    if (path.at(-1) === 0x2f) throw new FolderError("cannot_copy", `another repository lies inside: ${shown}`);
    const found = await lstat(under(top, path)).catch(() => {
      throw new Moved();
    });
    if (found.isSymbolicLink()) throw new FolderError("cannot_copy", `a new link cannot be copied: ${shown}`);
    if (!found.isFile()) throw new FolderError("cannot_copy", `not a file: ${shown}`);
    bytes += found.size;
    if (bytes > limits.untrackedBytes) throw new FolderError("cannot_copy", `new files come to more than ${limits.untrackedBytes} bytes`);
  }
  const status = await git.list(top, ["status", "--porcelain=v2", "-z", "--ignore-submodules=none", "--untracked-files=no"], { env });
  for (const entry of status) {
    // `1 XY S<c><m><u> …`: a submodule with changes of its own, which no tree of this repository holds.
    const submodule = /^[12] \S\S S.(M.|.U) /.exec(entry.toString("latin1"));
    if (submodule !== null) throw new FolderError("cannot_copy", "a submodule holds uncommitted changes");
  }
  return untracked;
}

/** Each path that differs from HEAD must be in the tree byte for byte as it lies on disk, or the copy would not be what the person sees. */
async function verify(git: Git, top: string, head: string, tree: string): Promise<void> {
  const format = await git.text(top, ["rev-parse", "--show-object-format"]);
  const modes = (await git.find(top, ["config", "--bool", "core.filemode"])) !== "false";
  const tokens = await git.list(top, ["diff-tree", "-r", "-z", "--no-renames", head, tree]);
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const [, mode = "", , id = ""] = tokens[i]!.toString("latin1").split(" ");
    const path = under(top, tokens[i + 1]!);
    const found = await lstat(path).catch(() => null);
    if (mode === "000000") {
      if (found !== null && !found.isDirectory()) throw new Moved();
      continue;
    }
    if (mode === "160000") continue;
    if (found === null || found.isSymbolicLink() !== (mode === "120000")) throw new Moved();
    const bytes = mode === "120000" ? await readlink(path, { encoding: "buffer" }) : await readFile(path);
    if (createHash(format).update(`blob ${bytes.length}\0`).update(bytes).digest("hex") !== id) throw new Moved();
    const runs = (found.mode & 0o100) !== 0;
    if (modes && mode !== "120000" && runs !== (mode === "100755")) throw new Moved();
  }
}

async function once(git: Git, top: string, limits: FolderLimits): Promise<Snapshot> {
  const head = await git.commitOf(top, "HEAD");
  if (head === null) throw new FolderError("no_commits", "the repository has no commit yet");
  return withIndex(git, top, async (env) => {
    const untracked = await refuseWhatCannotBeCopied(git, top, env, limits);
    // Lower-case tags are files told to be taken for unchanged; the person still sees what is in them.
    const assumed = (await git.list(top, ["ls-files", "-v", "-z"], { env })).filter((entry) => entry[0]! >= 0x61 && entry[0]! <= 0x7a).map((entry) => decodePath(entry.subarray(2)));
    if (assumed.some((one) => !one.addressable)) throw new FolderError("cannot_copy", "a file marked as unchanged has a name that cannot be passed to git");
    for (let i = 0; i < assumed.length; i += 100) await git.run(top, ["update-index", "--no-assume-unchanged", "--", ...assumed.slice(i, i + 100).map((one) => one.path)], { env });
    await git.run(top, ["add", "-A"], { env });
    const tree = await git.text(top, ["write-tree"], { env });
    await verify(git, top, head, tree);
    const held = new Set((await git.list(top, ["ls-files", "-z"], { env })).map((path) => path.toString("latin1")));
    if (untracked.some((path) => !held.has(path.toString("latin1")))) throw new Moved();
    return { tree, head };
  });
}

/** Taken twice alike, or not at all: a person may be saving files while it is read. */
export async function snapshot(git: Git, top: string, limits: FolderLimits): Promise<Snapshot> {
  let last: Snapshot | null = null;
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    try {
      const now = await once(git, top, limits);
      if (last !== null && last.tree === now.tree && last.head === now.head) return now;
      last = now;
    } catch (error) {
      if (error instanceof FolderError) throw error;
      // Git itself failing over a file that went is a move too; the last attempt says what it was.
      if (!(error instanceof Moved) && attempt === ATTEMPTS - 1) throw new FolderError("cannot_copy", error instanceof Error ? error.message : String(error));
      last = null;
    }
  }
  throw new FolderError("cannot_copy", "the folder kept changing, or holds files git would not repeat byte for byte");
}
