import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";

import { baseRef, chooseBranch, dropStale, leftRef, ownerRef, writeOwner } from "./branch.js";
import { FolderError } from "./errors.js";
import { zeroId, type Git } from "./git.js";
import { writeRecord } from "./record.js";
import { withIndex, type Snapshot } from "./snapshot.js";

export interface Handover {
  branch: string | null;
  commits: number;
  leftovers: string | null;
  kept: string | null;
  error: { code: string; message: string } | null;
}

export interface Copy {
  top: string;
  dir: string;
  cwd: string;
  run: string;
  branch: string;
  /** Where this run's branch stood when the agent got it; a tip without it has lost the earlier work. */
  start: string;
  /** The person's state this run brought in, null where nothing of theirs was new. */
  brought: string | null;
  head: string;
  /** Where the branch was before this run, null where this run made it. */
  before: string | null;
  beforeBase: string | null;
  conflict: boolean;
  attempt?: number;
  /** The last run's left-over files brought into this copy; dropped once this one is handed over. */
  restored?: string;
  /** The tree the copy held with them in it; a run that leaves it so has added nothing. */
  restoredTree?: string;
  /** What the agent is told of those files. */
  earlier?: string;
}

const branchRef = (branch: string): string => `refs/heads/${branch}`;

/** Named by the owner, since agents find a conversation by its folder. Never a path already there: a kept copy holds somebody's work. */
async function claim(root: string, owner: string): Promise<string> {
  const name = createHash("sha256").update(owner).digest("hex").slice(0, 16);
  await mkdir(root, { recursive: true });
  for (let n = 1; ; n += 1) {
    const dir = join(root, n === 1 ? name : `${name}-${n}`);
    try {
      await mkdir(dir);
      return dir;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" || n > 100) throw error;
    }
  }
}

async function forgetGone(git: Git, top: string, root: string): Promise<void> {
  for (const entry of (await git.text(top, ["worktree", "list", "--porcelain"])).split("\n")) {
    if (!entry.startsWith(`worktree ${root}/`)) continue;
    const path = entry.slice("worktree ".length);
    if (!existsSync(path)) await git.run(top, ["worktree", "remove", "--force", path]).catch(() => undefined);
  }
}

