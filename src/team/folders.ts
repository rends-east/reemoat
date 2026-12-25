import { constants } from "node:fs";
import { access, mkdir, realpath, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, isAbsolute, resolve } from "node:path";

import { branchName } from "./folders/branch.js";
import { CONFLICT_NOTICE, handOver, insideOf, makeCopy, mendable, type Copy, type Handover } from "./folders/copy.js";
import { DEFAULT_LIMITS, FolderError, type FolderLimits } from "./folders/errors.js";
import { Git, type GitRunner } from "./folders/git.js";
import { Holds, lockRepository } from "./folders/lock.js";
import { snapshot } from "./folders/snapshot.js";

export { FolderError, type FolderErrorCode, type FolderLimits } from "./folders/errors.js";
export type { Handover } from "./folders/copy.js";
export type { GitRunner } from "./folders/git.js";

export interface FolderRequest {
  run: string;
  /** The person's folder, absolute. */
  path: string;
  mode: "in_place" | "worktree";
  agent: string;
  /** What one branch belongs to: "42" for task 42. */
  conversation: string;
  /** The stable identity of that conversation, "<workspace>/<agent id>/<task id>". */
  owner: string;
}

export interface FolderStay {
  cwd: string;
  /** What the agent must be told first. */
  notice: string | null;
  /** Called once the agent's processes are gone, `clean: false` where that could not be confirmed. Never throws; asked twice, answers the same. */
  leave(end: { clean: boolean }): Promise<Handover>;
  /** Why handing over would fail in a way the agent can mend, with the steps to tell it; null when all is well. */
  mend(): Promise<string | null>;
}

export interface FolderWait {
  folder: string;
  by: string | null;
}

interface EnterOptions {
  signal: AbortSignal;
  onWait: (wait: FolderWait) => void;
}

const NOTHING: Handover = { branch: null, commits: 0, leftovers: null, kept: null, error: null };

/** Refused themselves; their subfolders are not. */
const SYSTEM_FOLDERS = new Set(
  ["/", "/Applications", "/Library", "/System", "/Users", "/Volumes", "/bin", "/boot", "/dev", "/etc", "/home", "/lib", "/lib64", "/mnt", "/opt", "/private", "/proc", "/root", "/run", "/sbin", "/srv", "/sys", "/tmp", "/usr", "/var"].flatMap(
    (path) => [path, `/private${path === "/" ? "" : path}`],
  ),
);

/** The folder's real path, once it is one an agent may be put in. */
async function checked(path: string): Promise<string> {
  const refused = (why: string): FolderError => new FolderError("folder_refused", `${path}: ${why}`);
  if (!isAbsolute(path)) throw refused("not an absolute path");
  let real: string;
  try {
    real = await realpath(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new FolderError("folder_missing", `${path}: there is no such folder`);
    throw refused("cannot be read");
  }
  if (!(await stat(real)).isDirectory()) throw refused("not a folder");
  const home = await realpath(homedir()).catch(() => homedir());
  for (const one of [resolve(path), real]) {
    if (one === home || one === resolve(homedir()) || SYSTEM_FOLDERS.has(one)) throw refused("the home folder and the system's own are not worked in");
  }
  await access(real, constants.R_OK | constants.W_OK | constants.X_OK).catch(() => {
    throw refused("cannot be read and written");
  });
  return real;
}

export class Folders {
  private readonly holds = new Holds();

  private constructor(
    private readonly root: string,
    private readonly git: Git,
    private readonly warn: (detail: string) => void,
    private readonly limits: FolderLimits,
  ) {}

  static open(options: { root: string; git?: GitRunner; warn?: (detail: string) => void; limits?: Partial<FolderLimits> }): Folders {
    return new Folders(resolve(options.root), new Git(options.git), options.warn ?? (() => {}), { ...DEFAULT_LIMITS, ...options.limits });
  }

  /** Resolves once the folder is ours; rejects with a FolderError or the signal's reason. */
  async enter(request: FolderRequest, options: EnterOptions): Promise<FolderStay> {
    const first = await checked(request.path);
    const tell = (by: string | null): void => options.onWait({ folder: basename(first), by });
    const release = await this.holds.take(first, request.agent, options.signal, tell);
    let kept = false;
    try {
      // Again: a wait is long enough for a folder to go or to become another.
      const real = await checked(request.path);
      if (real !== first) throw new FolderError("folder_refused", `${request.path}: points somewhere else than when it was asked for`);
      options.signal.throwIfAborted();
      if (request.mode === "in_place") {
        kept = true;
        let left: Promise<Handover> | null = null;
        return {
          cwd: real,
          notice: null,
          leave: () => (left ??= Promise.resolve((release(), { ...NOTHING }))),
          mend: () => Promise.resolve(null),
        };
      }
      return await this.copy(request, real, options, tell);
    } finally {
      if (!kept) release();
    }
  }

  private async copy(request: FolderRequest, real: string, options: EnterOptions, tell: (by: string | null) => void): Promise<FolderStay> {
    const git = this.git;
    const found = await git.find(real, ["rev-parse", "--show-toplevel"]);
    if (found === null) throw new FolderError("not_a_repository", `${request.path}: not a git repository`);
    const top = await checked(found);
    const seen = await snapshot(git, top, this.limits);
    options.signal.throwIfAborted();
    const common = resolve(top, await git.text(top, ["rev-parse", "--git-common-dir"]));
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    const root = await realpath(this.root);
    const unlock = await lockRepository(common, request.agent, { holderMs: this.limits.gitWaitMs, totalMs: this.limits.prepareWaitMs, signal: options.signal, onWait: tell });
    let copy: Copy;
    try {
      copy = await makeCopy(git, { top, inside: insideOf(top, real), root, run: request.run, wanted: branchName(request.agent, request.conversation), owner: request.owner, seen });
    } catch (error) {
      if (error instanceof FolderError) throw error;
      throw new FolderError("cannot_copy", error instanceof Error ? error.message : String(error));
    } finally {
      unlock();
    }
    let left: Promise<Handover> | null = null;
    return {
      cwd: copy.cwd,
      notice: copy.conflict ? CONFLICT_NOTICE : null,
      leave: (end) => (left ??= this.leave(copy, common, request.agent, end.clean)),
      mend: async () => {
        if (left !== null) return null;
        try {
          return await mendable(git, copy);
        } catch (error) {
          this.warn(`${copy.run}: could not look at the copy: ${error instanceof Error ? error.message : String(error)}`);
          return null;
        }
      },
    };
  }

  private async leave(copy: Copy, common: string, by: string, clean: boolean): Promise<Handover> {
    const kept = (why: string): Handover => ({
      ...NOTHING,
      kept: copy.dir,
      error: { code: "handover_failed", message: `${why}. The work is left in ${copy.dir}` },
    });
    try {
      if (!clean) return kept("the agent's processes could not be confirmed gone, so the work was not handed over");
      const unlock = await lockRepository(common, by, { holderMs: this.limits.gitWaitMs, totalMs: this.limits.handoverWaitMs });
      try {
        return await handOver(this.git, copy, this.warn);
      } finally {
        unlock();
      }
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      this.warn(`${copy.run}: not handed over: ${why}`);
      return kept(why);
    }
  }
}
