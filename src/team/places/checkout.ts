import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { join } from "node:path";

import { decodePath } from "../../git.js";
import { isRebuilt } from "../../worktree.js";
import type { Git } from "../folders/git.js";
import { withIndex } from "../folders/snapshot.js";
import { net } from "./net.js";

/** A copy that is a repository of its own: nothing done in it touches another copy or the kept clone. */

/** Refused in words the agent can pass on. */
export class RepoError extends Error {}

export interface Start {
  /** The server's branch it was taken from, null for a tag or a commit. */
  branch: string | null;
  oid: string;
  label: string;
}

export interface Taken {
  branch: string;
  from: string;
  /** What stayed as it was, and why. */
  kept: string[];
}

export interface Standing {
  branch: string | null;
  commits: number;
  pushed: boolean;
  uncommitted: boolean;
}

const CHECKOUT_MS = 30 * 60_000;
const MERGED_FILES_MAX = 2_000;
const UNFINISHED = ["MERGE_HEAD", "rebase-merge", "rebase-apply", "CHERRY_PICK_HEAD", "REVERT_HEAD", "BISECT_LOG"];
const QUIET = { GIT_LFS_SKIP_SMUDGE: "1", GIT_TERMINAL_PROMPT: "0" };

const exists = async (path: string): Promise<boolean> => (await stat(path).catch(() => null)) !== null;
const remoteRef = (branch: string): string => `refs/remotes/origin/${branch}`;