async function remove(git: Git, top: string, dir: string): Promise<boolean> {
  try {
    await git.run(top, ["worktree", "remove", "--force", dir]);
    await rmdir(dirname(dir)).catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

const LEFTOVERS = "refs/reemoat/leftovers/";

/** Puts the last run's uncommitted files back, all of them or none, where the branch still stands where they were left. */
async function bringBack(git: Git, top: string, dir: string, branch: string, start: string, clean: boolean): Promise<{ restored?: string; restoredTree?: string; earlier?: string }> {
  const left = await git.commitOf(top, leftRef(branch));
  if (left === null) return {};
  const ref = (await git.text(top, ["for-each-ref", "--points-at", left, "--format=%(refname)", `${LEFTOVERS}${branch}/`])).split("\n")[0];
  // Somebody took the ref away, and the work with it.
  if (ref === undefined || ref === "") return {};
  if (clean && (await git.commitOf(top, `${left}^`)) === start) {
    const scratch = await mkdtemp(join(tmpdir(), "reemoat-left-"));
    try {
      const patch = join(scratch, "patch");
      await writeFile(patch, (await git.run(top, ["diff-tree", "-r", "-p", "--binary", "--full-index", "--no-renames", start, left])).stdout);
      await git.run(dir, ["apply", "--whitespace=nowarn", patch]);
      return { restored: ref, restoredTree: await workingTree(git, dir), earlier: "Your earlier run left changes that were not committed. They are in this folder again, still not committed: look at `git status` before you go on." };
    } catch {
      // Applied whole or not at all: the notice below says where they are.
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }
  return { earlier: `Your earlier run left changes that were not committed, and they could not be put back here. They are kept in ${ref}; your branch is ${branch}. Look with \`git show ${ref}\` and take what you still need.` };
}

const gitDirOf = (git: Git, dir: string): Promise<string> => git.text(dir, ["rev-parse", "--absolute-git-dir"]);
const unmerged = async (git: Git, dir: string): Promise<boolean> => (await git.list(dir, ["ls-files", "-u", "-z"])).length > 0;

/** Under the repository's lock: the branch, its records, the copy and the person's newer changes brought into it. */
export async function makeCopy(
  git: Git,
  options: { top: string; inside: string; root: string; run: string; attempt?: number; wanted: string; owner: string; seen: Snapshot; common: string; by: string; claimed: (name: string) => void },
): Promise<Copy> {
  const { top, root, run, owner, seen } = options;
  await forgetGone(git, top, root);
  await dropStale(git, top);
  const chosen = await chooseBranch(git, top, options.wanted, owner, run, seen.head);
  const { branch, from, base } = chosen;
  const ref = branchRef(branch);
  const zero = zeroId(seen.head);

  let start: string;
  let bring: string | null = null;
  if (from === null || base === null) {
    const unchanged = (await git.text(top, ["rev-parse", `${seen.head}^{tree}`])) === seen.tree;
    start = unchanged ? seen.head : await git.commit(top, seen.tree, [seen.head], "reemoat: the folder as it was");
  } else {
    start = from;
    // Over the earlier state as parent, so the merge below carries only what the person changed since.
    if ((await git.text(top, ["rev-parse", `${base}^{tree}`])) !== seen.tree) bring = await git.commit(top, seen.tree, base === seen.head ? [base] : [base, seen.head], "reemoat: the folder's newer changes");
  }

  const holder = await claim(root, owner);
  options.claimed(basename(holder));
  const dir = join(holder, basename(top));
  const before = chosen.tip;
  const beforeBase = before === null ? null : await git.commitOf(top, baseRef(branch));
  try {
    await git.setRef(top, ref, start, before ?? zero);
    await writeOwner(git, top, branch, owner);
    await git.setRef(top, baseRef(branch), base ?? start);
    await git.run(top, ["worktree", "add", "--no-guess-remote", "--", dir, branch]);
    let conflict = false;
    let tip = start;
    if (bring !== null) {
      const env = await git.identity(top);
      const merged = await git.run(dir, ["merge", "--no-ff", "--no-commit", "--no-edit", bring], { env, ok: [0, 1] });
      conflict = await unmerged(git, dir);
      if (merged.exitCode !== 0 && !conflict) throw new FolderError("cannot_copy", "the folder's newer changes could not be brought into the copy");
      if (!conflict) {
        tip = await git.commit(dir, await git.text(dir, ["write-tree"]), [start, bring], "reemoat: the folder's newer changes brought in");
        await git.setRef(top, ref, tip, start);
        const gitDir = await gitDirOf(git, dir);
        for (const name of ["MERGE_HEAD", "MERGE_MSG", "MERGE_MODE"]) await rm(join(gitDir, name), { force: true });
      }
    }
    const back = await bringBack(git, top, dir, branch, start, !conflict);
    const cwd = join(dir, options.inside);
    await mkdir(cwd, { recursive: true });
    const made = { top, run, branch, start: tip, brought: bring, head: seen.head, before, beforeBase, conflict, ...(options.attempt === undefined ? {} : { attempt: options.attempt }), ...back };
    // Before the agent gets the folder, so that whoever comes after a daemon that died knows what to do with it.
    await writeRecord(root, basename(holder), { common: options.common, by: options.by, copy: made });
    return { ...made, dir, cwd };
  } catch (error) {
    await remove(git, top, dir);
    await rmdir(holder).catch(() => undefined);
    const now = await git.commitOf(top, ref);
    if (beforeBase !== null) await git.setRef(top, baseRef(branch), beforeBase).catch(() => undefined);
    if (before !== null) await git.setRef(top, ref, before).catch(() => undefined);
    else if (now !== null) await git.dropRef(top, ref, now).catch(() => undefined);
    throw error;
  }
}

/** Everything uncommitted and not ignored, read over a copy of the index: the agent may still be at work, and what it has staged is its own. */
export function workingTree(git: Git, dir: string): Promise<string> {
  return withIndex(git, dir, async (env) => {
    await git.run(dir, ["add", "-A"], { env });
    return git.text(dir, ["write-tree"], { env });
  });
}

/** The run added nothing to what it was given back: no commit, and the files as they were put. */
const asBrought = (copy: Copy, state: State): boolean => copy.restored !== undefined && state.head === copy.start && state.tip === copy.start && state.tree === copy.restoredTree;

interface State {
  onBranch: boolean;
  head: string;
  tip: string | null;
  dirty: boolean;
  /** The tree of everything uncommitted and not ignored, null while there are conflicts. */
  tree: string | null;
}

async function read(git: Git, copy: Copy): Promise<State> {
  const on = await git.find(copy.dir, ["symbolic-ref", "-q", "HEAD"]);
  const head = await git.commitOf(copy.dir, "HEAD");
  const tip = await git.commitOf(copy.top, branchRef(copy.branch));
  if (head === null) return { onBranch: false, head: copy.start, tip, dirty: true, tree: null };
  if (await unmerged(git, copy.dir)) return { onBranch: on === branchRef(copy.branch), head, tip, dirty: true, tree: null };
  for (const path of await git.list(copy.dir, ["ls-files", "--others", "--exclude-standard", "-z"])) {
    if (path.at(-1) === 0x2f) throw new FolderError("handover_failed", `the copy holds another repository, whose work a branch cannot carry: ${path.toString("utf8")}`);
  }
  const tree = await workingTree(git, copy.dir);
  return { onBranch: on === branchRef(copy.branch), head, tip, dirty: tree !== (await git.text(copy.dir, ["rev-parse", `${head}^{tree}`])), tree };
}

async function lost(git: Git, copy: Copy, tip: string): Promise<boolean> {
  if (!(await git.contains(copy.top, tip, copy.start))) return true;
  return !copy.conflict && copy.brought !== null && !(await git.contains(copy.top, tip, copy.brought));
}

/** What the agent can put right itself, with the steps for it; null where there is nothing to say. */
export async function mendable(git: Git, copy: Copy): Promise<string | null> {
  const state = await read(git, copy);
  if (state.tree === null) return null;
  if (!state.onBranch) {
    if (state.head === copy.start && state.tip === copy.start && (!state.dirty || asBrought(copy, state))) return null;
    return (
      `Your work is not on the branch ${copy.branch}, which is the only thing handed over. Without discarding any file: ` +
      `commit what is uncommitted, then run \`git merge --no-edit ${copy.branch}\` and \`git checkout -B ${copy.branch}\`. ` +
      "Check with `git status` that you are on that branch."
    );
  }
  if (state.tip === null || !(await lost(git, copy, state.tip))) return null;
  return (
    `The branch ${copy.branch} no longer contains the commit ${copy.start} it started from, so it cannot be handed over. ` +
    `Run \`git reset --soft ${copy.start}\` and then \`git commit\`: your files stay as they are and the history is put back under them.`
  );
}

/** Under the repository's lock. Throws where the work cannot be handed over whole, which leaves the copy as it is. */
export async function handOver(git: Git, copy: Copy, warn: (detail: string) => void, stays = false): Promise<Handover> {
  const { top, dir, branch } = copy;
  const ref = branchRef(branch);
  const state = await read(git, copy);
  const fail = (why: string): never => {
    throw new FolderError("handover_failed", why);
  };
  if (state.tree === null) fail("a conflict in the copy was not resolved");
  const tree = state.tree!;
  const merging = await git.commitOf(dir, "MERGE_HEAD");
  // What was given back and left alone stays where it was, uncommitted, for the next run.
  const again = merging === null && asBrought(copy, state) ? (copy.restored ?? null) : null;
  const untouched = state.head === copy.start && state.tip === copy.start && (!state.dirty || again !== null);
  if (!state.onBranch && !untouched) fail(`work was left off the branch ${branch}`);
  let tip = state.tip ?? fail(`the branch ${branch} is gone`);
  if (await lost(git, copy, tip)) fail(`the branch ${branch} no longer contains what it started from`);

  const own = [copy.start, copy.head, ...(copy.brought === null ? [] : [copy.brought])];
  const count = async (): Promise<number> => Number(await git.text(top, ["rev-list", "--count", tip, "--not", ...own]));
  const sign = (await git.find(top, ["config", "--bool", "commit.gpgsign"])) === "true";
  let leftovers: string | null = again;
  // A merge holds the person's changes, so all of it is committed even beside commits of the agent's own.
  if (again === null && (merging !== null || (state.onBranch && state.dirty && (copy.conflict || (await count()) === 0)))) {
    const made = await git.commit(dir, tree, merging === null ? [tip] : [tip, merging], "reemoat: work left uncommitted", sign);
    await git.setRef(top, ref, made, tip);
    tip = made;
    if (merging !== null) await rm(join(await gitDirOf(git, dir), "MERGE_HEAD"), { force: true });
  } else if (again === null && state.onBranch && state.dirty) {
    const made = await git.commit(dir, tree, [tip], "reemoat: left uncommitted", sign);
    for (let n = 1; leftovers === null; n += 1) {
      const name = `refs/reemoat/leftovers/${branch}/${copy.run}${n === 1 ? "" : `-${n}`}`;
      if ((await git.commitOf(top, name)) !== null) continue;
      await git.setRef(top, name, made, zeroId(made));
      leftovers = name;
    }
  }

  if (leftovers === null) await git.run(top, ["update-ref", "--no-deref", "-d", leftRef(branch)]);
  else await git.setRef(top, leftRef(branch), (await git.commitOf(top, leftovers))!);
  // What was brought back and changed is now on the branch or among this run's own leftovers.
  if (again === null && copy.restored?.startsWith(LEFTOVERS) === true) await git.run(top, ["update-ref", "--no-deref", "-d", copy.restored]);

  const commits = await count();
  // A copy that stays lets go of its branch first, which the next run takes up.
  if (stays) await git.run(dir, ["update-ref", "--no-deref", "HEAD", tip]);
  if (commits === 0) {
    if (copy.before === null) {
      await git.dropRef(top, ref, tip);
      await git.dropRef(top, ownerRef(branch));
      await git.dropRef(top, baseRef(branch));
    } else {
      await git.setRef(top, ref, copy.before, tip);
      if (copy.beforeBase !== null) await git.setRef(top, baseRef(branch), copy.beforeBase);
    }
  } else if (copy.brought !== null && (await git.contains(top, tip, copy.brought))) {
    await git.setRef(top, baseRef(branch), copy.brought);
  }
  const removed = stays || (await remove(git, top, dir));
  if (!removed) warn(`the work of ${copy.run} is handed over, and its copy at ${dir} could not be removed`);
  return { branch: commits === 0 ? null : branch, commits, leftovers, kept: removed ? null : dir, error: null };
}

export function insideOf(top: string, path: string): string {
  return relative(top, path);
}

/** A notice for an agent that gets its copy with the merge unfinished. */
export const CONFLICT_NOTICE =
  "Your user changed the same lines you had changed earlier, and the copy you are in holds that merge with conflicts. " +
  "Before anything else finish it: run `git status`, resolve every conflict keeping what both of you meant, `git add` the files and `git commit`. " +
  "Do not abort the merge. Left unfinished, nothing of this run is handed over.";
