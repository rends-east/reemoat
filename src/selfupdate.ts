import { execFile } from "node:child_process";
import { accessSync, constants, existsSync, mkdirSync, readFileSync, realpathSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join, resolve as absolute } from "node:path";

import type { TeamSelfUpdate, TeamSelfUpdateState } from "@reemoat/protocol";

import { SCHEMA_VERSION } from "./store/sqlite.js";

const LOOK_MS = 60_000;
const BUSY_LOOK_MS = 5_000;
/** How long a launched helper has to take the lock before claiming starts again. */
const START_MS = 120_000;
const HELD_MAX_MS = 30 * 60_000;
const MISSING_MS = 6 * 60 * 60_000;
const UNREACHABLE_MS = 10 * 60_000;
const GIT_MS = 60_000;
const INSTALL_MS = 10 * 60_000;
const LEFT = "the checkout is left half changed and could not be put back; Try again puts it back first";
const OFF: ReadonlySet<string> = new Set(["off", "0", "false", "no", "never"]);
const VERSION = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/;

export interface SelfUpdateView extends TeamSelfUpdate {
  version: string;
  enabled: boolean;
  /** Off by daemon.env, so no switch turns it on. */
  locked: boolean;
}

export interface SelfUpdateOptions {
  /** The checkout this daemon runs from. */
  root: string;
  dir: string;
  version: string;
  /** The database file a newer release may stamp; null where there is none. */
  db?: string | null;
  /** What /health answers on; 0 is a port nothing can ask. */
  port: () => number;
  env: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  pid?: number;
  ppid?: number;
  /** What is being worked on now, or null. */
  busy: () => string | null;
  /** While true nothing new is claimed. */
  hold: (held: boolean) => void;
  log: (line: string) => void;
  lookMs?: number;
  startMs?: number;
  now?: () => number;
}

export const newerVersion = (a: string, b: string): boolean => {
  const [x, y] = [VERSION.exec(a), VERSION.exec(b)];
  if (x === null || y === null) return false;
  for (let at = 1; at <= 3; at += 1) if (Number(x[at]) !== Number(y[at])) return Number(x[at]) > Number(y[at]);
  return false;
};

const read = (path: string): string | null => {
  try {
    return readFileSync(path, "utf8").trim();
  } catch {
    // Absent is the ordinary case.
    return null;
  }
};

