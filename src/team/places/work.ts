import { createHash, randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { lstat, mkdir, open, readdir, readFile, realpath, rename, rm, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { TEAM_FOLDER_NOTICE_DAYS, TEAM_FOLDER_NOTICE_NAMES, TEAM_RUN_REPOSITORIES_MAX, type TeamClaimedRepository, type TeamFolderNotice, type TeamPlace, type TeamPlaceId, type TeamPlaceKind, type TeamRunRepository } from "@reemoat/protocol";

import { branchName } from "../folders/branch.js";
import { Git, type GitRunner } from "../folders/git.js";
import { hostGit } from "../../git.js";
import { Holds } from "../folders/lock.js";
import { sizeOf } from "../folders/size.js";
import { readAddress, type Address } from "./address.js";
import { fill, ignoredKept, makeCheckout, offline, RepoError, standing, startOf, takeAgain, unsaved, type Taken } from "./checkout.js";
import { Clones } from "./clones.js";
import { clearLocks } from "./locks.js";
import { NetError } from "./net.js";

export { RepoError } from "./checkout.js";

/** The folders of tasks: one for each agent and task, chat or document, the same at every run of it. */

const VERSION = 1;
const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const QUOTA_BYTES = 50 * 1024 * 1024 * 1024;
const WALK_MAX = 100_000;
const LOCK_WAIT_MS = 5_000;
const NAMED_IGNORED = 8;
const TRIM_AFTER_MS = 12 * HOUR;
/** Made again by an install or a build: these anywhere in a repository, the next only where git ignores them. */
const MADE_AGAIN = new Set(["node_modules", ".venv", "__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache", ".turbo", ".next", ".nuxt", ".parcel-cache", ".gradle"]);
const MADE_AGAIN_IF_IGNORED = new Set(["dist", "build", "out", "target", "venv", "coverage", ".cache"]);
/** What a copy broken off leaves in the task's folder. */
const GETTING = /^\.getting-.+-[0-9a-f]{8}$/;
const NAME = /^work\.([A-Za-z0-9_-]{1,24})\.([A-Za-z0-9_-]{1,64})$/;

export interface PlaceOwner {
  workspace: string;
  agent: string;
  kind: TeamPlaceKind;
  id: string;
  /** In the folder's name and the branch's: the task's, chat's or document's number. */
  number: number;
  run: string;
}

interface CopyNote {
  dir: string;
  repository: string;
  startBranch: string | null;
  startOid: string;
}

interface PlaceRecord {
  version: typeof VERSION;
  owner: string;
  workspace: string;
  agent: string;
  kind: TeamPlaceKind;
  id: string;
  label: string;
  run: string;
  startedAt: number;
  endedAt: number | null;
  copies: CopyNote[];
  /** Due to go and held back: why, since when, and the branch it is about. */
  kept?: { why: string; at: number; branch: string };
  /** The `endedAt` whose dependencies and builds were removed. */
  trimmed?: number;
  /** The task was told its loose files go at `until`; `since` is when it was closed. */
  notice?: { since: number | null; until: number };
}

/** Writes the notice on the task; false where it did not, null where the server did not answer. */
export type Tell = (notice: TeamFolderNotice) => Promise<boolean | null>;

interface Spot {
  /** The workspace's folder, which holds the folder and its record. */
  dir: string;
  name: string;
}

export interface Checks {
  /** Something still runs from it. */
  busy: (folder: string) => boolean;
  /** A session is open in it. */
  open: (folder: string) => boolean;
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

export interface Got {
  path: string;
  repository: string;
  branch: string;
  from: string;
  old?: string;
  kept?: string[];
}

export interface Ask {
  url: string;
  ref: string | null;
  folders: string[] | null;
  fresh: boolean;
}

export interface Given {
  /** The claim's: what may be taken. */
  repositories: readonly TeamClaimedRepository[];
  agentName: string;
  env: () => Readonly<Record<string, string>>;
  /** The address `origin` is to say where the run's keys are for https. */
  https: (url: string) => string | null;
  hide: (text: string) => string;
}

export interface WorkOptions {
  /** The daemon's own folder; `work` and `repos` are made under it. */
  home: string;
  git?: GitRunner;
  warn?: (detail: string) => void;
  /** Lets `file:` be fetched; a proof's alone. */
  local?: boolean;
  now?: () => number;
  quotaBytes?: number;
  /** Where an agent is told to put big files somebody asked for: absolute or `~/…`; never cleaned. None where left out. */
  keep?: string;
}

const cut = (text: string): string => text.replace(/[^A-Za-z0-9_-]+/g, "-").slice(0, 24) || "x";
const said = (error: unknown): string => (error instanceof Error ? error.message : String(error));
const exists = async (path: string): Promise<boolean> => (await lstat(path).catch(() => null)) !== null;
const empty = async (path: string): Promise<boolean> => ((await readdir(path).catch(() => null))?.length ?? 1) === 0;
export const placeKey = (one: TeamPlaceId): string => `${one.agent}\0${one.kind}\0${one.id}`;

const ownerOf = (one: PlaceOwner): string => `${one.workspace}/${one.agent}/${one.kind}/${one.id}${one.kind === "fire" ? `/${one.run}` : ""}`;

async function writeRecord(spot: Spot, record: PlaceRecord): Promise<void> {
  const path = join(spot.dir, `${spot.name}.json`);
  const temporary = `${path}.${randomUUID().slice(0, 8)}.tmp`;
  const handle = await open(temporary, "wx", 0o600);
  try {
    await handle.writeFile(JSON.stringify(record));
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(temporary, path);
}

async function readRecord(spot: Spot): Promise<PlaceRecord | null> {
  try {
    const path = join(spot.dir, `${spot.name}.json`);
    if (!(await lstat(path)).isFile()) return null;
    const read = JSON.parse(await readFile(path, "utf8")) as PlaceRecord;
    const plain = (dir: unknown): boolean => typeof dir === "string" && /^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(dir);
    const whole = read.version === VERSION && typeof read.owner === "string" && typeof read.run === "string" && Number.isFinite(read.startedAt);
    return whole && Array.isArray(read.copies) && read.copies.every((one) => plain(one?.dir) && typeof one.repository === "string") ? read : null;
  } catch {
    // Unreadable or not JSON: nobody's, so it is left alone.
    return null;
  }
}

async function writePlace(spot: Spot, owner: PlaceOwner, before: PlaceRecord | null, change: Partial<Pick<PlaceRecord, "endedAt" | "copies">>, startedAt: number): Promise<PlaceRecord> {
  const record: PlaceRecord = {
    version: VERSION,
    owner: ownerOf(owner),
    workspace: owner.workspace,
    agent: owner.agent,
    kind: owner.kind,
    id: owner.id,
    label: owner.kind === "task" ? String(owner.number) : `${owner.kind}-${owner.number}`,
    run: owner.run,
    startedAt,
    endedAt: null,
    copies: before?.copies ?? [],
    ...change,
  };
  await writeRecord(spot, record);
  return record;
}

/** The path with every link on the way resolved, as far as it exists. */
function real(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    // Not there yet: its parent's real path and its own name.
    return dirname(path) === path ? path : join(real(dirname(path)), basename(path));
  }
}

const within = (path: string, root: string): boolean => path === root || path.startsWith(root.endsWith(sep) ? root : `${root}${sep}`);

function keptAt(home: string, asked: string, warn: (detail: string) => void): string | null {
  const path = asked.startsWith("~/") ? join(homedir(), asked.slice(2)) : asked;
  if (!isAbsolute(path)) {
    warn(`REEMOAT_TEAM_KEEP is ${asked}, which is not an absolute path or ~/…, so agents are told of no kept folder`);
    return null;
  }
  const found = real(resolve(path));
  const own = ["work", "repos", "team-copies"].map((name) => real(resolve(home, name)));
  if (own.some((root) => within(found, root) || within(root, found))) {
    warn(`REEMOAT_TEAM_KEEP is ${asked}, which holds or lies in a folder this daemon cleans, so agents are told of no kept folder`);
    return null;
  }
  return resolve(path);
}

function due(record: PlaceRecord, place: TeamPlace, touched: number, now: number): boolean {
  // With no end written, a daemon died under it: only long quiet says it is over.
  if (record.endedAt === null) return now - Math.max(record.startedAt, touched) >= 3 * DAY && due({ ...record, endedAt: record.startedAt }, place, touched, now);
  const age = now - record.endedAt;
  if (record.kind === "fire") return age >= DAY;
  if (record.kind === "chat") return place.gone && age >= DAY;
  if (place.gone) return age >= 3 * DAY;
  if (!place.open) return Math.min(age, now - (place.since ?? 0)) >= DAY;
  return age >= 14 * DAY;
}

export class Work {
  private readonly holds = new Holds();
  /** Runs holding or waiting for a folder, by its owner. */
  private readonly using = new Map<string, number>();
  private readonly clones: Clones;
  /** The git that may only look. */
  private readonly looking: Git;
  private unmade = false;

  private constructor(
    private readonly home: string,
    private readonly git: Git,
    readonly warn: (detail: string) => void,
    private readonly local: boolean,
    private readonly now: () => number,
    private readonly quota: number,
    private keep: string | null,
    runner: GitRunner,
  ) {
    this.looking = new Git(offline(runner));
    this.clones = new Clones(join(home, "repos"), git, warn, local, now, runner);
  }

  static open(options: WorkOptions): Work {
    const git = new Git(options.git);
    const warn = options.warn ?? (() => {});
    const keep = options.keep === undefined ? null : keptAt(options.home, options.keep, warn);
    return new Work(options.home, git, warn, options.local ?? false, options.now ?? Date.now, options.quotaBytes ?? QUOTA_BYTES, keep, options.git ?? hostGit);
  }

  /** The kept folder, made when first asked for; nothing here ever reads or removes it. */
  async keptFolder(): Promise<string | null> {
    if (this.keep === null) return null;
    try {
      await mkdir(this.keep, { recursive: true, mode: 0o700 });
      return this.keep;
    } catch (error) {
      if (!this.unmade) this.warn(`${this.keep} could not be made, so agents are told of no kept folder: ${said(error)}`);
      this.unmade = true;
      return null;
    }
  }

  place(owner: PlaceOwner, given: Given): TaskPlace {
    return new TaskPlace(this, owner, given);
  }

  private async root(): Promise<string> {
    const root = join(this.home, "work");
    await mkdir(root, { recursive: true, mode: 0o700 });
    return realpath(root);
  }

  /** Where this owner's folder is, or would be: never one with another's record, or with none and something in it. */
  async spot(owner: PlaceOwner): Promise<Spot & { record: PlaceRecord | null }> {
    const dir = join(await this.root(), cut(owner.workspace));
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const key = ownerOf(owner);
    const base = `${cut(`${owner.kind}-${owner.number}`)}-${createHash("sha256").update(key).digest("hex").slice(0, 12)}`;
    let free: string | null = null;
    for (let n = 1; n <= 20; n += 1) {
      const name = n === 1 ? base : `${base}-${n}`;
      const record = await readRecord({ dir, name });
      if (record?.owner === key) return { dir, name, record };
      const there = await exists(join(dir, name));
      if (record === null && free === null && (!there || (await empty(join(dir, name))))) free = name;
      if (record === null && !there) break;
    }
    if (free === null) throw new RepoError("no folder could be made for this task: the places for it are taken");
    return { dir, name: free, record: null };
  }

  async take(owner: string, by: string, signal: AbortSignal, onWait: (by: string | null) => void): Promise<() => void> {
    this.using.set(owner, (this.using.get(owner) ?? 0) + 1);
    const done = (): void => {
      const left = this.using.get(owner)! - 1;
      if (left === 0) this.using.delete(owner);
      else this.using.set(owner, left);
    };
    try {
      const release = await this.holds.take(owner, by, signal, onWait);
      let over = false;
      return () => {
        if (over) return;
        over = true;
        release();
        done();
      };
    } catch (error) {
      done();
      throw error;
    }
  }

  get tools(): { git: Git; looking: Git; clones: Clones; local: boolean; now: () => number } {
    return { git: this.git, looking: this.looking, clones: this.clones, local: this.local, now: this.now };
  }

  private async records(): Promise<(Spot & { record: PlaceRecord })[]> {
    const out: (Spot & { record: PlaceRecord })[] = [];
    const root = join(this.home, "work");
    for (const workspace of await readdir(root).catch(() => [])) {
      if (workspace === ".trash") continue;
      const dir = join(await realpath(root), workspace);
      for (const file of await readdir(dir).catch(() => [])) {
        if (!file.endsWith(".json")) continue;
        const spot = { dir, name: file.slice(0, -5) };
        const record = await readRecord(spot);
        if (record !== null) out.push({ ...spot, record });
      }
    }
    return out.sort((a, b) => (a.record.endedAt ?? a.record.startedAt) - (b.record.endedAt ?? b.record.startedAt));
  }

  /** Whom the server is to be asked about before anything is cleaned. */
  async asking(): Promise<TeamPlaceId[]> {
    const ids = new Map<string, TeamPlaceId>();
    for (const { record } of await this.records()) {
      const one = { agent: record.agent, kind: record.kind, id: record.id };
      if (!this.using.has(record.owner)) ids.set(placeKey(one), one);
    }
    return [...ids.values()];
  }

  /** Why the folder may not go; null where nothing in it would be lost. */
  private async holdsBack(folder: string, record: PlaceRecord, checks: Checks): Promise<{ why: string; branch: string; loose?: true } | null> {
    if (checks.open(folder)) return { why: "a session is open in it", branch: "" };
    if (checks.busy(folder) || record.copies.some((one) => checks.busy(join(folder, one.dir)))) return { why: "something still runs from it", branch: "" };
    let seen = 0;
    let loose = false;
    const look = [{ dir: folder, inRepo: false }];
    while (look.length > 0) {
      const { dir, inRepo } = look.pop()!;
      const entries = await readdir(dir, { withFileTypes: true });
      if ((seen += entries.length) > WALK_MAX) return { why: "there is too much in it to be looked through", branch: "" };
      const covered = inRepo || entries.some((entry) => entry.name === ".git");
      for (const entry of entries) {
        if (dir === folder && GETTING.test(entry.name)) continue;
        if (entry.name === ".git") {
          const note = record.copies.find((one) => join(folder, one.dir) === dir);
          let why = await unsaved(this.looking, dir, note?.startBranch ?? null);
          const ignored = why === null ? await ignoredKept(this.looking, dir) : [];
          if (ignored.length > 0) {
            const more = ignored.length - NAMED_IGNORED;
            why = `ignored files that nothing would rebuild: ${ignored.slice(0, NAMED_IGNORED).join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
          }
          if (why !== null) {
            const branch = (await this.looking.find(dir, ["symbolic-ref", "-q", "--short", "HEAD"])) ?? "";
            return { why: `${dir === folder ? "it" : dir.slice(folder.length + 1)} holds ${why}`, branch };
          }
        } else if (entry.isDirectory()) {
          if (entry.name !== "node_modules") look.push({ dir: join(dir, entry.name), inRepo: covered });
        } else if (!covered && entry.name !== ".DS_Store") loose = true;
      }
    }
    // Nothing of ours is written here, so a file in no repository is somebody's work.
    return loose ? { why: "it holds files outside any repository", branch: "", loose: true } : null;
  }

  /** Moved aside at once, so no run finds it half gone. */
  private async discard(spot: Spot): Promise<void> {
    const aside = await this.aside(join(spot.dir, spot.name), spot.name);
    await rm(join(spot.dir, `${spot.name}.json`), { force: true });
    if (aside !== null) await rm(aside, { recursive: true, force: true });
  }

  /** Into the trash, which `recover` empties; null where there is nothing. */
  private async aside(path: string, name: string): Promise<string | null> {
    const trash = join(await this.root(), ".trash");
    await mkdir(trash, { recursive: true, mode: 0o700 });
    const to = join(trash, `${name}-${randomUUID().slice(0, 8)}`);
    if (!(await exists(path))) return null;
    await rename(path, to);
    return to;
  }

  private busyIn(folder: string, record: PlaceRecord, checks: Checks): boolean {
    return checks.open(folder) || checks.busy(folder) || record.copies.some((one) => checks.busy(join(folder, one.dir)));
  }

  /** Whether `path`, inside the repository at `root`, holds nothing but what is made again. */
  private async madeAgain(root: string, path: string): Promise<boolean> {
    try {
      // A broken `.git` must not be answered for by a repository above it.
      if (real(await this.looking.text(root, ["rev-parse", "--show-toplevel"])) !== real(root)) return false;
      const rel = `./${relative(root, path)}`;
      if ((await this.looking.list(root, ["--literal-pathspecs", "ls-files", "-z", "--", rel])).length > 0) return false;
      if (MADE_AGAIN_IF_IGNORED.has(basename(path)) && (await this.looking.run(root, ["check-ignore", "-q", "--", rel], { ok: [0, 1] })).exitCode !== 0) return false;
      const look = [path];
      while (look.length > 0) {
        const dir = look.pop()!;
        for (const entry of await readdir(dir, { withFileTypes: true })) {
          if (entry.name === ".git") return false;
          if (entry.isDirectory()) look.push(join(dir, entry.name));
        }
      }
      return true;
    } catch {
      // What cannot be asked about or looked through stays.
      return false;
    }
  }

  /** Once for each ended run: dependencies and builds inside the folder's repositories. */
  private async trim(spot: Spot, record: PlaceRecord, checks: Checks): Promise<void> {
    if (record.endedAt === null || record.trimmed === record.endedAt || this.now() - record.endedAt < TRIM_AFTER_MS) return;
    const release = await this.take(record.owner, "cleaning", new AbortController().signal, () => undefined);
    try {
      const now = await readRecord(spot);
      const folder = join(spot.dir, spot.name);
      if (now === null || now.endedAt !== record.endedAt || now.startedAt !== record.startedAt || !(await exists(folder)) || this.busyIn(folder, now, checks)) return;
      const look: { dir: string; repo: string | null }[] = [{ dir: folder, repo: null }];
      while (look.length > 0) {
        const { dir, repo } = look.pop()!;
        const entries = await readdir(dir, { withFileTypes: true });
        const root = entries.some((entry) => entry.name === ".git") ? dir : repo;
        for (const entry of entries) {
          // A link is no directory here, so none is removed or gone through.
          if (!entry.isDirectory() || entry.name === ".git") continue;
          const path = join(dir, entry.name);
          if (root !== null && (MADE_AGAIN.has(entry.name) || MADE_AGAIN_IF_IGNORED.has(entry.name))) {
            if (!checks.busy(path) && (await this.madeAgain(root, path))) {
              const gone = await this.aside(path, spot.name);
              if (gone !== null) await rm(gone, { recursive: true, force: true });
              continue;
            }
          }
          if (MADE_AGAIN.has(entry.name) && !(await exists(join(path, ".git")))) continue;
          look.push({ dir: path, repo: root });
        }
      }
      await writeRecord(spot, { ...now, trimmed: record.endedAt });
    } finally {
      release();
    }
  }

  /** What the task is told of a folder that only loose files hold. */
  private async noticeOf(folder: string, record: PlaceRecord): Promise<TeamFolderNotice> {
    const files: TeamFolderNotice["files"] = [];
    for (const name of await readdir(folder)) {
      if (name !== ".DS_Store" && !GETTING.test(name)) files.push({ name, bytes: await sizeOf(join(folder, name), new Set()) });
    }
    files.sort((a, b) => b.bytes - a.bytes);
    const bytes = files.reduce((sum, one) => sum + one.bytes, 0);
    return { agent: record.agent, task: record.id, run: record.run, files: files.slice(0, TEAM_FOLDER_NOTICE_NAMES), count: files.length, bytes };
  }

  /** Its days run from the server's answer, and only from a yes. */
  private async announce(spot: Spot, record: PlaceRecord, since: number | null, tell: Tell): Promise<boolean | null> {
    const stands = await tell(await this.noticeOf(join(spot.dir, spot.name), record));
    if (stands !== true) return stands;
    const release = await this.take(record.owner, "cleaning", new AbortController().signal, () => undefined);
    try {
      const now = await readRecord(spot);
      if (now !== null && now.endedAt === record.endedAt && now.startedAt === record.startedAt) {
        await writeRecord(spot, { ...now, notice: { since, until: this.now() + TEAM_FOLDER_NOTICE_DAYS * DAY } });
      }
      return true;
    } finally {
      release();
    }
  }

  /** Removes it, or answers "loose" where only loose files hold it; with `told`, those go too. */
  private async unlessKept(spot: Spot, record: PlaceRecord, checks: Checks, mark: boolean, told = false): Promise<boolean | "loose"> {
    const release = await this.take(record.owner, "cleaning", new AbortController().signal, () => undefined);
    try {
      const now = await readRecord(spot);
      if (now === null || now.endedAt !== record.endedAt || now.startedAt !== record.startedAt) return false;
      const folder = join(spot.dir, spot.name);
      const held: { why: string; branch: string; loose?: true } | null = !(await exists(folder)) ? null : await this.holdsBack(folder, now, checks).catch((error: unknown) => ({ why: `it could not be looked through: ${said(error)}`, branch: "" }));
      if (held === null || (held.loose === true && told)) {
        await this.discard(spot);
        return true;
      }
      if (mark) await writeRecord(spot, { ...now, kept: { why: held.why, branch: held.branch, at: now.kept?.at ?? this.now() } });
      return held.loose === true ? "loose" : false;
    } finally {
      release();
    }
  }

  /** `answers` by `placeKey`; what the server did not speak of stays. Never throws. */
  async clean(answers: ReadonlyMap<string, TeamPlace>, checks: Checks, tell?: Tell): Promise<void> {
    await this.clones.prune().catch((error: unknown) => this.warn(`the kept clones could not be looked at: ${said(error)}`));
    await this.recover();
    const known = (record: PlaceRecord): TeamPlace | undefined => (this.using.has(record.owner) ? undefined : answers.get(placeKey(record)));
    try {
      let telling = tell;
      for (const { record: listed, ...spot } of await this.records()) {
        try {
          if (this.using.has(listed.owner)) continue;
          // Read before the trim, which touches the folder.
          const touched = (await stat(join(spot.dir, spot.name)).catch(() => null))?.mtimeMs ?? 0;
          // A trim that fails must not keep the whole folder from going.
          await this.trim(spot, listed, checks).catch((error: unknown) => this.warn(`${join(spot.dir, spot.name)}: its builds were not removed: ${said(error)}`));
          const record = await readRecord(spot);
          const place = record === null ? undefined : known(record);
          if (record === null || place === undefined) continue;
          const closed = record.kind === "task" && !place.open && !place.gone;
          if (due(record, place, touched, this.now())) {
            const notice = closed && record.notice?.since === place.since ? record.notice : undefined;
            const held = await this.unlessKept(spot, record, checks, true, notice !== undefined && this.now() >= notice.until);
            if (held === "loose" && closed && notice === undefined && telling !== undefined && (await this.announce(spot, record, place.since, telling)) === null) telling = undefined;
            // Reopened or gone: an earlier notice says nothing any more.
            if (!closed && record.notice !== undefined && held !== true) await this.forgetNotice(spot);
          } else if (record.kept !== undefined || record.notice !== undefined) await writeRecord(spot, { ...record, kept: undefined, notice: undefined });
        } catch (error) {
          this.warn(`${join(spot.dir, spot.name)}: left as it is: ${said(error)}`);
        }
      }
      const root = join(this.home, "work");
      let bytes = await sizeOf(root, new Set());
      for (const { record, ...spot } of bytes > this.quota ? await this.records() : []) {
        if (bytes <= this.quota) break;
        if (known(record) === undefined || record.endedAt === null) continue;
        const size = await sizeOf(join(spot.dir, spot.name), new Set());
        if ((await this.unlessKept(spot, record, checks, false).catch(() => false)) === true) bytes -= size;
      }
    } catch (error) {
      this.warn(`the tasks' folders could not be cleaned: ${said(error)}`);
    }
  }

  private async forgetNotice(spot: Spot): Promise<void> {
    const now = await readRecord(spot);
    if (now !== null) await writeRecord(spot, { ...now, notice: undefined });
  }

  /** What a removal broken off left behind. Never throws. */
  async recover(): Promise<void> {
    await rm(join(this.home, "work", ".trash"), { recursive: true, force: true }).catch((error: unknown) => this.warn(`the removed folders could not be emptied: ${said(error)}`));
  }

  async kept(): Promise<KeptCopy[]> {
    const out: KeptCopy[] = [];
    for (const { record, dir, name } of await this.records().catch(() => [])) {
      if (record.kept === undefined || this.using.has(record.owner)) continue;
      const bytes = await sizeOf(join(dir, name), new Set());
      out.push({ name: `work.${dir.split("/").at(-1)}.${name}`, run: record.run, task: record.label, branch: record.kept.branch, bytes, since: record.kept.at, why: record.kept.why });
    }
    return out;
  }

  /** Removes a held folder with whatever is in it: the owner's own press. */
  async removeKept(name: string, checks: Checks): Promise<"removed" | "not_found" | "in_use"> {
    const parts = NAME.exec(name);
    if (parts === null) return "not_found";
    const spot = { dir: join(await this.root(), parts[1]!), name: parts[2]! };
    const record = await readRecord(spot);
    if (record === null) return "not_found";
    const folder = join(spot.dir, spot.name);
    if (this.using.has(record.owner) || checks.open(folder) || checks.busy(folder) || record.copies.some((one) => checks.busy(join(folder, one.dir)))) return "in_use";
    const release = await this.take(record.owner, "cleaning", new AbortController().signal, () => undefined);
    try {
      await this.discard(spot);
      return "removed";
    } finally {
      release();
    }
  }
}

/** One run's hold of its task's folder, and what it takes into it. */
export class TaskPlace {
  private release: (() => void) | null = null;
  private held: Promise<{ spot: Spot; record: PlaceRecord }> | null = null;
  private record: PlaceRecord | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private readonly jobs = new Map<string, Promise<Got>>();
  private readonly over = new AbortController();
  private since = 0;

  constructor(
    private readonly work: Work,
    private readonly owner: PlaceOwner,
    private readonly given: Given,
  ) {}

  private async claim(signal: AbortSignal, onWait: (by: string | null) => void): Promise<{ spot: Spot; record: PlaceRecord }> {
    this.release = await this.work.take(ownerOf(this.owner), this.given.agentName, signal, onWait);
    try {
      const { record: before, ...spot } = await this.work.spot(this.owner);
      const record = (this.record = await writePlace(spot, this.owner, before, {}, this.work.tools.now()));
      await mkdir(join(spot.dir, spot.name), { recursive: true, mode: 0o700 });
      // The folder is ours alone from here: a lock older than this was left by a git that is gone.
      this.since = Date.now();
      for (const { dir } of record.copies) await clearLocks(join(spot.dir, spot.name, dir, ".git"), this.since);
      return { spot, record };
    } catch (error) {
      this.release();
      throw error;
    }
  }

  /** The folder, made and held till `end`; resolves once an earlier run has let go of it. */
  async folder(signal: AbortSignal = this.over.signal, onWait: (by: string | null) => void = () => undefined): Promise<string> {
    this.held ??= this.claim(signal, onWait);
    const { spot } = await this.held;
    return join(spot.dir, spot.name);
  }

  /** Takes the folder only where an earlier run left one. */
  async resume(signal: AbortSignal): Promise<void> {
    if ((await this.work.spot(this.owner)).record !== null) await this.folder(signal);
  }

  private allowed(url: string): { address: Address; entry: TeamClaimedRepository } {
    const listed = this.given.repositories.flatMap((entry) => {
      const address = readAddress(entry.url, this.work.tools.local);
      return address === null ? [] : [{ address, entry }];
    });
    const name = readAddress(url, this.work.tools.local)?.name ?? url.replace(/\.git$/, "").toLowerCase();
    const found = listed.find((one) => one.address.name === name || one.address.name.toLowerCase().endsWith(`/${name}`));
    if (found !== undefined) return found;
    const list = listed.map((one) => one.address.name).join(", ");
    throw new RepoError(list === "" ? "this run has no repository it may take" : `that is not one of the repositories of this run, which are: ${list}`);
  }

  /** A second call for the same thing joins the first; what it came to is kept until somebody reads it. */
  async get(ask: Ask, waitMs: number): Promise<Got | null> {
    const { address, entry } = this.allowed(ask.url);
    const ref = ask.ref ?? entry.ref ?? null;
    const folders = ask.folders ?? entry.folders ?? null;
    const key = JSON.stringify([address.name, ref, folders, ask.fresh]);
    let job = this.jobs.get(key);
    if (job === undefined) {
      job = this.fetch(address, ref, folders, ask.fresh);
      // Read by whoever asks next, or by nobody.
      job.catch(() => undefined);
      this.jobs.set(key, job);
    }
    const mine = job;
    return new Promise((resolve, reject) => {
      let late = false;
      const timer = setTimeout(() => {
        late = true;
        resolve(null);
      }, waitMs);
      const settled = (): void => {
        clearTimeout(timer);
        if (!late && this.jobs.get(key) === mine) this.jobs.delete(key);
      };
      mine.then(
        (got) => (settled(), resolve(got)),
        (error: unknown) => (settled(), reject(error)),
      );
    });
  }

  /** One change of the record at a time. */
  private noted<T>(work: (record: PlaceRecord) => Promise<T>): Promise<T> {
    const next = this.chain.then(async () => work(this.record!));
    this.chain = next.catch(() => undefined);
    return next;
  }

  private async note(spot: Spot, note: CopyNote): Promise<void> {
    await this.noted(async (record) => {
      const copies = [...record.copies.filter((one) => one.dir !== note.dir), note];
      this.record = await writePlace(spot, this.owner, record, { copies, endedAt: record.endedAt }, record.startedAt);
    });
  }

  /** `<name>`, or `<name>-2` where another repository of that name has it. */
  private dirFor(address: Address): Promise<string> {
    return this.noted(async (record) => {
      const mine = record.copies.find((one) => one.repository === address.name);
      if (mine !== undefined) return mine.dir;
      for (let n = 1; ; n += 1) {
        const dir = n === 1 ? address.dir : `${address.dir}-${n}`;
        if (record.copies.some((one) => one.dir === dir)) continue;
        // Reserved at once: two calls must not pick one name.
        record.copies.push({ dir, repository: address.name, startBranch: null, startOid: "" });
        return dir;
      }
    });
  }

  /** A lock from this run may be the agent's own git at work: waited for, never removed. */
  private async unlocked(path: string): Promise<void> {
    const gitDir = join(path, ".git");
    for (const end = Date.now() + LOCK_WAIT_MS; ; ) {
      const [held] = await clearLocks(gitDir, this.since);
      if (held === undefined) return;
      if (Date.now() >= end) throw new RepoError(`another git is at work in ${path}: let it finish, or remove ${held} where none runs, then ask again`);
      await new Promise((resolve) => setTimeout(resolve, 100));
      this.over.signal.throwIfAborted();
    }
  }

  private async fetch(address: Address, ref: string | null, folders: string[] | null, fresh: boolean): Promise<Got> {
    const signal = this.over.signal;
    const folder = await this.folder();
    const { spot } = await this.held!;
    const { git, clones } = this.work.tools;
    const dir = await this.dirFor(address);
    const path = join(folder, dir);
    const origin = this.given.https(address.url) ?? address.stored;
    const wanted = branchName(this.given.agentName, this.owner.kind === "task" ? String(this.owner.number) : this.owner.kind === "fire" ? this.owner.run.slice(-12) : `${this.owner.kind}-${this.owner.number}`);
    try {
      return await clones.use(this.owner.workspace, address, { env: this.given.env(), signal }, async (kept) => {
        const start = await startOf(git, kept.path, ref);
        const note: CopyNote = { dir, repository: address.name, startBranch: start.branch, startOid: start.oid };
        const { partial, env } = kept;
        if (partial) {
          // Before any copy: the kept clone gets what it will check out, so no other copy downloads it again.
          const theirs = await git.commitOf(kept.path, `refs/heads/${wanted}`);
          await fill(git, { dir: kept.path, remote: "origin", url: address.url, env, signal }, theirs === null ? [start.oid] : [start.oid, theirs], folders);
        }
        let taken: Taken;
        const ours = this.record!.copies.some((one) => one.dir === dir && one.startOid !== "");
        if (await exists(join(path, ".git"))) {
          // A repository the agent made under that name is not a copy of ours.
          if (!ours) throw new RepoError(`${path} is taken by something else: move it away, then ask again`);
          await this.unlocked(path);
          taken = await takeAgain(git, { kept: kept.path, dir: path, origin, wanted, start, folders, stale: kept.stale !== null, fresh, partial, env, signal });
          if (taken.from !== "as it was") await this.note(spot, note);
        } else {
          if ((await exists(path)) && !(await empty(path))) throw new RepoError(`${path} is taken by something else: move it away, then ask again`);
          for (const name of await readdir(folder)) if (name.startsWith(`.getting-${dir}-`)) await rm(join(folder, name), { recursive: true, force: true });
          const next = join(folder, `.getting-${dir}-${randomUUID().slice(0, 8)}`);
          try {
            taken = await makeCheckout(git, { kept: kept.path, dir: next, origin, wanted, start, folders, partial, env, signal });
            // Before it is in place: whoever comes after a daemon that died knows whose it is.
            await this.note(spot, note);
            await rm(path, { recursive: true, force: true });
            await rename(next, path);
          } finally {
            await rm(next, { recursive: true, force: true });
          }
        }
        const at = kept.stale === null || kept.stale.at === 0 ? "" : `, fetched ${new Date(kept.stale.at).toISOString()}`;
        return {
          path,
          repository: address.name,
          branch: taken.branch,
          from: taken.from,
          ...(kept.stale === null ? {} : { old: `the server could not be asked (${kept.stale.why}), so this is what the machine last had${at}` }),
          ...(taken.kept.length === 0 ? {} : { kept: taken.kept }),
        };
      });
    } catch (error) {
      if (error instanceof RepoError || signal.aborted) throw error;
      if (error instanceof NetError) throw new RepoError(this.given.hide(`could not get ${address.name}: ${error.why}${error.detail === "" ? "" : ` (${error.detail})`}`));
      throw new RepoError(this.given.hide(`could not get ${address.name}: ${said(error)}`));
    }
  }

  private async copies(): Promise<{ path: string; note: CopyNote }[]> {
    if (this.held === null) return [];
    const folder = await this.folder();
    const out: { path: string; note: CopyNote }[] = [];
    for (const note of this.record?.copies ?? []) {
      if (note.startOid !== "" && (await exists(join(folder, note.dir, ".git")))) out.push({ path: join(folder, note.dir), note });
    }
    return out;
  }

  /** What stands in the folder. Never throws; a copy that cannot be read is left out. */
  async report(): Promise<TeamRunRepository[]> {
    const out: TeamRunRepository[] = [];
    for (const { path, note } of await this.copies().catch(() => [])) {
      const read = await standing(this.work.tools.looking, path, { branch: note.startBranch, oid: note.startOid }).catch(() => null);
      if (read !== null) out.push({ repository: note.repository, ...read });
    }
    return out.slice(0, TEAM_RUN_REPOSITORIES_MAX);
  }

  private named(one: TeamClaimedRepository): string {
    const line = (text: string): string => text.replace(/\s+/g, " ");
    const url = readAddress(one.url, this.work.tools.local)?.stored ?? `${one.url} (an address this machine does not fetch)`;
    const more = [
      one.ref === undefined ? "" : `from ${one.ref}`,
      one.defaultBranch === undefined ? "" : `default branch ${one.defaultBranch}`,
      one.folders === undefined || one.folders.length === 0 ? "" : `only ${line(one.folders.join(", "))}`,
    ].filter((part) => part !== "");
    return `- ${url}${more.length === 0 ? "" : ` (${more.join("; ")})`}${one.about === undefined ? "" : `: ${line(one.about)}`}`;
  }

  /** What the agent is told before the server's words; `own` says the run works in the task's folder. */
  async told(own: boolean, cwd: string): Promise<string> {
    const folder = this.held === null ? null : await this.folder();
    const listed = this.given.repositories.filter((one) => one.told === true);
    const lines = own
      ? [await this.ownWords()]
      : [`Your working folder is ${cwd}, which is not this task's own folder.`];
    if (listed.length > 0) {
      lines.push("Repositories you may take with team_repo_get, which puts a copy of one into this task's own folder, on a branch of its own:");
      for (const one of listed) lines.push(this.named(one));
      lines.push("Nothing is pushed for you: commit, push and open a pull request when you are asked to.");
    }
    const standingNow = await this.copies().catch(() => []);
    if (standingNow.length > 0) {
      lines.push(`Copies already in ${folder}, to go on with rather than take anew:`);
      for (const { path, note } of standingNow) {
        const read = await standing(this.work.tools.looking, path, { branch: note.startBranch, oid: note.startOid }).catch(() => null);
        const state = read === null ? "" : `: branch ${read.branch ?? "none"}, ${read.commits} commits, ${read.pushed ? "pushed" : "not pushed"}${read.uncommitted ? ", uncommitted changes" : ""}`;
        lines.push(`- ${note.dir} (${note.repository})${state}`);
      }
    }
    return lines.join("\n");
  }

  /** Measured wording: a word more makes agents save files nobody asked for. */
  private async ownWords(): Promise<string> {
    const { kind } = this.owner;
    if (kind === "fire") return "Your working folder is this task's own folder: it stays between runs, with everything left in it.";
    if (kind !== "task") return `Your working folder is this ${kind === "doc" ? "document" : "chat"}'s own folder: it stays between runs.`;
    const kept = await this.work.keptFolder();
    const first = "Your working folder is this task's own folder: it stays between runs and is removed after the task is closed.";
    return kept === null ? first : `${first} Only where the files themselves are what the person asked for and are over 100 MB, put them in ${kept}.`;
  }

  /** Whatever is being got is called off, and waited for. */
  async stop(): Promise<void> {
    this.over.abort();
    await Promise.allSettled([...this.jobs.values()]);
    await this.chain;
  }

  /** Writes when the run ended and lets the folder go. Never throws. */
  async end(): Promise<void> {
    await this.stop();
    const held = await this.held?.catch(() => null);
    if (held === null || held === undefined) return;
    try {
      const record = this.record!;
      this.record = await writePlace(held.spot, this.owner, record, { endedAt: this.work.tools.now() }, record.startedAt);
    } catch (error) {
      this.work.warn(`${join(held.spot.dir, held.spot.name)}: its end was not written: ${said(error)}`);
    } finally {
      this.release?.();
      this.held = null;
    }
  }
}
