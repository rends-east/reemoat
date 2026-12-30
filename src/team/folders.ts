import { constants } from "node:fs";
import { access, lstat, mkdir, readdir, realpath, rm, rmdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

import { projectIdentity } from "../board/code.js";
import { branchName } from "./folders/branch.js";
import { CONFLICT_NOTICE, handOver, insideOf, makeCopy, mendable, type Copy, type Handover } from "./folders/copy.js";
import { DEFAULT_LIMITS, FolderError, type FolderLimits } from "./folders/errors.js";
import { Git, type GitRunner } from "./folders/git.js";
import { Holds, lockRepository } from "./folders/lock.js";
import { COPY_NAME, copyIn, readRecord, recordPath, removeRecord, writeRecord } from "./folders/record.js";
import { snapshot } from "./folders/snapshot.js";
import { Work, type Checks, type WorkOptions } from "./places/work.js";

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
  /** Kept with the copy, to say which delivery of the run a later daemon saved. */
  attempt?: number;
}

/** Work of a lost run that `recover` saved. */
export interface Recovered {
  run: string;
  attempt: number;
  handover: Handover;
  /** The repository its branch is of, `host/owner/name`. */
  origin: string | null;
}

export interface FolderStay {
  cwd: string;
  /** The top of what the run works in: its copy, or the person's folder. */
  root: string;
  /** What the agent must be told first. */
  notice: string | null;
  /** The repository a copy was made of, `host/owner/name`; null in place and with no `origin`. */
  origin: string | null;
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

/** A copy that stayed because it could not be handed over. */
export interface KeptCopy {
  name: string;
  run: string;
  /** What its branch belongs to: a task's number, or `doc-3`. */
  task: string;
  branch: string;
  bytes: number;
  since: number;
  why: string;
}

/** Hard links are counted once and symbolic ones are not followed. */
async function sizeOf(path: string, seen: Set<string>): Promise<number> {
  const found = await lstat(path).catch(() => null);
  if (found === null) return 0;
  const key = `${found.dev}:${found.ino}`;
  if (seen.has(key)) return 0;
  if (found.nlink > 1) seen.add(key);
  if (!found.isDirectory()) return found.size;
  let sum = 0;
  for (const one of await readdir(path).catch(() => [])) sum += await sizeOf(join(path, one), seen);
  return sum;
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
  /** Copies this process is working in, by their holder's name. */
  private readonly active = new Set<string>();

  private constructor(
    private readonly root: string,
    private readonly git: Git,
    private readonly warn: (detail: string) => void,
    private readonly limits: FolderLimits,
    /** A copy something still runs from is handed over and stays. */
    private readonly busy: (dir: string) => boolean,
    /** The folders of tasks, beside the copies. */
    readonly work: Work,
  ) {}

  static open(options: { root: string; git?: GitRunner; warn?: (detail: string) => void; limits?: Partial<FolderLimits>; busy?: (dir: string) => boolean; work?: Omit<WorkOptions, "git" | "warn" | "home"> & { home?: string } }): Folders {
    const root = resolve(options.root);
    const warn = options.warn ?? (() => {});
    const work = Work.open({ home: dirname(root), ...(options.git === undefined ? {} : { git: options.git }), warn, ...options.work });
    return new Folders(root, new Git(options.git), warn, { ...DEFAULT_LIMITS, ...options.limits }, options.busy ?? (() => false), work);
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
          root: real,
          notice: null,
          origin: null,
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
    let name: string | null = null;
    try {
      const wanted = { top, inside: insideOf(top, real), root, run: request.run, wanted: branchName(request.agent, request.conversation), owner: request.owner, seen };
      copy = await makeCopy(git, { ...wanted, ...(request.attempt === undefined ? {} : { attempt: request.attempt }), common, by: request.agent, claimed: (claimed) => this.active.add((name = claimed)) });
    } catch (error) {
      if (name !== null) {
        this.active.delete(name);
        await removeRecord(root, name).catch(() => undefined);
      }
      if (error instanceof FolderError) throw error;
      throw new FolderError("cannot_copy", error instanceof Error ? error.message : String(error));
    } finally {
      unlock();
    }
    let left: Promise<Handover> | null = null;
    // A repository with no `origin` is not one a server knows.
    const origin = await this.originOf(top);
    return {
      origin,
      cwd: copy.cwd,
      root: copy.dir,
      notice: [copy.conflict ? CONFLICT_NOTICE : null, copy.earlier ?? null].filter((one) => one !== null).join("\n\n") || null,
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

  private async originOf(top: string): Promise<string | null> {
    return projectIdentity(await this.git.text(top, ["config", "--get", "remote.origin.url"]).catch(() => ""));
  }

  /** What a daemon that died left: each copy with a record is left as `leave` leaves one. Nothing is deleted unsaved; never throws. */
  async recover(): Promise<{ handed: string[]; kept: string[]; saved: Recovered[] }> {
    const handed: string[] = [];
    const kept: string[] = [];
    const saved: Recovered[] = [];
    await this.work.recover();
    let root: string;
    let entries: string[];
    try {
      root = await realpath(this.root);
      entries = await readdir(root);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") this.warn(`the copies could not be looked at: ${error instanceof Error ? error.message : String(error)}`);
      return { handed, kept, saved };
    }
    const names = new Set(entries.map((entry) => entry.replace(/\.json$/, "")).filter((name) => COPY_NAME.test(name)));
    for (const name of names) {
      if (this.active.has(name)) continue;
      const holder = join(root, name);
      try {
        const dir = await copyIn(holder);
        if (!entries.includes(`${name}.json`)) {
          if (dir === "gone") await rmdir(holder).catch(() => undefined);
          else this.warn(`${holder}: a folder with no record of a copy, left as it is`);
          continue;
        }
        const record = await readRecord(root, name);
        if (record?.handed === true && dir !== null && dir !== "gone") {
          await this.drop(root, name, dir, record.copy.top);
        } else if (record === null) {
          this.warn(`${holder}: the record beside it cannot be used, so it is left as it is`);
        } else if (dir === "gone") {
          await rmdir(holder).catch(() => undefined);
          await removeRecord(root, name);
        } else if (dir === null || !(await this.isCopyOf(dir, record.copy.top, record.common))) {
          this.warn(`${holder}: not a copy of the repository it was made from, so it is left as it is`);
          kept.push(record.copy.run);
        } else {
          const left = await this.leave({ ...record.copy, dir, cwd: dir }, record.common, record.by, true);
          (left.error === null ? handed : kept).push(record.copy.run);
          if (left.branch !== null || left.leftovers !== null || left.kept !== null) saved.push({ run: record.copy.run, attempt: record.copy.attempt ?? 1, handover: left, origin: await this.originOf(record.copy.top) });
        }
      } catch (error) {
        this.warn(`${holder}: left as it is: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return { handed, kept, saved };
  }

  /** Copies on disk that no run here is working in. Never throws. */
  async kept(): Promise<KeptCopy[]> {
    const out: KeptCopy[] = await this.work.kept();
    const root = await realpath(this.root).catch(() => null);
    if (root === null) return out;
    for (const entry of await readdir(root).catch(() => [])) {
      const name = entry.replace(/\.json$/, "");
      if (name === entry || !COPY_NAME.test(name) || this.active.has(name)) continue;
      const record = await readRecord(root, name);
      const holder = join(root, name);
      const dir = record === null ? null : await copyIn(holder);
      if (record === null || record.handed === true || dir === null || dir === "gone") continue;
      const written = await stat(recordPath(root, name)).catch(() => null);
      out.push({
        name,
        run: record.copy.run,
        task: record.copy.branch.split("/")[2] ?? "",
        branch: record.copy.branch,
        bytes: await sizeOf(holder, new Set()),
        since: record.kept?.at ?? Math.round(written?.mtimeMs ?? 0),
        why: record.kept?.why ?? "it was not handed over",
      });
    }
    return out;
  }

  /** Removes a kept copy with whatever was not committed in it; its branch stays. `open` says whether a session is in a folder. */
  async removeKept(name: string, open: (folder: string) => boolean): Promise<"removed" | "not_found" | "in_use"> {
    if (name.startsWith("work.")) return this.work.removeKept(name, this.checks(open));
    const root = await realpath(this.root).catch(() => null);
    if (root === null || !COPY_NAME.test(name)) return "not_found";
    const record = await readRecord(root, name);
    if (record === null) return "not_found";
    const holder = join(root, name);
    if (this.active.has(name) || open(holder) || this.busy(join(holder, basename(record.copy.top)))) return "in_use";
    this.active.add(name);
    try {
      const dir = await copyIn(holder);
      if (dir !== null && dir !== "gone") {
        // The repository may be gone, and then only the folder is left to remove.
        await this.git.text(record.copy.top, ["worktree", "remove", "--force", dir]).catch(() => undefined);
      }
      await rm(holder, { recursive: true, force: true });
      await removeRecord(root, name);
      return "removed";
    } finally {
      this.active.delete(name);
    }
  }

  /** What holds a task's folder that the runner alone does not know. */
  checks(open: (folder: string) => boolean): Checks {
    return { open, busy: this.busy };
  }

  /** Removes the copies that stayed only for what ran from them, once nothing does. Never throws. */
  async sweep(): Promise<void> {
    const root = await realpath(this.root).catch(() => null);
    if (root === null) return;
    for (const entry of await readdir(root).catch(() => [])) {
      const name = entry.replace(/\.json$/, "");
      if (name === entry || !COPY_NAME.test(name) || this.active.has(name)) continue;
      const record = await readRecord(root, name);
      const dir = record?.handed === true ? await copyIn(join(root, name)) : null;
      if (record === null || dir === null) continue;
      this.active.add(name);
      try {
        if (dir === "gone") await removeRecord(root, name);
        else await this.drop(root, name, dir, record.copy.top);
      } catch (error) {
        this.warn(`${join(root, name)}: not removed: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        this.active.delete(name);
      }
    }
  }

  private async drop(root: string, name: string, dir: string, top: string): Promise<void> {
    if (this.busy(dir)) return;
    // The repository may be gone, and then only the folder is left to remove.
    await this.git.text(top, ["worktree", "remove", "--force", dir]).catch(() => undefined);
    await rm(join(root, name), { recursive: true, force: true });
    await removeRecord(root, name);
  }

  private async noteHanded(dir: string): Promise<void> {
    const holder = dirname(dir);
    const [root, name] = [dirname(holder), basename(holder)];
    const record = await readRecord(root, name);
    if (record !== null) await writeRecord(root, name, { ...record, handed: true });
  }

  private async noteKept(dir: string, why: string): Promise<void> {
    const holder = dirname(dir);
    const [root, name] = [dirname(holder), basename(holder)];
    try {
      const record = await readRecord(root, name);
      if (record !== null) await writeRecord(root, name, { ...record, kept: { why, at: Date.now() } });
    } catch (error) {
      this.warn(`${holder}: why it was kept could not be written: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** A worktree of that very repository, asked of git from both ends. */
  private async isCopyOf(dir: string, top: string, common: string): Promise<boolean> {
    try {
      const wanted = await realpath(common);
      const commonOf = async (at: string): Promise<string | null> => {
        const found = await this.git.find(at, ["rev-parse", "--git-common-dir"]);
        return found === null ? null : realpath(resolve(at, found));
      };
      const shown = await this.git.find(dir, ["rev-parse", "--show-toplevel"]);
      if (shown === null || (await realpath(shown)) !== (await realpath(dir))) return false;
      return (await commonOf(dir)) === wanted && (await commonOf(top)) === wanted;
    } catch {
      // Gone, or not to be read.
      return false;
    }
  }

  private async leave(copy: Copy, common: string, by: string, clean: boolean): Promise<Handover> {
    const name = basename(dirname(copy.dir));
    const kept = async (why: string): Promise<Handover> => {
      await this.noteKept(copy.dir, why);
      return { ...NOTHING, kept: copy.dir, error: { code: "handover_failed", message: `${why}. The work is left in ${copy.dir}` } };
    };
    try {
      if (!clean) return await kept("the agent's processes could not be confirmed gone, so the work was not handed over");
      const unlock = await lockRepository(common, by, { holderMs: this.limits.gitWaitMs, totalMs: this.limits.handoverWaitMs });
      try {
        const stays = this.busy(copy.dir);
        const handed = await handOver(this.git, copy, this.warn, stays);
        if (stays) await this.noteHanded(copy.dir);
        // The record goes when the copy does; one that could not be removed is looked at again.
        else if (handed.kept === null) await removeRecord(dirname(dirname(copy.dir)), name).catch(() => undefined);
        else await this.noteKept(copy.dir, "its work was handed over and the copy could not be removed");
        return handed;
      } finally {
        unlock();
      }
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      this.warn(`${copy.run}: not handed over: ${why}`);
      return await kept(why);
    } finally {
      this.active.delete(name);
    }
  }
}