const xml = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export class SelfUpdate {
  private wanted: string | null = null;
  private state: TeamSelfUpdateState = "current";
  private reason = "";
  private heldSince: number | null = null;
  private supervised = false;
  /** Once per start, and again on Try again. */
  private mendTried = false;
  private missing: { version: string; until: number; why: string } | null = null;
  private timer: NodeJS.Timeout | null = null;
  private looking: Promise<void> | null = null;
  private closed = false;
  private readonly listeners = new Set<() => void>();
  private told = "";

  private constructor(private readonly options: SelfUpdateOptions) {
    mkdirSync(options.dir, { recursive: true, mode: 0o700 });
    // Before anything is claimed: a helper still watching this daemon may yet restart it.
    if (this.helperAlive()) this.hold(true);
    this.again();
    if (existsSync(this.file("broken"))) void this.look();
  }

  static start(options: SelfUpdateOptions): SelfUpdate {
    return new SelfUpdate(options);
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** What the team server's welcome named; anything but three numbers is nothing. */
  serverSays(version: string | undefined): void {
    if (version === undefined || !VERSION.test(version)) return;
    this.wanted = version;
    void this.look();
  }

  view(): SelfUpdateView {
    const locked = OFF.has((this.options.env["REEMOAT_SELF_UPDATE"] ?? "").trim().toLowerCase());
    const enabled = !locked && !existsSync(this.file("off"));
    return { state: this.state, reason: this.reason, wanted: this.wanted, version: this.options.version, enabled, locked };
  }

  async setEnabled(on: boolean): Promise<SelfUpdateView> {
    if (on) rmSync(this.file("off"), { force: true });
    else writeFileSync(this.file("off"), "");
    await this.look();
    return this.view();
  }

  /** "Update now" and "Try again": what was set aside is looked at again, and busy work is still waited for. */
  async retry(): Promise<SelfUpdateView> {
    rmSync(this.file("failed"), { force: true });
    this.missing = null;
    this.mendTried = false;
    await this.look();
    return this.view();
  }

  look(): Promise<void> {
    this.looking ??= this.decide()
      .catch((error: unknown) => {
        this.hold(false);
        this.set("waiting", `could not look: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
      })
      .finally(() => {
        this.looking = null;
        this.announce();
        this.again();
      });
    return this.looking;
  }

  close(): void {
    this.closed = true;
    if (this.timer !== null) clearTimeout(this.timer);
  }

  private again(): void {
    if (this.closed) return;
    if (this.timer !== null) clearTimeout(this.timer);
    const usual = this.options.lookMs ?? LOOK_MS;
    this.timer = setTimeout(() => void this.look(), this.heldSince === null ? usual : Math.min(usual, BUSY_LOOK_MS));
    this.timer.unref();
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  private file(name: string): string {
    return join(this.options.dir, name);
  }

  private set(state: TeamSelfUpdateState, reason = ""): void {
    this.state = state;
    this.reason = reason.slice(0, 200);
  }

  private announce(): void {
    const now = JSON.stringify(this.view());
    if (now === this.told) return;
    this.told = now;
    for (const listener of this.listeners) listener();
  }

  private hold(held: boolean): void {
    if (held === (this.heldSince !== null)) return;
    this.heldSince = held ? this.now() : null;
    this.options.hold(held);
  }

  private helperAlive(): boolean {
    const lock = this.file("lock");
    const pid = Number(read(join(lock, "pid")) ?? "");
    if (Number.isInteger(pid) && pid > 1) {
      try {
        process.kill(pid, 0);
        return true;
      } catch (error) {
        return (error as NodeJS.ErrnoException).code === "EPERM";
      }
    }
    try {
      return Date.now() - statSync(lock).mtimeMs < START_MS;
    } catch {
      // No lock at all.
      return false;
    }
  }

  /** Says how the last update ended, once; true while one is still on its way. */
  private settle(): boolean {
    const alive = this.helperAlive();
    const result = read(this.file("result"));
    const started = read(this.file("started"))?.split(" ") ?? null;
    if (result !== null) {
      const [outcome, version, ...why] = result.split(" ");
      this.options.log(outcome === "ok" ? `self-update: now ${version}` : `self-update: ${version} failed: ${why.join(" ")}`);
      rmSync(this.file("result"), { force: true });
      rmSync(this.file("started"), { force: true });
      return alive;
    }
    if (alive) return true;
    if (started === null) return false;
    const [version = "", , at = "0"] = started;
    if (!newerVersion(version, this.options.version)) {
      this.options.log(`self-update: now ${this.options.version}`);
      rmSync(this.file("started"), { force: true });
      return false;
    }
    if (this.now() - Number(at) < (this.options.startMs ?? START_MS) && !existsSync(this.file("ran"))) return true;
    const why = existsSync(this.file("ran")) ? "the update helper stopped before it finished" : "the update helper did not start";
    writeFileSync(this.file("failed"), `${version} ${why}\n`);
    this.options.log(`self-update: ${version} failed: ${why}`);
    rmSync(this.file("started"), { force: true });
    return false;
  }

  private async decide(): Promise<void> {
    if (this.settle()) {
      if (this.heldSince === null) this.hold(true);
      else if (this.now() - this.heldSince > HELD_MAX_MS) this.options.hold(false);
      return this.set("updating");
    }
    const stop = (state: TeamSelfUpdateState, reason = ""): void => {
      this.hold(false);
      this.set(state, reason);
    };
    if (existsSync(this.file("broken")) && !(await this.mend())) return stop("failed", LEFT);
    const wanted = this.wanted;
    const newer = wanted !== null && newerVersion(wanted, this.options.version);
    if (!this.view().enabled) return stop("off");
    if (wanted === null) return stop("current");
    if (!this.supervised) this.supervised = await this.runByService();
    if (!this.supervised) return stop("unsupported", "it was not started by the service manager that deploy/install.sh sets up");
    if (!newer) return stop("current");
    const [failed = "", ...why] = read(this.file("failed"))?.split(" ") ?? [];
    if (failed !== "" && !newerVersion(wanted, failed)) return stop("failed", why.join(" "));
    if (this.options.port() === 0) return stop("unsupported", "it listens on no fixed port, so its health cannot be asked");
    const unfit = await this.unfit();
    if (unfit !== null) return stop("unsupported", unfit);
    const tools = this.toolPath();
    if (tools === null) return stop("unsupported", "node, git or pnpm is not on the service's PATH");
    if (this.missing?.version === wanted && this.now() < this.missing.until) return stop("waiting", this.missing.why);
    const waiting = this.options.busy();
    if (waiting !== null) return stop("waiting", waiting);
    this.hold(true);
    const sha = await this.tag(wanted);
    if (sha === null) return stop("waiting", this.missing?.why ?? "");
    const late = this.options.busy();
    if (late !== null) return stop("waiting", late);
    if (this.closed || !this.view().enabled) return stop("off");
    const old = await this.git("rev-parse", "HEAD");
    this.options.log(`self-update: nothing is running here, so ${this.options.version} is updated to ${wanted}`);
    rmSync(this.file("ran"), { force: true });
    writeFileSync(this.file("started"), `${wanted} ${old} ${this.now()}\n`);
    try {
      const db = this.options.db ?? null;
      await this.launch(tools, [this.options.dir, wanted, sha, old, db === null ? "" : absolute(db)]);
    } catch (error) {
      rmSync(this.file("started"), { force: true });
      writeFileSync(this.file("failed"), `${wanted} the update helper could not be launched\n`);
      this.options.log(`self-update: ${wanted} failed: the update helper could not be launched (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`);
      return stop("failed", "the update helper could not be launched");
    }
    this.options.log(`self-update: started the update to ${wanted}`);
    this.set("updating");
  }

  private run(command: string, args: string[], env: NodeJS.ProcessEnv = this.options.env, cwd?: string, timeout = GIT_MS): Promise<string> {
    return new Promise((resolve, reject) => {
      execFile(command, args, { env: { ...env, GIT_TERMINAL_PROMPT: "0" }, cwd, timeout }, (error, stdout) => (error === null ? resolve(stdout.trim()) : reject(error)));
    });
  }

  /** True once no half-made checkout is left to undo. */
  private async mend(): Promise<boolean> {
    if (this.mendTried) return false;
    this.mendTried = true;
    try {
      await this.putBack();
    } catch (error) {
      this.options.log(`self-update: ${LEFT} (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`);
      return false;
    }
    rmSync(this.file("broken"), { force: true });
    this.mendTried = false;
    const failed = read(this.file("failed"))?.split(" ")[0];
    if (failed !== undefined) writeFileSync(this.file("failed"), `${failed} the checkout stopped halfway, so it was put back\n`);
    return true;
  }

  /** The helper's put_back, for a daemon that finds what a helper left. */
  private async putBack(): Promise<void> {
    const { root, env } = this.options;
    const [before = "", commit = ""] = read(this.file("broken"))?.split(" ") ?? [];
    const head = await this.git("rev-parse", "HEAD");
    // Whole again, or moved by hand: not this update's to undo.
    if ((head !== before && head !== commit) || (await this.git("status", "--porcelain")) === "") return;
    if (head !== before) {
      // Going back under a newer database needs this daemon stopped and the copy put in: a hand's work.
      const takes = /SCHEMA_VERSION = (\d+);/.exec(await this.git("show", `${before}:src/store/sqlite.ts`))?.[1];
      if (Number(takes) < SCHEMA_VERSION) throw new Error("the database is newer than the version before reads");
    }
    const kept = new Set(read(this.file("kept"))?.split("\n") ?? []);
    const added = await this.git("diff", "--no-renames", "--name-only", "-z", "--diff-filter=A", before, commit);
    for (const path of added.split("\0")) {
      if (path === "" || kept.has(path) || (await this.git("--literal-pathspecs", "ls-files", "--others", "--", path)) === "") continue;
      rmSync(join(root, path), { force: true });
      try {
        for (let dir = dirname(path); dir !== "."; dir = dirname(dir)) rmdirSync(join(root, dir));
      } catch {
        // Not empty, so it stays.
      }
    }
    await this.git("reset", "--quiet", "--hard", before);
    if (head !== before) await this.run("pnpm", ["install", "--frozen-lockfile"], { ...env, PATH: this.toolPath() ?? env["PATH"] }, root, INSTALL_MS);
    this.options.log("self-update: the checkout was left half changed and has been put back");
  }

  private git(...args: string[]): Promise<string> {
    return this.run("git", ["-C", this.options.root, ...args]);
  }

  private get launchd(): boolean {
    return (this.options.platform ?? process.platform) === "darwin";
  }

  private uid(): number {
    return process.getuid?.() ?? 0;
  }

  /** The manager's own pid for the service is this process or its parent (the tsx that the wrapper execs). */
  private async runByService(): Promise<boolean> {
    try {
      const said = this.launchd
        ? (/^\s*pid = (\d+)/m.exec(await this.run("launchctl", ["print", `gui/${this.uid()}/com.reemoat.daemon`]))?.[1] ?? "")
        : await this.run("systemctl", ["--user", "show", "-p", "MainPID", "--value", "reemoat-daemon.service"]);
      const pid = Number(said);
      return pid > 1 && (pid === (this.options.pid ?? process.pid) || pid === (this.options.ppid ?? process.ppid));
    } catch {
      // No such service, or no service manager.
      return false;
    }
  }

  /** Why this checkout is not one to move, or null. */
  private async unfit(): Promise<string | null> {
    try {
      if (realpathSync(await this.git("rev-parse", "--show-toplevel")) !== realpathSync(this.options.root)) return "it does not run from a git checkout of its own";
      if ((await this.git("status", "--porcelain")) !== "") return "the checkout has uncommitted changes";
      if ((await this.git("rev-list", "--count", "HEAD", "--not", "--remotes=origin")) === "0") return null;
      const head = await this.git("rev-parse", "HEAD");
      const tags = await this.git("ls-remote", "--tags", "origin");
      return tags.split("\n").some((line) => line.startsWith(`${head}\t`)) ? null : "the checkout has commits that origin does not";
    } catch {
      return "the checkout or its origin could not be read";
    }
  }

  /** The commit origin's tag names, fetched; null, and noted for later, where it cannot be used. */
  private async tag(wanted: string): Promise<string | null> {
    const ref = `refs/tags/v${wanted}`;
    const later = (ms: number, why: string): null => {
      this.missing = { version: wanted, until: this.now() + ms, why };
      return null;
    };
    try {
      const lines = (await this.git("ls-remote", "origin", ref, `${ref}^{}`)).split("\n").filter((line) => line !== "");
      const line = lines.find((one) => one.endsWith("^{}")) ?? lines[0];
      if (line === undefined) return later(MISSING_MS, `origin has no tag v${wanted} yet`);
      const sha = line.split("\t")[0] ?? "";
      await this.git("fetch", "--quiet", "--no-tags", "origin", ref);
      if ((await this.git("rev-parse", "FETCH_HEAD^{commit}")) !== sha) return later(UNREACHABLE_MS, `the tag v${wanted} moved while it was read`);
      const source = await this.git("show", `${sha}:src/version.ts`);
      return source.includes(`DAEMON_VERSION = "${wanted}"`) ? sha : later(MISSING_MS, `the tag v${wanted} does not carry that version`);
    } catch {
      return later(UNREACHABLE_MS, "origin cannot be reached");
    }
  }

  /** The PATH the helper runs deploy.sh with: the service's, with pnpm's usual homes behind it. */
  private toolPath(): string | null {
    const { env } = this.options;
    const home = env["HOME"] ?? "";
    const dirs = (env["PATH"] ?? "").split(delimiter).filter((dir) => dir !== "");
    const has = (dir: string, name: string): boolean => {
      try {
        accessSync(join(dir, name), constants.X_OK);
        return true;
      } catch {
        // Not there, or not runnable.
        return false;
      }
    };
    const found = (name: string): boolean => dirs.some((dir) => has(dir, name));
    if (!found("pnpm")) {
      const extra = [env["PNPM_HOME"] ?? "", join(home, "Library/pnpm"), join(home, ".local/share/pnpm")].find((dir) => dir !== "" && has(dir, "pnpm"));
      if (extra !== undefined) dirs.push(extra);
    }
    return ["node", "git", "pnpm"].every(found) ? dirs.join(delimiter) : null;
  }

  /** As a job of its own: the service's stop takes its whole cgroup or process group, and must not take the helper. */
  private async launch(path: string, args: string[]): Promise<void> {
    const { env, root, dir } = this.options;
    const passed: Record<string, string> = { PATH: path };
    for (const name of ["HOME", "REEMOAT_ENV_FILE", "XDG_CONFIG_HOME", "XDG_RUNTIME_DIR", "REEMOAT_DEPLOY_REQUIRE_SIGNATURE", "REEMOAT_SELF_UPDATE_HEALTH_S"]) {
      const value = env[name];
      if (value !== undefined) passed[name] = value;
    }
    const command = ["/bin/sh", join(root, "deploy", "selfupdate.sh"), ...args];
    if (!this.launchd) {
      const setenv = Object.entries(passed).map(([name, value]) => `--setenv=${name}=${value}`);
      await this.run("systemd-run", ["--user", "--collect", "--quiet", "--unit=reemoat-update", ...setenv, ...command]);
      return;
    }
    const logs = join(env["HOME"] ?? "", "Library/Logs/reemoat");
    mkdirSync(logs, { recursive: true });
    const plist = join(dir, "job.plist");
    const strings = (list: string[]): string => list.map((one) => `<string>${xml(one)}</string>`).join("");
    const variables = Object.entries(passed).map(([name, value]) => `<key>${name}</key><string>${xml(value)}</string>`).join("");
    const out = `<string>${xml(join(logs, "daemon.log"))}</string>`;
    writeFileSync(
      plist,
      `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>Label</key><string>com.reemoat.update</string><key>ProgramArguments</key><array>${strings(command)}</array>` +
        `<key>EnvironmentVariables</key><dict>${variables}</dict><key>RunAtLoad</key><true/><key>StandardOutPath</key>${out}<key>StandardErrorPath</key>${out}</dict></plist>\n`,
    );
    // The last update's job stays loaded after it exits.
    await this.run("launchctl", ["bootout", `gui/${this.uid()}/com.reemoat.update`]).catch(() => "");
    await this.run("launchctl", ["bootstrap", `gui/${this.uid()}`, plist]);
  }
}