export async function startOf(git: Git, kept: string, ref: string | null): Promise<Start> {
  const short = (oid: string): string => oid.slice(0, 7);
  if (ref === null) {
    const branch = await git.find(kept, ["symbolic-ref", "-q", "--short", "HEAD"]);
    const oid = await git.commitOf(kept, "HEAD");
    if (oid === null) throw new RepoError("the repository has no commits yet, so there is nothing to start from");
    return { branch, oid, label: `${branch ?? "the default branch"} (${short(oid)})` };
  }
  if (!ref.startsWith("-") && !/[\s~^:?*[\\]|\.\.|@\{/.test(ref)) {
    const branch = await git.commitOf(kept, `refs/heads/${ref}`);
    if (branch !== null) return { branch: ref, oid: branch, label: `branch ${ref} (${short(branch)})` };
    const tag = await git.commitOf(kept, `refs/tags/${ref}`);
    if (tag !== null) return { branch: null, oid: tag, label: `tag ${ref} (${short(tag)})` };
    const commit = /^[0-9a-f]{7,64}$/.test(ref) ? await git.commitOf(kept, ref) : null;
    if (commit !== null) return { branch: null, oid: commit, label: `commit ${short(commit)}` };
  }
  throw new RepoError(`there is no branch, tag or commit ${JSON.stringify(ref)} in the repository, so nothing was made`);
}

const pushed = async (git: Git, dir: string, tip: string): Promise<boolean> => (await git.text(dir, ["rev-list", "-n1", tip, "--not", "--remotes=origin"])) === "";

/** Whether what `tip` changed is in `start`: an ancestor of it, or squashed into it. */
async function merged(git: Git, dir: string, tip: string, start: string): Promise<boolean> {
  if (await git.contains(dir, start, tip)) return true;
  const base = await git.find(dir, ["merge-base", start, tip]);
  if (base === null) return false;
  const files = (await git.list(dir, ["diff", "--name-only", "--no-renames", "-z", base, tip])).map(decodePath);
  if (files.length === 0 || files.length > MERGED_FILES_MAX || files.some((one) => !one.addressable)) return false;
  const differs = await git.run(dir, ["--literal-pathspecs", "diff", "--quiet", "--no-renames", tip, start, "--", ...files.map((one) => one.path)], { ok: [0, 1] });
  return differs.exitCode === 0;
}

const safe = async (git: Git, dir: string, tip: string, start: string | null): Promise<boolean> => (await pushed(git, dir, tip)) || (start !== null && (await merged(git, dir, tip, start)));

const dirty = async (git: Git, dir: string): Promise<boolean> => (await git.list(dir, ["status", "--porcelain", "-z", "--untracked-files=normal", "--ignore-submodules=none"])).length > 0;

async function unfinished(git: Git, dir: string): Promise<boolean> {
  const own = await git.text(dir, ["rev-parse", "--absolute-git-dir"]);
  for (const name of UNFINISHED) if (await exists(join(own, name))) return true;
  return false;
}

/** Why removing this repository would lose something; null where all of it is elsewhere too. */
export async function unsaved(git: Git, dir: string, startBranch: string | null): Promise<string | null> {
  if (await unfinished(git, dir)) return "a merge or a rebase is unfinished";
  if (await dirty(git, dir)) return "uncommitted files";
  if ((await git.find(dir, ["rev-parse", "--verify", "-q", "refs/stash"])) !== null) return "a stash";
  const start = (startBranch === null ? null : await git.commitOf(dir, remoteRef(startBranch))) ?? (await git.commitOf(dir, "refs/remotes/origin/HEAD"));
  const head = await git.commitOf(dir, "HEAD");
  const tips = (await git.text(dir, ["for-each-ref", "--format=%(objectname)", "refs/heads", "refs/reemoat"])).split("\n");
  for (const tip of new Set([head ?? "", ...tips])) {
    if (tip !== "" && !(await safe(git, dir, tip, start))) return "commits that are on no server";
  }
  return null;
}

/** Ignored paths nothing would rebuild: an env file or a local database has no other copy (Q6.132). */
export async function ignoredKept(git: Git, dir: string): Promise<string[]> {
  const entries = await git.list(dir, ["status", "--porcelain=v2", "-z", "--untracked-files=all", "--ignored=matching"]);
  return entries.flatMap((entry) => {
    const path = entry.toString("utf8");
    return path.startsWith("! ") && !isRebuilt(path.slice(2)) ? [path.slice(2)] : [];
  });
}

export async function standing(git: Git, dir: string, start: { branch: string | null; oid: string }): Promise<Standing> {
  const branch = await git.find(dir, ["symbolic-ref", "-q", "--short", "HEAD"]);
  const now = start.branch === null ? null : await git.commitOf(dir, remoteRef(start.branch));
  const commits = Number(await git.text(dir, ["rev-list", "--count", "HEAD", "--not", start.oid, ...(now === null ? [] : [now])]));
  return { branch, commits, pushed: await pushed(git, dir, "HEAD"), uncommitted: await dirty(git, dir) };
}

/** The name to work under: one that is new, or the server's own of that name; never one whose work is merged and gone ahead. */
async function choose(git: Git, dir: string, wanted: string, start: Start): Promise<{ name: string; from: string; theirs: boolean }> {
  for (let n = 1; n <= 30; n += 1) {
    const name = n === 1 ? wanted : `${wanted}-${n}`;
    const local = await git.commitOf(dir, `refs/heads/${name}`);
    if (local !== null && !(await safe(git, dir, local, start.oid))) continue;
    const remote = await git.commitOf(dir, remoteRef(name));
    if (remote === null || (await git.contains(dir, start.oid, remote))) return { name, from: start.oid, theirs: false };
    if (await merged(git, dir, remote, start.oid)) continue;
    return { name, from: remote, theirs: true };
  }
  return { name: `${wanted}-${randomUUID().slice(0, 8)}`, from: start.oid, theirs: false };
}

async function sparse(git: Git, dir: string, folders: readonly string[] | null): Promise<void> {
  if (folders === null || folders.length === 0) return;
  if (folders.some((one) => one.startsWith("-") || one.startsWith("/") || /[\p{Cc}*?[\]\\]/u.test(one) || one.split("/").includes(".."))) {
    throw new RepoError("a folder of `folders` is not a plain path inside the repository");
  }
  await git.run(dir, ["sparse-checkout", "init", "--cone"]);
  await git.run(dir, ["sparse-checkout", "set", "--", ...folders]);
}

async function switchTo(git: Git, dir: string, chosen: { name: string; from: string; theirs: boolean }, signal: AbortSignal, force: boolean): Promise<void> {
  await net(dir, ["checkout", "--quiet", "--no-track", ...(force ? ["-f"] : []), "-B", chosen.name, chosen.from], { env: QUIET, signal, timeoutMs: CHECKOUT_MS });
  if (chosen.theirs) await git.run(dir, ["branch", "--quiet", `--set-upstream-to=origin/${chosen.name}`, chosen.name]);
}

const fromWords = (chosen: { name: string; theirs: boolean }, start: Start): string => (chosen.theirs ? `the server's branch ${chosen.name}` : start.label);

export interface Make {
  kept: string;
  /** Where to build it; the caller renames it into place. */
  dir: string;
  origin: string;
  wanted: string;
  start: Start;
  folders: readonly string[] | null;
  signal: AbortSignal;
}

export async function makeCheckout(git: Git, make: Make): Promise<Taken> {
  const { dir, start, signal } = make;
  await net(join(dir, ".."), ["clone", "--quiet", "--no-checkout", "--no-recurse-submodules", make.kept, dir], { env: QUIET, signal, timeoutMs: CHECKOUT_MS });
  await git.run(dir, ["remote", "set-url", "origin", make.origin]);
  const first = await git.find(dir, ["symbolic-ref", "-q", "--short", "HEAD"]);
  await sparse(git, dir, make.folders);
  const chosen = await choose(git, dir, make.wanted, start);
  await switchTo(git, dir, chosen, signal, true);
  if (first !== null && first !== chosen.name) await git.run(dir, ["branch", "--quiet", "-D", first]).catch(() => undefined);
  return { branch: chosen.name, from: fromWords(chosen, start), kept: [] };
}

export interface Again {
  kept: string;
  dir: string;
  origin: string;
  wanted: string;
  start: Start;
  folders: readonly string[] | null;
  /** The kept clone could not be refreshed, so it may lack what was pushed from here. */
  stale: boolean;
  fresh: boolean;
  signal: AbortSignal;
}

/** Commits what is not committed to a ref of its own and leaves the folder clean. */
async function putBy(git: Git, dir: string, said: string[]): Promise<void> {
  if (await unfinished(git, dir)) throw new RepoError("a merge or a rebase is unfinished in the copy: finish or abort it, then ask again");
  const stamp = `${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}-${randomUUID().slice(0, 6)}`;
  const head = await git.commitOf(dir, "HEAD");
  if (head !== null && (await git.find(dir, ["symbolic-ref", "-q", "HEAD"])) === null && !(await pushed(git, dir, head))) {
    await git.setRef(dir, `refs/reemoat/kept/${stamp}-head`, head);
    said.push(`the commits that were on no branch are kept at refs/reemoat/kept/${stamp}-head`);
  }
  if (!(await dirty(git, dir))) return;
  for (const path of await git.list(dir, ["ls-files", "--others", "--exclude-standard", "-z"])) {
    if (path.at(-1) === 0x2f) throw new RepoError(`another repository lies in the copy, and its files cannot be put by: ${path.toString("utf8")}`);
  }
  const tree = await withIndex(git, dir, async (env) => {
    await git.run(dir, ["add", "-A"], { env });
    return git.text(dir, ["write-tree"], { env });
  });
  const made = await git.commit(dir, tree, head === null ? [] : [head], "reemoat: uncommitted work, put by");
  await git.setRef(dir, `refs/reemoat/kept/${stamp}`, made);
  await git.run(dir, ["reset", "--quiet", "--hard"]);
  await git.run(dir, ["clean", "--quiet", "-fd"]);
  said.push(`the uncommitted files are kept at refs/reemoat/kept/${stamp} (git checkout refs/reemoat/kept/${stamp} -- <path> brings one back)`);
}

/** A copy asked for again stays as it is, unless nothing of it would be left behind by starting over. */
export async function takeAgain(git: Git, again: Again): Promise<Taken> {
  const { dir, start, signal } = again;
  await git.run(dir, ["remote", "set-url", "origin", again.origin]);
  const from = { env: QUIET, signal, timeoutMs: CHECKOUT_MS };
  await net(dir, ["fetch", "--quiet", ...(again.stale ? [] : ["--prune"]), "--no-tags", again.kept, "+refs/heads/*:refs/remotes/origin/*"], from);
  // A tag the agent made itself stays as it is, and git says so with a failure.
  await net(dir, ["fetch", "--quiet", "--no-tags", again.kept, "refs/tags/*:refs/tags/*"], from).catch(() => signal.throwIfAborted());
  await sparse(git, dir, again.folders);
  const said: string[] = [];
  if (again.fresh) await putBy(git, dir, said);
  const branch = (await git.find(dir, ["symbolic-ref", "-q", "--short", "HEAD"])) ?? "";
  if (!again.fresh) {
    const head = await git.commitOf(dir, "HEAD");
    const why = (await unsaved(git, dir, start.branch)) ?? (head !== null && (await merged(git, dir, head, start.oid)) ? null : `its branch is not merged into ${start.branch ?? "where it started"} yet`);
    if (why !== null) return { branch, from: "as it was", kept: [`the copy stays as it was: ${why}`] };
  }
  const chosen = await choose(git, dir, again.wanted, start);
  await switchTo(git, dir, chosen, signal, false);
  return { branch: chosen.name, from: fromWords(chosen, start), kept: said };
}
