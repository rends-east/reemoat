import { randomUUID } from "node:crypto";
import type { ChildProcess } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { basename, join, relative, resolve, sep } from "node:path";

import {
  TEAM_LAUNCH_DETAIL_MAX_CHARS,
  TEAM_LAUNCH_ERROR_MAX_CHARS,
  TEAM_LAUNCH_EXCERPT_MAX_CHARS,
  TEAM_LAUNCH_LABEL_MAX_CHARS,
  TEAM_LAUNCH_LOG_MAX_CHARS,
  TEAM_LAUNCH_NAME_MAX_CHARS,
  TEAM_LAUNCH_URL_MAX_CHARS,
  TEAM_LAUNCHES_MAX,
  type TeamDeclaredLaunch,
  type TeamLaunch,
  type TeamLaunchState,
  type TeamMachineMessage,
  type TeamServerMessage,
} from "@reemoat/protocol";

import { agentEnv } from "../../acp/agents.js";
import { Mask } from "../../mask.js";
import { groupAlive } from "../../procgroup.js";
import { startedAt, startedAtSync } from "../ext.js";
import { storable } from "../events.js";
import { inside, PORT_VAR, readDeclared, withPort, type Declared } from "./declared.js";
import { lookFor, type Look } from "./look.js";
import { freePorts, PORTS, shell, signalGroup, tail, trim } from "./processes.js";

const NAME_VAR = "REEMOAT_ENVIRONMENT";
const LOOK_MS = 30_000;
const WATCH_MS = 1_000;
const READY_MS = 10 * 60_000;
const ASK_MS = 2_000;
const STOP_COMMAND_MS = 60_000;
const TERM_MS = 10_000;
const KEPT_MS = 7 * 24 * 60 * 60_000;
const PER_MACHINE = 20;
const PER_TASK = 5;
const LOG_LINES = 500;
const DECLARING_MAX = 100;
const SECRET_NAME = /TOKEN|KEY|SECRET|PASSW|CREDENTIAL|AUTH/i;

export class LaunchError extends Error {
  constructor(
    message: string,
    readonly code?: "launch_changed",
  ) {
    super(message);
  }
}

/** A task's run on this machine, as the finder and the tools need it. */
export interface LaunchRun {
  runId: string;
  /** "<workspace>/<task id>". */
  task: string;
  /** The folder the run works in: its copy, or the person's own. */
  root: string;
  inPlace: boolean;
  agentPid: number | null;
  harness: string;
  /** Takes the run's secrets out of what is told. */
  mask: Mask | null;
}

interface RunRecord {
  runId: string;
  task: string;
  root: string;
  inPlace: boolean;
  at: number;
  declared: TeamDeclaredLaunch[];
}

interface Entry {
  key: string;
  runId: string;
  task: string;
  source: "config" | "detected";
  repo: string;
  /** Where its commands run. */
  dir: string;
  name: string;
  label: string;
  url: string;
  ready: string;
  /** The command it was started with; absent on one written down before it was kept. */
  start?: string;
  stop: string;
  state: TeamLaunchState;
  detail: string;
  excerpt: string;
  port: number | null;
  startedAt: number;
  expiresAt: number | null;
  endedAt: number | null;
  /** The shell and its group, and when that process began; null for a found server. */
  pid: number | null;
  began: string | null;
}

export interface LaunchView {
  name: string;
  repo: string;
  state: TeamLaunchState;
  url: string;
  port: number | null;
  detail: string;
  excerpt: string;
  log: string | null;
}

export interface LaunchesOptions {
  /** Under the daemon's home: what is written down, and the logs. */
  dir: string;
  look?: Look;
  now?: () => number;
  range?: readonly [number, number];
  platform?: NodeJS.Platform;
  /** Values to take out of whatever is told: the agents' stored credentials. */
  secrets?: () => string[];
  env?: () => NodeJS.ProcessEnv;
  warn?: (detail: string) => void;
}

type Command = Extract<TeamServerMessage, { type: "launch_command" }>;
type Result = Extract<TeamMachineMessage, { type: "launch_result" }>;

const cut = (text: string, max: number): string => storable(text.slice(0, max));
const live = (entry: Entry): boolean => entry.state === "starting" || entry.state === "running";
const delay = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

export class Launches {
  private readonly runs = new Map<string, RunRecord>();
  private readonly alive = new Map<string, LaunchRun & { real: string }>();
  private readonly entries = new Map<string, Entry>();
  private readonly children = new Map<string, ChildProcess>();
  /** Entries whose `began` `ps` has yet to say. */
  private readonly reading = new Map<string, Promise<void>>();
  private readonly starting = new Map<string, Promise<Entry>>();
  private readonly stopping = new Map<string, Promise<void>>();
  /** Found once and not yet told, and how often a told one was missed. */
  private seen = new Set<string>();
  private readonly missed = new Map<string, number>();
  private readonly listeners = new Set<() => void>();
  private results: Result[] = [];
  private told = "";
  private messages = 0;
  private readonly untold = new Set<string>();
  private looking = false;
  private beats = 0;
  private closed = false;
  private readonly finder: NodeJS.Timeout;
  private readonly watcher: NodeJS.Timeout;
  private readonly now: () => number;
  private readonly look: Look;

  private constructor(
    private readonly options: LaunchesOptions & { dir: string },
    look: Look,
  ) {
    this.look = look;
    this.now = options.now ?? Date.now;
    this.finder = setInterval(() => void this.tick().catch((error: unknown) => this.warn(`looking for servers: ${String(error)}`)), LOOK_MS);
    this.watcher = setInterval(() => void this.watch().catch((error: unknown) => this.warn(`watching launches: ${String(error)}`)), WATCH_MS);
    this.finder.unref();
    this.watcher.unref();
  }

  /** Null where this system's processes are not read: nothing is told and nothing is offered. */
  static open(options: LaunchesOptions): Launches | null {
    const platform = options.platform ?? process.platform;
    const look = options.look ?? lookFor(platform);
    if (look === null || (platform !== "darwin" && platform !== "linux")) return null;
    const dir = resolve(options.dir);
    mkdirSync(join(dir, "logs"), { recursive: true, mode: 0o700 });
    const launches = new Launches({ ...options, dir }, look);
    launches.load();
    return launches;
  }

  /** Resolves once what was spawned before is written down. */
  close(): Promise<void> {
    this.closed = true;
    clearInterval(this.finder);
    clearInterval(this.watcher);
    return Promise.allSettled([...this.reading.values()]).then(() => undefined);
  }

  get launching(): boolean {
    return this.starting.size > 0 || [...this.entries.values()].some((one) => one.state === "starting");
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Whether a copy of a repository is to stay: something runs from it, or it is the last of its task to declare a launch. */
  holds(folder: string): boolean {
    const held = (path: string): boolean => inside(path, folder) || inside(path, this.realOf(folder));
    if ([...this.entries.values()].some((one) => one.source === "config" && live(one) && held(one.dir))) return true;
    const last = new Map<string, RunRecord>();
    for (const one of this.runs.values()) if ((last.get(one.task)?.at ?? -1) <= one.at) last.set(one.task, one);
    return [...last.values()].some((one) => one.declared.length > 0 && this.now() - one.at < KEPT_MS && held(one.root));
  }

  private readonly reals = new Map<string, string>();
  private realOf(path: string): string {
    return this.reals.get(path) ?? path;
  }

  async runStarted(run: LaunchRun): Promise<void> {
    const real = await realpath(run.root).catch(() => run.root);
    this.reals.set(run.root, real);
    this.alive.set(run.runId, { ...run, real });
    this.runs.set(run.runId, { runId: run.runId, task: run.task, root: real, inPlace: run.inPlace, at: this.now(), declared: this.runs.get(run.runId)?.declared ?? [] });
    this.save();
  }

  /** Before the run's folder is left: what it declares is read for the last time, and what was found in it ends. */
  async runEnding(runId: string): Promise<void> {
    if (!this.alive.has(runId)) return;
    await this.readRun(runId);
    this.alive.delete(runId);
    for (const entry of this.entries.values()) {
      if (entry.source === "detected" && entry.runId === runId && live(entry)) this.end(entry, "stopped", "the run ended");
    }
    this.save();
    this.changed();
  }

  private async readRun(runId: string): Promise<void> {
    const record = this.runs.get(runId);
    if (record === undefined) return;
    const found = await readDeclared(record.root);
    const mask = this.mask(this.alive.get(runId)?.mask ?? null);
    const items = found.entries.slice(0, TEAM_LAUNCHES_MAX).map((one) => ({ repo: one.repo, name: one.name, label: cut(mask(one.label), TEAM_LAUNCH_LABEL_MAX_CHARS), start: storable(mask(one.start)), ...(one.stop === "" ? {} : { stop: storable(mask(one.stop)) }) }));
    const others = [...this.runs.values()].filter((one) => one.task === record.task && one !== record);
    // A task that never declared anything has nothing to take back.
    if (items.length === 0 && record.declared.length === 0 && !others.some((one) => one.declared.length > 0)) return;
    const earlier = [record, ...others].sort((a, b) => b.at - a.at).find((one) => one.declared.length > 0);
    if (JSON.stringify(items) === JSON.stringify(record.declared) && earlier === record) return;
    record.declared = items;
    this.untold.add(runId);
    this.save();
    this.changed();
  }

  /** What is to be told since the last asking. */
  outbox(): TeamMachineMessage[] {
    const out: TeamMachineMessage[] = [];
    const items = this.items();
    const text = JSON.stringify(items);
    if (text !== this.told) {
      this.told = text;
      out.push({ type: "launches", id: `l${++this.messages}`, items });
    }
    for (const runId of this.untold) {
      const record = this.runs.get(runId);
      if (record !== undefined) out.push({ type: "declared", id: `l${++this.messages}`, runId, items: record.declared });
    }
    this.untold.clear();
    out.push(...this.results);
    this.results = [];
    return out;
  }

  /** A new link: the server is told everything again. */
  resay(): void {
    this.told = "";
    const last = new Map<string, RunRecord>();
    for (const one of [...this.runs.values()].sort((a, b) => a.at - b.at)) if (one.declared.length > 0) last.set(one.task, one);
    for (const one of [...last.values()].slice(-DECLARING_MAX)) this.untold.add(one.runId);
  }

  items(): TeamLaunch[] {
    const order = [...this.entries.values()].sort((a, b) => Number(live(b)) - Number(live(a)) || (b.endedAt ?? b.startedAt) - (a.endedAt ?? a.startedAt));
    return order.slice(0, TEAM_LAUNCHES_MAX).map((one) => {
      const mask = this.mask(this.alive.get(one.runId)?.mask ?? null);
      return {
        key: one.key,
        runId: one.runId,
        source: one.source,
        kind: "server",
        repo: one.repo,
        name: cut(one.name, TEAM_LAUNCH_NAME_MAX_CHARS),
        label: cut(mask(one.label), TEAM_LAUNCH_LABEL_MAX_CHARS),
        url: cut(mask(one.url), TEAM_LAUNCH_URL_MAX_CHARS),
        port: one.port,
        state: one.state,
        detail: cut(mask(one.detail), TEAM_LAUNCH_DETAIL_MAX_CHARS),
        startedAt: one.startedAt,
        expiresAt: one.expiresAt,
        endedAt: one.endedAt,
        excerpt: cut(mask(one.excerpt), TEAM_LAUNCH_EXCERPT_MAX_CHARS),
      };
    });
  }

  private mask(run: Mask | null): (text: string) => string {
    const env = Object.entries(this.environment()).flatMap(([name, value]) => (SECRET_NAME.test(name) && value !== undefined ? [value] : []));
    const known = Mask.of(null, [...(this.options.secrets?.() ?? []), ...env]);
    return (text) => {
      const own = run === null ? text : run.text(text);
      return known === null ? own : known.text(own);
    };
  }

  private environment(): NodeJS.ProcessEnv {
    return (this.options.env ?? agentEnv)();
  }

  // ---- what an agent's tools and the server's commands ask

  private record(runId: string): RunRecord {
    const record = this.runs.get(runId);
    if (record === undefined) throw new LaunchError("this machine holds no folder of that run");
    return record;
  }

  private view(entry: Entry): LaunchView {
    const mask = this.mask(this.alive.get(entry.runId)?.mask ?? null);
    return {
      name: entry.name,
      repo: entry.repo,
      state: entry.state,
      url: mask(entry.url),
      port: entry.port,
      detail: mask(entry.detail),
      excerpt: mask(entry.excerpt),
      log: entry.source === "config" ? this.logOf(entry.key) : null,
    };
  }

  private async pick(folder: string, name: string, repo: string | undefined): Promise<Declared> {
    const found = await readDeclared(folder);
    const named = found.entries.filter((one) => one.name === name && (repo === undefined || one.repo === repo));
    if (named.length === 1) return named[0]!;
    if (named.length > 1) throw new LaunchError(`${name} is declared in several places; say repo: ${named.map((one) => JSON.stringify(one.repo)).join(" or ")}`);
    if (found.errors.length > 0) throw new LaunchError(found.errors.join("; "));
    const some = found.entries.map((one) => one.name).join(", ");
    throw new LaunchError(`nothing called ${name} is declared in .reemoat/launches.toml${some === "" ? "" : `; there are: ${some}`}`);
  }

  async start(runId: string, name: string, options: { repo?: string; wait?: boolean; signal?: AbortSignal } = {}): Promise<LaunchView> {
    const record = this.record(runId);
    const entry = await this.launch(record, await this.pick(record.root, name, options.repo));
    while (options.wait !== false && entry.state === "starting" && entry.detail === "" && !this.closed) {
      options.signal?.throwIfAborted();
      await delay(200);
    }
    return this.view(entry);
  }

  list(runId: string): LaunchView[] {
    const { task } = this.record(runId);
    return [...this.entries.values()].filter((one) => one.task === task).map((one) => this.view(one));
  }

  async stop(runId: string, name: string): Promise<LaunchView> {
    const { task } = this.record(runId);
    const entry = [...this.entries.values()].find((one) => one.task === task && one.name === name && one.source === "config" && live(one));
    if (entry === undefined) throw new LaunchError(`nothing called ${name} is running for this task on this machine`);
    await this.halt(entry);
    return this.view(entry);
  }

  /** Never throws: the answer says what went wrong. */
  async command(command: Command): Promise<void> {
    const answer = (more: Partial<Result> & { ok: boolean; error: string }): void => {
      this.results.push({ type: "launch_result", id: command.id, ...more });
      this.changed();
    };
    try {
      if (command.action === "start") {
        const entry = await this.fromPage(command.runId, command.repo, command.name, command.start, command.stop);
        return answer({ ok: true, error: "", key: entry.key });
      }
      const entry = this.entries.get(command.key ?? "");
      if (entry === undefined || entry.source !== "config") throw new LaunchError("this machine has no such launch");
      if (command.action === "logs") return answer({ ok: true, error: "", output: await this.log(entry), key: entry.key });
      if (command.action === "stop" && !live(entry)) throw new LaunchError("it is already stopped");
      if (command.action === "stop") {
        await this.halt(entry);
        return answer({ ok: true, error: "", key: entry.key });
      }
      // Asked before anything is stopped: a restart runs only what the last start showed.
      const record = this.folderFor(await this.standing(entry.task, entry.runId));
      const declared = await this.pick(record.root, entry.name, entry.repo);
      if ((entry.start !== undefined && declared.start !== entry.start) || declared.stop !== entry.stop) await this.changedSince(record);
      if (live(entry)) await this.halt(entry);
      const next = await this.launch(record, declared);
      answer({ ok: true, error: "", key: next.key });
    } catch (error) {
      if (!(error instanceof LaunchError)) this.warn(`launch command: ${String(error)}`);
      const why = error instanceof LaunchError ? this.mask(null)(error.message) : "the machine could not do that";
      const code = error instanceof LaunchError && error.code !== undefined ? { code: error.code } : {};
      answer({ ok: false, error: cut(why, TEAM_LAUNCH_ERROR_MAX_CHARS), ...code });
    }
  }

  private folderFor(record: RunRecord | undefined): RunRecord {
    if (record === undefined) throw new LaunchError("the folder of that run is gone from this machine");
    return record;
  }

  /** The run's own folder, or the newest of its task that is still there. */
  private async standing(task: string, runId: string): Promise<RunRecord | undefined> {
    const all = [...this.runs.values()].filter((one) => one.task === task).sort((a, b) => Number(b.runId === runId) - Number(a.runId === runId) || b.at - a.at);
    for (const one of all) if ((await stat(one.root).catch(() => null))?.isDirectory() === true) return one;
    return undefined;
  }

  /** The list is said again, so that what would run now can be read before it is started. */
  private async changedSince(record: RunRecord): Promise<never> {
    await this.readRun(record.runId);
    throw new LaunchError("the command in the folder is not the one that was shown; look at it again", "launch_changed");
  }

  private async fromPage(runId: string, repo: string, name: string, shown: string | undefined, shownStop: string | undefined): Promise<Entry> {
    const record = this.folderFor(await this.standing(this.record(runId).task, runId));
    const declared = await this.pick(record.root, name, repo);
    const differs = (text: string, said: string | undefined): boolean => said !== undefined && storable(this.mask(null)(text)) !== said;
    if (differs(declared.start, shown) || differs(declared.stop, shownStop)) await this.changedSince(record);
    return this.launch(record, declared);
  }

  private launch(record: RunRecord, declared: Declared): Promise<Entry> {
    const same = `${record.task}\n${declared.dir}\n${declared.name}`;
    const running = [...this.entries.values()].find((one) => one.source === "config" && live(one) && one.task === record.task && one.dir === declared.dir && one.name === declared.name);
    if (running !== undefined && !this.stopping.has(running.key)) return Promise.resolve(running);
    let made = this.starting.get(same);
    if (made === undefined) {
      made = this.spawn(record, declared).finally(() => this.starting.delete(same));
      this.starting.set(same, made);
    }
    return made;
  }

  private async spawn(record: RunRecord, declared: Declared): Promise<Entry> {
    const held = [...this.entries.values()].filter((one) => one.source === "config" && live(one));
    // Those still being made count, so two at once cannot pass the limit together.
    if (held.length + this.starting.size >= PER_MACHINE) throw new LaunchError(`${PER_MACHINE} launches are running on this machine already`);
    const ofTask = [...this.starting.keys()].filter((one) => one.startsWith(`${record.task}\n`)).length;
    if (held.filter((one) => one.task === record.task).length + ofTask >= PER_TASK) throw new LaunchError(`${PER_TASK} launches are running for this task already`);
    const port = await freePorts(this.options.range ?? [41_000, 48_999], held.map((one) => one.port!));
    if (port === null) throw new LaunchError("no ten free ports in a row were found");
    const key = `l_${randomUUID()}`;
    const child = shell(declared.start, declared.dir, this.envFor(declared.name, port), this.logOf(key));
    const pid = child.pid;
    if (pid === undefined) throw new LaunchError("the command could not be started");
    const now = this.now();
    const entry: Entry = {
      key,
      runId: record.runId,
      task: record.task,
      source: "config",
      repo: declared.repo,
      dir: declared.dir,
      name: declared.name,
      label: declared.label,
      url: withPort(declared.url, port),
      ready: withPort(declared.ready, port),
      start: declared.start,
      stop: declared.stop,
      state: declared.ready === "" ? "running" : "starting",
      detail: "",
      excerpt: "",
      port,
      startedAt: now,
      expiresAt: now + declared.ttlMs,
      endedAt: null,
      pid,
      // Once closed nothing waits for a reading, so it is read in the tick that writes the entry.
      began: this.closed ? startedAtSync(pid) : null,
    };
    this.entries.set(key, entry);
    this.children.set(key, child);
    child.on("exit", (code, signal) => void this.exited(entry, code === null ? `ended by ${signal ?? "a signal"}` : `exited with code ${code}`).catch(() => undefined));
    if (!this.closed) this.reading.set(key, this.readBegan(entry, child, pid));
    this.save();
    this.changed();
    if (entry.state === "starting") void this.ready(entry).catch((error: unknown) => this.warn(`${entry.name}: ${String(error)}`));
    return entry;
  }

  private async readBegan(entry: Entry, child: ChildProcess, pid: number): Promise<void> {
    const began = await startedAt(pid);
    // A child that ended meanwhile may have left its number to another before `ps` looked.
    if (child.exitCode === null && child.signalCode === null) entry.began = began;
    this.reading.delete(entry.key);
    this.save();
  }

  private envFor(name: string, port: number): NodeJS.ProcessEnv {
    return { ...this.environment(), [PORT_VAR]: String(port), [NAME_VAR]: name };
  }

  /** Any answer below 500; a redirect is an answer and is not followed. */
  private async ready(entry: Entry): Promise<void> {
    const until = entry.startedAt + READY_MS;
    while (!this.closed && entry.state === "starting") {
      const answer = await fetch(entry.ready, { redirect: "manual", signal: AbortSignal.timeout(ASK_MS) }).catch(() => null);
      void answer?.body?.cancel().catch(() => undefined);
      if (entry.state !== "starting") return;
      if (answer !== null && answer.status < 500) {
        entry.state = "running";
        entry.detail = "";
      } else if (this.now() >= until) entry.detail = "not ready after 10 minutes";
      else {
        await delay(WATCH_MS);
        continue;
      }
      this.save();
      this.changed();
      return;
    }
  }

  /** The shell ended by itself; what it left in its group keeps the launch running. */
  private async exited(entry: Entry, how: string): Promise<void> {
    if (this.closed || !live(entry) || this.stopping.has(entry.key)) return;
    if (entry.pid !== null && groupAlive(entry.pid)) {
      const ours = await this.ours(entry);
      if (ours || this.closed || !live(entry) || this.stopping.has(entry.key)) return;
    }
    const lines = (await tail(this.logOf(entry.key), 4_096)).split("\n").filter((line) => line.trim() !== "").slice(-2);
    if (!live(entry) || this.stopping.has(entry.key)) return;
    entry.excerpt = cut(this.mask(this.alive.get(entry.runId)?.mask ?? null)(lines.join("\n")).slice(-TEAM_LAUNCH_EXCERPT_MAX_CHARS), TEAM_LAUNCH_EXCERPT_MAX_CHARS);
    this.end(entry, "exited", how);
    this.save();
    this.changed();
  }

  /** Whether the group under this number is still the one that was started. */
  private async ours(entry: Entry): Promise<boolean> {
    await this.reading.get(entry.key);
    return entry.pid !== null && this.began(entry, await startedAt(entry.pid));
  }

  /** `now` is what `ps` says of the entry's number. */
  private began(entry: Entry, now: string | null): boolean {
    if (entry.pid === null || entry.pid <= 1) return false;
    if (now !== null) return now === entry.began;
    // With its leader gone the number is not reused while the group lives, but only one this daemon saw start is known to be it.
    return this.children.has(entry.key);
  }

  private halt(entry: Entry, why = ""): Promise<void> {
    let halting = this.stopping.get(entry.key);
    if (halting === undefined) {
      halting = this.doHalt(entry, why).finally(() => this.stopping.delete(entry.key));
      this.stopping.set(entry.key, halting);
    }
    return halting;
  }

  private async doHalt(entry: Entry, why: string): Promise<void> {
    if (entry.stop !== "" && entry.port !== null) {
      const child = shell(entry.stop, entry.dir, this.envFor(entry.name, entry.port), this.logOf(entry.key));
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<void>((done) => (timer = setTimeout(done, STOP_COMMAND_MS)));
      child.ref();
      await Promise.race([new Promise<void>((done) => void child.once("exit", () => done()).once("error", () => done())), late]);
      clearTimeout(timer);
      if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) signalGroup(child.pid, "SIGKILL");
    }
    // `stopping` holds the entry: nothing else ends it while these wait.
    if (entry.pid !== null && (await this.ours(entry))) {
      signalGroup(entry.pid, "SIGTERM");
      for (let waited = 0; waited < TERM_MS && groupAlive(entry.pid); waited += 100) await delay(100);
      // Checked again: ten seconds are long enough for the number to be another's.
      const now = await startedAt(entry.pid);
      if (groupAlive(entry.pid) && (now === null || now === entry.began)) signalGroup(entry.pid, "SIGKILL");
    }
    this.end(entry, "stopped", why);
    this.save();
    this.changed();
  }

  private end(entry: Entry, state: "stopped" | "exited", detail: string): void {
    entry.state = state;
    entry.detail = detail;
    entry.endedAt = this.now();
    this.children.delete(entry.key);
    this.missed.delete(entry.key);
  }

  private logOf(key: string): string {
    return join(this.options.dir, "logs", `${key}.log`);
  }

  private async log(entry: Entry): Promise<string> {
    const text = await tail(this.logOf(entry.key), TEAM_LAUNCH_LOG_MAX_CHARS);
    const lines = this.mask(this.alive.get(entry.runId)?.mask ?? null)(text).split("\n");
    if (lines.at(-1) === "") lines.pop();
    return storable(lines.slice(-LOG_LINES).join("\n").slice(-TEAM_LAUNCH_LOG_MAX_CHARS));
  }

  // ---- what happens by itself

  /** Once a second: lives that are over, processes that are gone, logs that grew, and what may be forgotten. */
  async watch(): Promise<void> {
    this.beats += 1;
    // Read once: the next beat can begin while this one waits.
    const fifth = this.beats % 5 === 0;
    let forgot = false;
    for (const entry of [...this.entries.values()]) {
      if (this.now() - (entry.endedAt ?? this.now()) > KEPT_MS) {
        this.entries.delete(entry.key);
        rmSync(this.logOf(entry.key), { force: true });
        forgot = true;
        continue;
      }
      if (entry.source !== "config" || !live(entry) || this.stopping.has(entry.key)) continue;
      if (entry.expiresAt !== null && this.now() >= entry.expiresAt) {
        void this.halt(entry, "its time was over").catch((error: unknown) => this.warn(`${entry.name}: ${String(error)}`));
        continue;
      }
      const child = this.children.get(entry.key);
      // One picked up after a restart is asked for by `ps`, which is not run every second.
      if (child === undefined && fifth) {
        const ours = await this.ours(entry);
        if (!ours && !this.closed && live(entry) && !this.stopping.has(entry.key)) {
          this.end(entry, "exited", "it is no longer running");
          this.save();
          this.changed();
        }
      } else if (child !== undefined && (child.exitCode !== null || child.signalCode !== null)) {
        await this.exited(entry, child.exitCode === null ? `ended by ${child.signalCode ?? "a signal"}` : `exited with code ${child.exitCode}`);
      }
      if (fifth) await trim(this.logOf(entry.key));
    }
    const dropped = [...this.runs.values()].filter((one) => this.now() - one.at > KEPT_MS && !this.alive.has(one.runId) && ![...this.entries.values()].some((entry) => entry.runId === one.runId));
    for (const one of dropped) this.runs.delete(one.runId);
    if (forgot || dropped.length > 0) {
      this.save();
      this.changed();
    }
  }

  /** One look: what the runs' folders serve, and what they declare now. */
  async tick(): Promise<void> {
    if (this.looking || this.closed) return;
    this.looking = true;
    try {
      for (const runId of [...this.alive.keys()]) await this.readRun(runId);
      const held = [...this.entries.values()].filter((one) => one.source === "detected" && live(one));
      if (this.alive.size === 0 && held.length === 0) return;
      const listeners = await this.look();
      const ours = [...this.entries.values()].filter((one) => one.source === "config" && live(one));
      const found = new Map<string, Entry>();
      for (const one of listeners) {
        if (one.pid === process.pid || ours.some((launch) => launch.pid === one.group || (one.port >= launch.port! && one.port < launch.port! + PORTS))) continue;
        const cwd = await realpath(one.cwd).catch(() => one.cwd);
        // A folder worked in place shows the person's own servers, so it is not looked in.
        const run = [...this.alive.values()].find((each) => !each.inPlace && inside(cwd, each.real));
        if (run === undefined || one.pid === run.agentPid || basename(one.command).toLowerCase().startsWith(run.harness)) continue;
        const under = relative(run.real, cwd).split(sep);
        const command = basename(one.command).toLowerCase().replaceAll(/[^a-z0-9_-]+/g, "-").replace(/^[-_]+/, "").slice(0, 40) || "server";
        const key = `f_${run.runId}_${one.port}`;
        found.set(key, {
          key,
          runId: run.runId,
          task: run.task,
          source: "detected",
          repo: under.length > 1 || under[0] !== "" ? under[0]! : "",
          dir: cwd,
          name: command,
          label: command,
          url: `http://localhost:${one.port}`,
          ready: "",
          stop: "",
          state: "running",
          detail: "",
          excerpt: "",
          port: one.port,
          startedAt: this.now(),
          expiresAt: null,
          endedAt: null,
          pid: null,
          began: null,
        });
      }
      let moved = false;
      for (const [key, entry] of found) {
        this.missed.delete(key);
        const known = this.entries.get(key);
        // A run that ended while this looked takes nothing more.
        if ((known === undefined || !live(known)) && this.seen.has(key) && this.alive.has(entry.runId)) {
          this.entries.set(key, entry);
          moved = true;
        }
      }
      for (const entry of held) {
        if (found.has(entry.key) || !live(entry)) continue;
        const times = (this.missed.get(entry.key) ?? 0) + 1;
        this.missed.set(entry.key, times);
        if (times < 2) continue;
        this.end(entry, "stopped", "it no longer listens");
        moved = true;
      }
      this.seen = new Set(found.keys());
      if (moved) {
        this.save();
        this.changed();
      }
    } finally {
      this.looking = false;
    }
  }

  private changed(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch (error) {
        this.warn(`launch listener threw: ${String(error)}`);
      }
    }
  }

  private warn(detail: string): void {
    this.options.warn?.(detail);
  }

  /** No secret is written: names, folders, numbers and the commands of the repository's own file. */
  private save(): void {
    const path = join(this.options.dir, "state.json");
    try {
      writeFileSync(`${path}.tmp`, JSON.stringify({ version: 1, runs: [...this.runs.values()], entries: [...this.entries.values()].filter((one) => !this.reading.has(one.key)) }), { mode: 0o600 });
      renameSync(`${path}.tmp`, path);
    } catch (error) {
      this.warn(`launches could not be written down: ${String(error)}`);
    }
  }

  private load(): void {
    let read: { version?: number; runs?: RunRecord[]; entries?: Entry[] };
    try {
      read = JSON.parse(readFileSync(join(this.options.dir, "state.json"), "utf8")) as typeof read;
    } catch {
      // None yet, or not to be read.
      return;
    }
    if (read.version !== 1) return;
    for (const run of read.runs ?? []) {
      this.runs.set(run.runId, run);
      this.reals.set(run.root, run.root);
    }
    for (const entry of read.entries ?? []) {
      this.entries.set(entry.key, entry);
      if (!live(entry)) continue;
      if (entry.source === "detected") this.end(entry, "stopped", "the daemon was restarted");
      // Synchronous: what is answered after `open` may not count a dead launch as running.
      else if (!this.began(entry, entry.pid === null ? null : startedAtSync(entry.pid))) this.end(entry, "exited", "it was not running when the daemon came back");
      else if (entry.state === "starting" && entry.detail === "") void this.ready(entry).catch((error: unknown) => this.warn(`${entry.name}: ${String(error)}`));
    }
  }
}
