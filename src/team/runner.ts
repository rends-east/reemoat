import { realpath } from "node:fs/promises";
import { basename, join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

import {
  TEAM_ERROR_MESSAGE_MAX_CHARS,
  TEAM_EVENTS_MAX,
  TEAM_HARNESSES_MAX,
  TEAM_PATH_MAX_CHARS,
  type TeamClaimedRun,
  type TeamEvent,
  type TeamHandover,
  type TeamHarness,
  type TeamHolding,
  type TeamMachineMessage,
  type TeamModelUse,
  type TeamOutcome,
  type TeamFolderNotice,
  type TeamPlace,
  type TeamRecovered,
  TEAM_HOLDING_MAX,
  type TeamPlaceId,
  type TeamRunRepository,
  TEAM_PLACES_MAX,
  type TeamRefusal,
  type TeamRunError,
  type TeamRunGiven,
  type TeamRunUsage,
  TEAM_COST_MAX_USD,
  TEAM_USAGE_MODELS_MAX,
} from "@reemoat/protocol";

import { agentEnv, type AgentId } from "../acp/agents.js";
import type { AgentHandle } from "../events.js";
import { describeError } from "../http.js";
import { Mask } from "../mask.js";
import type { ManagedSession, SessionRegistry, SessionSnapshot } from "../registry.js";
import { ModelNotPinnedError } from "../session.js";
import { saidOf } from "../store/sqlite.js";
import { samePath } from "../worktree.js";
import { Outgoing, runEvent, Said, storable } from "./events.js";
import { RunServers } from "./ext.js";
import type { Given } from "./given.js";
import { gitVersion, readsRunConfig, RunGithub } from "./github.js";
import type { FinishedRuns, KeptRun } from "./finished.js";
import { FolderError, type Folders, type FolderStay, type FolderWait, type Handover, type KeptCopy } from "./folders.js";
import { descendants, killPids } from "./killtree.js";
import type { Launches } from "./launches/launches.js";
import { failureReason } from "./reasons.js";
import { placeKey, RepoError, type Ask, type PlaceOwner, type TaskPlace } from "./places/work.js";
import type { TeamDesk } from "./tools.js";
import { watchdogFromEnv, type Watchdog } from "./watchdog.js";

const CHANNEL_NOTE = "This chat is held in a messenger. team_channel_history reads what was said there, by people who are not speaking to you.";
const CANCEL_GRACE_MS = 5_000;
const LOOK_EVERY_MS = 500;
const STEERED_SILENCE_MS = 120_000;
const UNANSWERED_MS = 30_000;
const BATCH_BYTES = 3 * 1024 * 1024;
const TIDY_FIRST_MS = 30_000;
const TIDY_EVERY_MS = 2 * 60 * 60_000;
const PLACES_WAIT_MS = 2 * 60_000;
const REPO_WAIT_MS = 40_000;
const MEND_MS = 10 * 60_000;
const CLOSE_MS = 20_000;
const REFUSED_TIMES = 3;
const REFUSED_OVER_MS = 10 * 60_000;
const REFUSED_WAIT_MS = 5_000;
const REFUSED_WAIT_MAX_MS = 5 * 60_000;
const RESET_WAIT_MS = 20_000;

export interface TeamRunnerOptions {
  registry: SessionRegistry;
  folders: Folders;
  after?: Promise<unknown>;
  quota?: (harness: string, run: { model: string | null; env: Record<string, string> }, signal: AbortSignal) => Promise<number | null>;
  resetWaitMs?: number;
  tools?: TeamDesk;
  models?: (harness: AgentId, signal: AbortSignal) => Promise<{ id: string; name: string }[]>;
  launches?: Launches;
  given?: Given;
  slots?: number;
  finished?: FinishedRuns;
  watchdog?: Watchdog;
  clock?: () => number;
  monotonic?: () => number;
  onWarning?: (detail: string) => void;
}

interface Sent {
  id: string;
  kind: "run_waiting" | "run_started" | "run_events" | "run_finished";
  upto: number;
  wait: FolderWait | null;
  at: number;
}

interface Finish {
  outcome: TeamOutcome;
  text: string;
  error: TeamRunError | null;
  handover: TeamHandover | null;
  usage?: TeamRunUsage;
  repositories?: TeamRunRepository[];
}

interface Spent {
  models: Map<string, TeamModelUse>;
  tokensLost: boolean;
  costUsd: number;
  costLost: boolean;
}

interface Run {
  readonly claimed: TeamClaimedRun;
  readonly said: Said;
  readonly mask: Mask | null;
  readonly outgoing: Outgoing;
  managed: ManagedSession | null;
  session: string | null;
  refusals: number[];
  notBefore: number;
  last: boolean;
  wait: FolderWait | null;
  waited: string | null;
  readonly abort: AbortController;
  slot: boolean;
  handle: AgentHandle | null;
  events: TeamEvent[];
  seq: number;
  readonly spent: Spent;
  started: boolean;
  given: TeamRunGiven | null;
  place: TaskPlace | null;
  repositories: TeamRunRepository[];
  servers: RunServers | null;
  github: RunGithub | null;
  finish: Finish | null;
  sent: Sent | null;
  cancelled: boolean;
  grace: NodeJS.Timeout | null;
  revoke: (() => void) | null;
  settle: (() => void) | null;
  steered: boolean;
  orphaned: boolean;
}

function keptRun(kept: KeptRun): Run {
  const run = newRun({ run: kept.run, attempt: kept.attempt } as TeamClaimedRun);
  run.session = kept.session;
  run.started = kept.started;
  run.given = kept.given;
  run.events = kept.events;
  run.seq = kept.events.at(-1)?.seq ?? 0;
  run.finish = kept.finish;
  run.refusals = kept.refusals;
  return run;
}

function newRun(claimed: TeamClaimedRun): Run {
  const env = (claimed.servers ?? []).flatMap((one) => Object.values(one.env ?? {}));
  const mask = claimed.github === true ? Mask.keyed(claimed.settings, env) : Mask.of(claimed.settings, env);
  return {
    claimed,
    mask,
    outgoing: new Outgoing(mask),
    said: new Said(mask, claimed.task === null && claimed.doc === undefined),
    managed: null,
    session: null,
    refusals: [],
    notBefore: 0,
    last: false,
    wait: null,
    waited: null,
    abort: new AbortController(),
    slot: false,
    handle: null,
    events: [],
    seq: 0,
    spent: { models: new Map(), tokensLost: false, costUsd: 0, costLost: false },
    started: false,
    given: null,
    place: null,
    repositories: [],
    servers: null,
    github: null,
    finish: null,
    sent: null,
    cancelled: false,
    grace: null,
    settle: null,
    steered: false,
    revoke: null,
    orphaned: false,
  };
}

type TurnEnd = { outcome: TeamOutcome; error: TeamRunError | null };

function failure(code: string, message: string): TurnEnd {
  return { outcome: "failed", error: { code, message: storable(message).slice(0, TEAM_ERROR_MESSAGE_MAX_CHARS) } };
}

function hidden(text: string, paths: string[]): string {
  return paths.filter((path) => basename(path) !== "").reduce((out, path) => out.replaceAll(path, basename(path)), text);
}

function counted(spent: Spent, models: readonly TeamModelUse[]): void {
  for (const one of models) {
    const name = spent.models.has(one.model) || spent.models.size < TEAM_USAGE_MODELS_MAX - 1 ? one.model : "";
    const held = spent.models.get(name) ?? { model: name, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    spent.models.set(name, { model: name, input: held.input + one.input, output: held.output + one.output, cacheRead: held.cacheRead + one.cacheRead, cacheWrite: held.cacheWrite + one.cacheWrite, ...((held.cacheUnsure === true || one.cacheUnsure === true) && { cacheUnsure: true }) });
  }
}

function usageOf(spent: Spent): { usage?: TeamRunUsage } {
  const models = spent.tokensLost ? [] : [...spent.models.values()];
  const costUsd = spent.costLost || !(spent.costUsd > 0) ? null : Math.min(Math.round(spent.costUsd * 1e9) / 1e9, TEAM_COST_MAX_USD);
  return models.length === 0 && costUsd === null ? {} : { usage: { models, costUsd } };
}

export function toldHandover(handover: Handover, origin: string | null): TeamHandover {
  const cut = (value: string | null): string | null => (value === null ? null : storable(value).slice(0, TEAM_PATH_MAX_CHARS));
  const repo = handover.branch === null || origin === null ? {} : { repo: cut(origin) };
  return { branch: cut(handover.branch), commits: handover.commits, leftovers: cut(handover.leftovers), kept: cut(handover.kept), ...repo };
}

async function real(path: string): Promise<string> {
  return realpath(path).catch(() => path);
}

export class TeamRunner {
  private readonly registry: SessionRegistry;
  private readonly folders: Folders;
  private readonly tools: TeamDesk | null;
  private readonly asked: TeamRunnerOptions["models"] | null;
  private readonly launches: Launches | null;
  private readonly files: Given | null;
  private readonly fixed: number | null;
  private unheard: (() => void) | null = null;
  private readonly warn: (detail: string) => void;
  private readonly runs = new Map<string, Run>();
  private readonly stopping = new Map<string, Promise<void>>();
  private readonly alive = new Map<string, Promise<void>>();
  private readonly listeners = new Set<() => void>();
  private readonly queued: (() => void)[] = [];
  private used = 0;
  private closing = false;
  private readonly over = new AbortController();
  private early = false;
  readonly ready: Promise<void>;
  private lost: TeamRecovered[];
  private readonly quota: NonNullable<TeamRunnerOptions["quota"]> | null;
  private readonly resetWaitMs: number;
  private messages = 0;
  private readonly finished: FinishedRuns | null;
  private readonly watchdog: Watchdog;
  private readonly clock: () => number;
  private readonly monotonic: () => number;
  private tidyTimer: NodeJS.Timeout | null = null;
  private tidying: Promise<void> | null = null;
  private asking: { id: string; ids: TeamPlaceId[]; sent: boolean; answer: (places: (TeamPlace | null)[] | null) => void } | null = null;
  private noticing: { id: string; notice: TeamFolderNotice; sent: boolean; answer: (stands: boolean | null) => void } | null = null;

  constructor(options: TeamRunnerOptions) {
    this.registry = options.registry;
    this.folders = options.folders;
    this.tools = options.tools ?? null;
    this.asked = options.models ?? null;
    this.launches = options.launches ?? null;
    this.files = options.given ?? null;
    this.fixed = options.slots ?? null;
    this.warn = options.onWarning ?? (() => {});
    this.finished = options.finished ?? null;
    this.watchdog = options.watchdog ?? watchdogFromEnv(process.env);
    this.clock = options.clock ?? Date.now;
    this.monotonic = options.monotonic ?? (() => performance.now());
    this.quota = options.quota ?? null;
    this.resetWaitMs = options.resetWaitMs ?? RESET_WAIT_MS;
    this.lost = this.finished?.loadRecovered() ?? [];
    for (const kept of this.finished?.load() ?? []) {
      const held = this.runs.get(kept.run);
      if (held === undefined || held.claimed.attempt < kept.attempt) this.runs.set(kept.run, keptRun(kept));
    }
    if (options.after === undefined) this.ready = Promise.resolve();
    else {
      this.early = true;
      const ready = (found?: unknown): void => {
        this.early = false;
        if (Array.isArray(found) && found.length > 0) {
          this.lost = [...this.lost, ...(found as TeamRecovered[])].slice(-TEAM_HOLDING_MAX);
          this.finished?.saveRecovered(this.lost);
        }
        this.changed();
      };
      this.ready = options.after.then(ready, () => ready());
    }
    this.unheard = this.registry.onMachineSettings(() => this.resized());
    this.tidyLater(TIDY_FIRST_MS);
  }

  private get slots(): number {
    return this.fixed ?? this.registry.runsAtOnce;
  }

  private resized(): void {
    this.fill();
    this.changed();
  }

  private fill(): void {
    while (this.used < this.slots && this.queued.length > 0) this.queued.shift()!();
  }

  private tidyLater(ms: number): void {
    this.tidyTimer = setTimeout(() => {
      void this.tidy().finally(() => {
        if (!this.closing) this.tidyLater(TIDY_EVERY_MS);
      });
    }, ms);
    this.tidyTimer.unref();
  }

  tidy(): Promise<void> {
    return (this.tidying ??= this.doTidy()
      .catch((error: unknown) => this.warn(`the tasks' folders were not cleaned: ${describeError(error)}`))
      .finally(() => (this.tidying = null)));
  }

  private async doTidy(): Promise<void> {
    const ids = await this.folders.work.asking();
    const answers = new Map<string, TeamPlace>();
    for (let at = 0; at < ids.length && !this.closing; at += TEAM_PLACES_MAX) {
      const asked = ids.slice(at, at + TEAM_PLACES_MAX);
      const places = await this.askPlaces(asked);
      if (places?.length !== asked.length) break;
      asked.forEach((one, i) => {
        const place = places[i];
        if (place) answers.set(placeKey(one), place);
      });
    }
    if (!this.closing) await this.folders.work.clean(answers, this.folders.checks((folder) => this.openIn(folder)), (notice) => this.tellNotice(notice));
  }

  private askPlaces(ids: TeamPlaceId[]): Promise<(TeamPlace | null)[] | null> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => answer(null), PLACES_WAIT_MS);
      timer.unref();
      const answer = (places: (TeamPlace | null)[] | null): void => {
        clearTimeout(timer);
        this.asking = null;
        resolve(places);
      };
      this.asking = { id: `p${++this.messages}`, ids, sent: false, answer };
      this.changed();
    });
  }

  placesAnswered(id: string, places: (TeamPlace | null)[] | undefined): void {
    if (this.asking?.id === id) this.asking.answer(places ?? null);
  }

  private tellNotice(notice: TeamFolderNotice): Promise<boolean | null> {
    return new Promise((resolve) => {
      if (this.closing) return resolve(null);
      const timer = setTimeout(() => answer(null), PLACES_WAIT_MS);
      timer.unref();
      const answer = (stands: boolean | null): void => {
        clearTimeout(timer);
        this.noticing = null;
        resolve(stands);
      };
      this.noticing = { id: `f${++this.messages}`, notice, sent: false, answer };
      this.changed();
    });
  }

  noticeAnswered(id: string, stands: boolean): void {
    if (this.noticing?.id === id) this.noticing.answer(stands);
  }

  private openIn(folder: string): boolean {
    return this.registry.list().some((one) => !one.terminal && [one.cwd, one.requestedCwd].some((cwd) => cwd === folder || cwd.startsWith(`${folder}/`)));
  }

  get takesExtensions(): boolean {
    return this.files !== null && this.tools !== null;
  }

  get free(): number {
    return this.early ? 0 : Math.max(0, this.slots - this.used);
  }

  get working(): boolean {
    return this.alive.size > 0 || [...this.runs.values()].some((run) => !run.orphaned && run.finish === null);
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  holding(): TeamHolding[] {
    return [...this.runs.values()].filter((run) => !run.orphaned).map((run) => ({ run: run.claimed.run, attempt: run.claimed.attempt }));
  }

  recovered(): TeamRecovered[] {
    return [...this.lost];
  }

  recoveredTold(told: readonly TeamRecovered[]): void {
    if (told.length === 0) return;
    this.lost = this.lost.filter((one) => !told.some((said) => said.run === one.run && said.attempt === one.attempt));
    this.finished?.saveRecovered(this.lost);
  }

  onAgentsForgotten(listener: () => void): () => void {
    return this.registry.sessionRuntime.onForgotten?.(listener) ?? (() => {});
  }

  async harnesses(): Promise<TeamHarness[]> {
    const offered = await this.registry.sessionRuntime.availability();
    return offered.filter((one) => one.available).slice(0, TEAM_HARNESSES_MAX).map((one) => ({ id: one.id, name: one.displayName }));
  }

  take(claimed: TeamClaimedRun): void {
    if (this.closing) return;
    const held = this.runs.get(claimed.run);
    if (held !== undefined && held.claimed.attempt >= claimed.attempt) return;
    if (held !== undefined) this.abandon(held);
    const run = newRun(claimed);
    this.runs.set(claimed.run, run);
    run.slot = true;
    this.used += 1;
    const earlier = this.alive.get(claimed.run) ?? Promise.resolve();
    const gone: Promise<void> = earlier
      .then(() => this.execute(run))
      .catch((error: unknown) => this.warn(`team run ${claimed.run}: ${describeError(error)}`))
      .finally(() => {
        if (this.alive.get(claimed.run) === gone) this.alive.delete(claimed.run);
      });
    this.alive.set(claimed.run, gone);
  }

  cancel(id: string): void {
    const run = this.runs.get(id);
    if (run !== undefined) this.stop(run);
  }

  async say(id: string, attempt: number, text: string): Promise<"delivered" | "refused" | "unsupported"> {
    const run = this.runs.get(id);
    const managed = run?.managed ?? null;
    if (run === undefined || managed === null || run.claimed.attempt !== attempt || run.cancelled || run.finish !== null || this.closing) return "refused";
    const { midTurnDelivery: delivery, turn } = managed.snapshot();
    if (turn === null) return "refused";
    if (delivery !== "steer") return delivery === null ? "refused" : "unsupported";
    if ((await managed.sendMidTurn(text, [], "plugin")).kind !== "steered") return "refused";
    run.steered = true;
    return "delivered";
  }

  async close(): Promise<void> {
    this.closing = true;
    this.over.abort();
    this.unheard?.();
    if (this.tidyTimer !== null) clearTimeout(this.tidyTimer);
    this.asking?.answer(null);
    this.noticing?.answer(null);
    for (const run of this.runs.values()) {
      if (run.finish !== null) continue;
      run.abort.abort();
      if (run.managed !== null) void this.release(run.managed);
      run.settle?.();
    }
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<void>((resolve) => (timer = setTimeout(resolve, CLOSE_MS)));
    await Promise.race([Promise.all(this.alive.values()), late]);
    clearTimeout(timer);
  }

  outbox(): TeamMachineMessage[] {
    const now = Date.now();
    const out: TeamMachineMessage[] = [];
    for (const run of this.runs.values()) {
      if (run.orphaned || this.clock() < run.notBefore || (run.sent !== null && now - run.sent.at < UNANSWERED_MS)) continue;
      const message = this.next(run, `${++this.messages}`);
      if (message !== null) out.push(message);
    }
    if (this.asking !== null && !this.asking.sent) {
      this.asking.sent = true;
      out.push({ type: "places", id: this.asking.id, ids: this.asking.ids });
    }
    if (this.noticing !== null && !this.noticing.sent) {
      this.noticing.sent = true;
      out.push({ type: "folder_notice", id: this.noticing.id, ...this.noticing.notice });
    }
    return out;
  }

  unsent(): void {
    for (const run of this.runs.values()) run.sent = null;
    if (this.asking !== null) this.asking.sent = false;
    if (this.noticing !== null) this.noticing.sent = false;
  }

  ack(id: string, refused?: TeamRefusal, last?: number): void {
    const run = [...this.runs.values()].find((one) => one.sent?.id === id);
    if (run === undefined) return;
    const sent = run.sent!;
    run.sent = null;
    if (run.last) {
      this.forget(run);
    } else if (refused === "gap" && last !== undefined) {
      run.events = run.events.filter((event) => event.seq > last);
      if (run.events[0] !== undefined && run.events[0].seq !== last + 1) {
        this.warn(`team run ${run.claimed.run}: ${run.events.length} events are lost, since the server lacks those before them`);
        run.events = [];
      }
      this.keep(run);
    } else if (refused !== undefined && run.finish !== null) {
      this.refused(run, refused);
    } else if (refused !== undefined) {
      this.warn(`team run ${run.claimed.run}: the server refused ${sent.kind} as ${refused}`);
      this.abandon(run);
    } else if (sent.kind === "run_waiting") {
      if (run.wait === sent.wait) run.wait = null;
    } else if (sent.kind === "run_started") {
      run.started = true;
      this.keep(run);
    } else if (sent.kind === "run_events") {
      run.events = run.events.filter((event) => event.seq > sent.upto);
      this.keep(run);
    } else {
      this.forget(run);
    }
    this.changed();
  }

  keptCopies(): Promise<KeptCopy[]> {
    return this.folders.kept();
  }

  removeKept(name: string): Promise<"removed" | "not_found" | "in_use"> {
    return this.folders.removeKept(name, (folder) => this.openIn(folder));
  }

  private forget(run: Run): void {
    this.finished?.remove(run.claimed.run, run.claimed.attempt);
    this.runs.delete(run.claimed.run);
    run.orphaned = true;
  }

  private keep(run: Run): void {
    const { finish, session, started, given, events, refusals } = run;
    if (finish === null || run.last) return;
    this.finished?.save({ run: run.claimed.run, attempt: run.claimed.attempt, session, started, given, events, finish, refusals });
  }

  private refused(run: Run, why: TeamRefusal): void {
    const now = this.clock();
    run.refusals.push(now);
    this.warn(`team run ${run.claimed.run}: the server refused what it was told as ${why}`);
    if (run.refusals.length < REFUSED_TIMES || now - run.refusals[0]! < REFUSED_OVER_MS) {
      run.notBefore = now + Math.min(REFUSED_WAIT_MAX_MS, REFUSED_WAIT_MS * 2 ** (run.refusals.length - 1));
      this.keep(run);
      return;
    }
    this.finished?.aside(run.claimed.run, run.claimed.attempt);
    if (run.finish!.outcome !== "succeeded") return this.forget(run);
    run.last = true;
    run.notBefore = 0;
    run.events = [];
    run.finish = { outcome: "failed", text: "", error: { code: "agent_error", message: "the run succeeded, and the server would not take its result" }, handover: null };
  }

  private next(run: Run, id: string): TeamMachineMessage | null {
    const { run: runId, attempt } = run.claimed;
    const send = (kind: Sent["kind"], upto = 0): void => void (run.sent = { id, kind, upto, wait: run.wait, at: Date.now() });
    if (run.wait !== null) {
      send("run_waiting");
      return { type: "run_waiting", id, run: runId, attempt, folder: run.wait.folder.slice(0, TEAM_PATH_MAX_CHARS), by: run.wait.by };
    }
    if (run.session !== null && !run.started) {
      send("run_started");
      return { type: "run_started", id, run: runId, attempt, session: run.session, ...(run.given === null ? {} : { given: run.given }) };
    }
    if (run.events.length > 0) {
      const events: TeamEvent[] = [];
      let bytes = 0;
      for (const event of run.events) {
        bytes += Buffer.byteLength(JSON.stringify(event));
        if (events.length > 0 && (events.length >= TEAM_EVENTS_MAX || bytes > BATCH_BYTES)) break;
        events.push(event);
      }
      send("run_events", events.at(-1)!.seq);
      return { type: "run_events", id, run: runId, attempt, events };
    }
    if (run.finish !== null) {
      send("run_finished");
      return { type: "run_finished", id, run: runId, attempt, ...run.finish };
    }
    return null;
  }

  private changed(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch (error) {
        this.warn(`team run listener threw: ${describeError(error)}`);
      }
    }
  }

  private abandon(run: Run): void {
    run.orphaned = true;
    this.finished?.remove(run.claimed.run, run.claimed.attempt);
    if (this.runs.get(run.claimed.run) === run) this.runs.delete(run.claimed.run);
    this.stop(run);
  }

  private stop(run: Run): void {
    if (run.finish !== null || run.cancelled) return;
    run.cancelled = true;
    run.abort.abort();
    run.revoke?.();
    run.grace = setTimeout(() => {
      void this.kill(run).catch((error: unknown) => this.warn(`team run ${run.claimed.run}: could not kill its agent: ${describeError(error)}`));
    }, CANCEL_GRACE_MS);
    void run.managed?.cancelTurn().catch(() => undefined);
  }

  private async kill(run: Run): Promise<void> {
    const handle = run.handle;
    if (run.finish !== null || handle === null) return;
    const tree = handle.kind === "local" ? await descendants(handle.pid) : [];
    try {
      if (run.managed !== null) {
        void this.release(run.managed);
        await this.registry.sessionRuntime.kill(handle, "SIGKILL");
        killPids(tree);
      }
    } finally {
      run.settle?.();
    }
  }

  private finish(run: Run, end: TurnEnd, text: string, handover: TeamHandover | null): void {
    if (run.finish !== null) return;
    if (run.grace !== null) clearTimeout(run.grace);
    run.wait = null;
    const ran: Finish = run.cancelled ? { outcome: "cancelled", text, error: null, handover } : { ...end, text, handover };
    if (run.repositories.length > 0) ran.repositories = run.repositories;
    const done: Finish = { ...ran, ...usageOf(run.spent) };
    run.finish = run.mask === null ? done : run.mask.value(done);
    this.keep(run);
    this.changed();
  }

  private yieldSlot(run: Run): void {
    if (!run.slot) return;
    run.slot = false;
    this.used -= 1;
    this.fill();
  }

  private takeSlot(run: Run): Promise<void> {
    const signal = run.abort.signal;
    if (run.slot) return Promise.resolve();
    if (signal.aborted) return Promise.reject(signal.reason);
    const mine = (): void => {
      run.slot = true;
      this.used += 1;
    };
    if (this.used < this.slots && this.queued.length === 0) {
      mine();
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const turn = (): void => {
        signal.removeEventListener("abort", leave);
        mine();
        resolve();
      };
      const leave = (): void => {
        this.queued.splice(this.queued.indexOf(turn), 1);
        reject(signal.reason);
      };
      signal.addEventListener("abort", leave, { once: true });
      this.queued.push(turn);
    });
  }

  private waits(run: Run, wait: FolderWait): void {
    const said = JSON.stringify([wait.folder, wait.by]);
    if (run.waited !== said && !run.orphaned) {
      run.waited = said;
      run.wait = wait;
    }
    this.yieldSlot(run);
    this.changed();
  }

  private release(managed: ManagedSession): Promise<void> {
    const stopped = managed.stop("parked").catch((error: unknown) => this.warn(`${managed.id}: could not be stopped: ${describeError(error)}`));
    this.stopping.set(managed.id, stopped);
    return stopped;
  }

  get listsModels(): boolean {
    return this.asked !== null;
  }

  private async modelsOf(harness: AgentId, signal: AbortSignal): Promise<{ id: string; name: string }[] | null> {
    const found = await this.listModels(harness, signal);
    return found === null || found.length === 0 ? null : found;
  }

  async listModels(harness: AgentId, signal: AbortSignal): Promise<{ id: string; name: string }[] | null> {
    try {
      const found = (await this.asked?.(harness, signal)) ?? null;
      return found === null ? null : found.map(({ id, name }) => ({ id, name }));
    } catch (error) {
      this.warn(`the models of ${harness} could not be read: ${describeError(error)}`);
      return null;
    }
  }

  private async execute(run: Run): Promise<void> {
    const { claimed } = run;
    let stay: FolderStay | null = null;
    let managed: ManagedSession | null = null;
    let end: TurnEnd = { outcome: "cancelled", error: null };
    let text: string | null = null;
    let tree: number[] = [];
    try {
      if (run.orphaned) return;
      const about = (claimed.task ?? claimed.chat ?? claimed.doc ?? claimed.fire)!;
      const onWait = (wait: FolderWait): void => this.waits(run, wait);
      if (claimed.cwd === null) {
        stay = await this.ownFolder(run, onWait);
      } else {
        const request = {
          run: claimed.run,
          path: claimed.cwd,
          mode: claimed.mode,
          agent: claimed.agent.name,
          conversation: claimed.doc !== undefined ? `doc-${about.number}` : claimed.fire !== undefined ? `fire-${about.number}` : String(about.number),
          owner: `${claimed.agent.id}/${about.id}`,
          attempt: claimed.attempt,
        };
        stay = await this.folders.enter(request, { signal: run.abort.signal, onWait });
        if ((claimed.repositories?.length ?? 0) > 0 && this.tools !== null) {
          run.place = this.placeOf(run);
          await run.place.resume(run.abort.signal);
        }
      }
      await this.takeSlot(run);
      if (run.cancelled || this.closing) return;
      const laid = await this.lay(run).catch((error: unknown) => {
        if (!run.abort.signal.aborted) end = failure("skill_bundle_unavailable", describeError(error));
        return null;
      });
      if (laid === null || run.cancelled || this.closing) return;
      run.github = await this.signIn(run, stay.cwd);
      if (run.cancelled || this.closing) return;
      managed = await this.open(run, stay.cwd);
      if (run.cancelled || this.closing) return;
      const short = await this.effort(managed, claimed.settings?.effort ?? null);
      if (short !== null) {
        end = failure("effort_unavailable", short);
        return;
      }
      if (run.cancelled || this.closing) return;
      run.managed = managed;
      run.session = managed.id;
      run.handle = managed.agentHandle;
      run.wait = null;
      if (this.launches !== null && claimed.task !== null) {
        const agentPid = run.handle?.kind === "local" ? run.handle.pid : null;
        await this.launches.runStarted({ runId: claimed.run, task: `${claimed.workspace}/${claimed.task.id}`, root: stay.root, inPlace: claimed.cwd !== null && claimed.mode === "in_place", agentPid, harness: claimed.harness, mask: run.mask });
      }
      const models = claimed.builder === undefined ? null : await this.modelsOf(claimed.harness as AgentId, run.abort.signal);
      const listed = models === null ? null : `The runtime's models, by id and name:\n<data>\n${JSON.stringify(models).replaceAll("<", "\\u003c")}\n</data>`;
      run.revoke = this.tools?.grant(managed.id, { ...(claimed.builder === undefined ? {} : { builder: { session: claimed.builder.session, models: models?.map((one) => one.id) ?? null } }), ...(claimed.task === null ? {} : { run: claimed.run }), token: claimed.token, workspace: claimed.workspace, task: claimed.task?.id ?? null, ...(claimed.chat === undefined ? {} : { chat: claimed.chat.id, channel: claimed.chat.channel === true }), ...(claimed.doc === undefined ? {} : { doc: claimed.doc.id }), ...(claimed.checkin === undefined ? {} : { checkin: claimed.checkin.project }), ...(claimed.squadImport === true ? { squadImport: true } : {}), folder: stay.cwd, ...(run.place === null ? {} : { repos: this.reposOf(run.place) }), ...(run.mask === null ? {} : { mask: (body: unknown) => run.mask!.value(body) }) }) ?? null;
      this.changed();
      const places = run.place === null || claimed.builder !== undefined ? null : await run.place.told(claimed.cwd === null, stay.cwd);
      const prompt = [stay.notice, places, claimed.prompt, listed, laid.note, this.told(run), run.github?.note ?? null, claimed.chat?.channel === true ? CHANNEL_NOTE : null].filter((part) => part !== null && part !== "").join("\n\n");
      end = await this.follow(run, managed, prompt);
      text = run.said.final;
      if (end.outcome === "succeeded" && !run.cancelled && !this.closing) {
        const mend = await stay.mend();
        if (mend !== null && !run.cancelled && !this.closing) await this.follow(run, managed, mend, MEND_MS);
      }
    } catch (error) {
      if (!run.abort.signal.aborted) end = await this.broke(error, claimed.cwd, run.mask);
    } finally {
      if (this.closing && !run.cancelled && end.outcome !== "succeeded") end = failure("daemon_shutdown", "the daemon was shutting down");
      run.revoke?.();
      const resetting = end.error?.code === "provider_quota" && !run.cancelled ? this.resetsAt(run, managed) : null;
      try {
        if (managed !== null) {
          if (run.handle?.kind === "local") tree = await descendants(run.handle.pid);
          await this.release(managed);
          managed.setRunSettings(null);
          managed.setRunAuthor(null);
          managed.setRunGithub(null);
          managed.setRunServers(null);
          killPids(tree);
          this.stopping.delete(managed.id);
          run.handle = null;
        }
      } catch (error) {
        this.warn(`team run ${claimed.run}: could not clear its processes: ${describeError(error)}`);
      }
      try {
        await run.servers?.close();
        await run.github?.close();
        this.files?.remove(claimed.run);
      } catch (error) {
        this.warn(`team run ${claimed.run}: could not remove what it was given: ${describeError(error)}`);
      }
      await this.launches?.runEnding(claimed.run).catch((error: unknown) => this.warn(`team run ${claimed.run}: could not read its launches: ${describeError(error)}`));
      let handover: TeamHandover | null = null;
      if (run.place !== null) {
        await run.place.stop();
        run.repositories = await run.place.report();
        await run.place.end();
      }
      if (stay !== null) {
        const left = await stay.leave({ clean: managed === null || managed.exit?.agentConfirmedDead === true });
        if (claimed.cwd !== null && claimed.mode === "worktree") handover = toldHandover(left, stay.origin);
        if (left.error !== null && end.outcome === "succeeded") end = failure(left.error.code, hidden(left.error.message, claimed.cwd === null ? [] : [claimed.cwd]));
      }
      const retryAt = resetting === null ? null : await (this.yieldSlot(run), resetting);
      if (retryAt !== null && end.error !== null && end.error.code === "provider_quota") end = { ...end, error: { ...end.error, retryAt } };
      if (!run.orphaned) this.finish(run, end, text ?? run.said.final, handover);
      else if (run.grace !== null) clearTimeout(run.grace);
      this.yieldSlot(run);
      this.changed();
    }
  }

  private async resetsAt(run: Run, managed: ManagedSession | null): Promise<number | null> {
    const ask = this.quota;
    if (ask === null || this.over.signal.aborted) return null;
    const option = managed?.snapshot().agentConfig.options.find((one) => one.category === "model");
    const chosen = option?.choices.find((one) => one.value === option.value);
    const names = [run.claimed.settings?.model, typeof option?.value === "string" ? option.value : null, chosen?.resolved, chosen?.name, option?.value === "default" ? chosen?.description : null];
    const model = names.filter((name) => typeof name === "string" && name !== "").join(" ") || null;
    const gaveUp = new AbortController();
    const signal = AbortSignal.any([this.over.signal, gaveUp.signal]);
    const timer = setTimeout(() => gaveUp.abort(), this.resetWaitMs);
    const ended = new Promise<null>((resolve) => signal.addEventListener("abort", () => resolve(null), { once: true }));
    try {
      const at = await Promise.race([ask(run.claimed.harness, { model, env: run.claimed.settings?.env ?? {} }, signal), ended]);
      return at !== null && Number.isSafeInteger(at) && at >= 0 ? at : null;
    } catch (error) {
      this.warn(`team run ${run.claimed.run}: when its limit resets could not be read: ${describeError(error)}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private placeOf(run: Run): TaskPlace {
    const { claimed } = run;
    const about = (claimed.task ?? claimed.chat ?? claimed.doc ?? claimed.fire)!;
    const kind: PlaceOwner["kind"] = claimed.task !== null ? "task" : claimed.chat !== undefined ? "chat" : claimed.doc !== undefined ? "doc" : "fire";
    return this.folders.work.place(
      { workspace: claimed.workspace, agent: claimed.agent.id, kind, id: about.id, number: about.number, run: claimed.run },
      {
        repositories: claimed.repositories ?? [],
        agentName: claimed.agent.name,
        env: () => run.github?.env ?? {},
        https: (url) => run.github?.https(url) ?? null,
        hide: (text) => run.mask?.text(text) ?? text,
      },
    );
  }

  private async ownFolder(run: Run, onWait: (wait: FolderWait) => void): Promise<FolderStay> {
    const place = (run.place = this.placeOf(run));
    const folder = await place.folder(run.abort.signal, (by) => onWait({ folder: run.claimed.agent.name, by }));
    const nothing: Handover = { branch: null, commits: 0, leftovers: null, kept: null, error: null };
    return { cwd: folder, root: folder, notice: null, origin: null, leave: () => Promise.resolve(nothing), mend: () => Promise.resolve(null) };
  }

  private reposOf(place: TaskPlace): (args: Record<string, unknown>) => Promise<Record<string, unknown>> {
    return async (args) => {
      const { url, ref, folders, fresh } = args;
      const text = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 2_048;
      if (!text(url)) throw new RepoError("url is needed: the repository's address, or its host/owner/name");
      if (ref !== undefined && ref !== null && !text(ref)) throw new RepoError("ref is a branch, a tag or a commit");
      if (folders !== undefined && folders !== null && !(Array.isArray(folders) && folders.length <= 100 && folders.every(text))) throw new RepoError("folders is a list of paths inside the repository");
      if (fresh !== undefined && fresh !== null && typeof fresh !== "boolean") throw new RepoError("fresh is true or false");
      const ask: Ask = { url, ref: (ref as string | null | undefined) ?? null, folders: (folders as string[] | null | undefined) ?? null, fresh: fresh === true };
      const got = await place.get(ask, REPO_WAIT_MS);
      return got === null ? { waiting: "still getting it: call team_repo_get again with the same arguments" } : { ...got };
    };
  }

  private async lay(run: Run): Promise<{ note: string }> {
    const { claimed } = run;
    const skills = claimed.skills ?? [];
    const servers = claimed.servers ?? [];
    if (this.files === null || this.tools === null) {
      if (skills.length + servers.length > 0) throw new Error("this machine takes no skills or tool servers");
      return { note: "" };
    }
    const tools = this.tools;
    const laid = await this.files.lay(claimed.run, skills, (skillId) => tools.bundle(claimed, skillId, run.abort.signal));
    run.given = laid.given;
    if (servers.length > 0) {
      const made = RunServers.create({ servers, folder: await this.files.folder(claimed.run), gateway: (serverId, message, signal) => tools.gateway(claimed, serverId, message, signal) });
      run.servers = made;
      run.abort.signal.addEventListener("abort", () => void made.close(), { once: true });
      if (run.abort.signal.aborted) void made.close();
    }
    return laid;
  }

  private async signIn(run: Run, cwd: string): Promise<RunGithub | null> {
    const { claimed } = run;
    const [files, tools, mask] = [this.files, this.tools, run.mask];
    if (claimed.github !== true || files === null || tools === null || mask === null) return null;
    if (!readsRunConfig(await gitVersion())) {
      run.given?.not.push({ name: "GitHub", why: "git_too_old" });
      return null;
    }
    try {
      return await RunGithub.start({
        folder: join(await files.folder(claimed.run), "github"),
        cwd,
        addresses: (claimed.repositories ?? []).map((one) => one.url),
        ask: (signal) => tools.github(claimed, signal),
        secret: (key) => mask.add(key),
        env: { ...agentEnv(), ...claimed.settings?.env },
        signal: run.abort.signal,
        clock: this.clock,
        onWarning: (detail) => this.warn(`team run ${claimed.run}: ${detail}`),
      });
    } catch (error) {
      if (!run.abort.signal.aborted) {
        run.given?.not.push({ name: "GitHub", why: "github_unavailable" });
        this.warn(`team run ${claimed.run}: no keys to GitHub: ${mask.text(describeError(error))}`);
      }
      return null;
    }
  }

  private told(run: Run): string {
    const offered = new Set(run.servers?.offered ?? []);
    const names = run.servers?.names ?? [];
    const left = names.filter((name) => !offered.has(name));
    if (run.given !== null) {
      run.given.servers = names.filter((name) => offered.has(name));
      run.given.not.push(...left.map((name) => ({ name, why: "tools_unsupported" })));
    }
    return left.length === 0 ? "" : `The tools of these servers are not available to this agent here: ${left.join(", ")}.`;
  }

  private async effort(managed: ManagedSession, wanted: string | null): Promise<string | null> {
    if (wanted === null) return null;
    const option = managed.snapshot().agentConfig.options.find((one) => one.category === "thought_level");
    if (option === undefined) return "this agent offers no choice of effort on this machine";
    if (option.value === wanted) return null;
    const result = await managed.setConfigOption(option.id, wanted);
    return result.kind === "ok" ? null : `this agent does not offer the effort ${JSON.stringify(wanted)} on this machine`;
  }

  private async broke(error: unknown, path: string | null, mask: Mask | null): Promise<TurnEnd> {
    const said = describeError(error);
    if (error instanceof ModelNotPinnedError) return failure("model_not_pinned", mask?.text(said) ?? said);
    if (!(error instanceof FolderError)) {
      const carried = error as { code?: unknown; data?: unknown };
      const reason = failureReason({ text: said, error: { code: carried?.code, data: carried?.data } });
      return failure(reason === "agent_error" ? "start_failed" : reason, mask?.text(said) ?? said);
    }
    return failure(error.code, hidden(error.message, path === null ? [] : [path, await real(path)]));
  }

  private async open(run: Run, cwd: string): Promise<ManagedSession> {
    const { claimed } = run;
    const earlier = claimed.resume === null ? undefined : this.registry.get(claimed.resume);
    const github = run.github === null || run.mask === null ? null : { env: run.github.env, mask: run.mask };
    const author = claimed.author?.name || claimed.author?.email ? claimed.author : (run.github?.bot ?? null);
    if (earlier !== undefined) {
      const fits = earlier.agent === claimed.harness && (await samePath(earlier.requestedCwd, cwd)) === true;
      const busy = (): boolean => earlier.hasLiveBackgroundWork || earlier.hasLiveRun;
      const unsettled = (): boolean => earlier.hasMessageUnderWay || earlier.snapshot().resume?.state === "running" || ["starting", "running", "stopping"].includes(earlier.status);
      while (fits && !busy() && unsettled()) await pause(LOOK_EVERY_MS, null, { signal: run.abort.signal });
      if (fits && !busy() && earlier.parkable(Date.now(), 0)) void this.release(earlier);
      await this.stopping.get(earlier.id);
      run.abort.signal.throwIfAborted();
      if (fits && earlier.resumable) {
        earlier.setRunSettings(claimed.settings ?? null);
        earlier.setRunAuthor(author);
        earlier.setRunGithub(github);
        earlier.setRunServers(run.servers);
        earlier.teamChannel = claimed.chat?.channel === true;
        earlier.teamImport = claimed.squadImport === true;
        try {
          await earlier.resume();
          return earlier;
        } catch (error) {
          const why = describeError(error);
          this.warn(`${earlier.id}: not resumed for team run ${claimed.run}: ${run.mask?.text(why) ?? why}`);
          earlier.setRunSettings(null);
          earlier.setRunAuthor(null);
          earlier.setRunGithub(null);
          earlier.setRunServers(null);
          void this.release(earlier);
        }
      }
    }
    return this.registry.create({ agent: claimed.harness as AgentId, cwd, worktree: "never", origin: "team", teamRun: true, teamChat: claimed.chat !== undefined, teamDoc: claimed.doc !== undefined, teamChannel: claimed.chat?.channel === true, teamBuilder: claimed.builder !== undefined, teamImport: claimed.squadImport === true, runSettings: claimed.settings ?? null, runAuthor: author, runGithub: github, runServers: run.servers });
  }

  private follow(run: Run, managed: ManagedSession, prompt: string, limitMs?: number): Promise<TurnEnd> {
    return new Promise((resolve) => {
      let said: string | null = null;
      let data: unknown;
      const running = new Set<string>();
      let quiet = 0;
      let wall = this.clock();
      let mono = this.monotonic();
      let prompted = false;
      let over = false;
      const offs: (() => void)[] = [];
      const meter = managed.meter;
      const before = { spentUsd: meter?.spentUsd ?? 0, unpriced: meter?.unpriced ?? 0 };
      let ended = false;
      let answered = false;
      let closing = false;
      run.steered = false;
      let unkept = false;
      const settle = (end: TurnEnd): void => {
        if (over) return;
        over = true;
        run.settle = null;
        for (const off of offs) off();
        const spent = (meter?.spentUsd ?? 0) - before.spentUsd;
        run.spent.costUsd += spent;
        if (prompted && !ended) run.spent.tokensLost = true;
        if ((meter?.unpriced ?? 0) > before.unpriced || (prompted && !ended && spent === 0)) run.spent.costLost = true;
        resolve(end);
      };
      const gone = (stopReason?: string): void => {
        if (over) return;
        managed.log.flush();
        if (over) return;
        if (closing) return settle({ outcome: "succeeded", error: null });
        if (managed.status === "stopping" && !managed.terminal) return;
        const why = said ?? (stopReason === undefined ? undefined : `the agent's turn ended with ${stopReason}`) ?? managed.exit?.detail ?? "the agent stopped before its turn ended";
        const reason = failureReason({ text: why, error: data, stopReason });
        settle(failure(reason === "agent_error" && managed.terminal ? "agent_exited" : reason, why));
      };
      const look = (snapshot: SessionSnapshot): void => {
        if (over) return;
        if (snapshot.pendingPermissions.length + snapshot.pendingElicitations.length > 0) quiet = 0;
        for (const asked of snapshot.pendingPermissions) managed.answerPermission(asked.permissionId, { decision: "allow" });
        for (const asked of snapshot.pendingElicitations) managed.answerElicitation(asked.elicitationId, { cancel: true });
        if (prompted && (managed.terminal || snapshot.turn === null)) setImmediate(() => gone());
      };
      const later = (snapshot: SessionSnapshot): void => {
        setImmediate(() => {
          try {
            look(snapshot);
          } catch (error) {
            this.warn(`team run ${run.claimed.run}: ${describeError(error)}`);
          }
        });
      };
      offs.push(
        managed.log.subscribe((stored) => {
          try {
            const { ts } = stored;
            const event = saidOf(stored);
            if (event !== stored.event && !unkept) {
              unkept = true;
              this.warn(`team run ${run.claimed.run}: ${stored.event.type === "error" ? stored.event.message : "an event could not be stored"}`);
            }
            quiet = 0;
            if (event.type === "tool_call" || event.type === "tool_call_update") {
              if (event.status === "completed" || event.status === "failed") running.delete(event.toolCallId);
              else if (event.type === "tool_call" || event.status === "in_progress") running.add(event.toolCallId);
            }
            if (event.type === "text") answered = event.role === "agent" && !event.thought;
            else if (event.type === "tool_call" || event.type === "prompt") answered = false;
            run.said.add(event);
            for (const passed of run.outgoing.pass(event)) {
              const told = runEvent(passed);
              if (told === null || run.orphaned) continue;
              run.events.push({ seq: ++run.seq, at: ts, ...told });
              this.changed();
            }
            if (event.type === "error") {
              said = event.message;
              data = event.data;
            }
            if (event.type !== "turn_end") return;
            ended = true;
            if (event.models === undefined) run.spent.tokensLost = true;
            else counted(run.spent, event.models);
            if (event.stopReason === "end_turn" || closing) settle({ outcome: "succeeded", error: null });
            else if (event.stopReason === "cancelled") settle({ outcome: "cancelled", error: null });
            else {
              const why = said ?? `the agent's turn ended with ${event.stopReason}`;
              const reason = failureReason({ text: why, error: data, stopReason: event.stopReason });
              if (reason === "agent_error") setImmediate(() => gone(event.stopReason));
              else settle(failure(reason, why));
            }
          } catch (error) {
            this.warn(`team run ${run.claimed.run}: ${describeError(error)}`);
          }
        }),
        managed.watch(later),
      );
      const watch = (): void => {
        const [nowWall, nowMono] = [this.clock(), this.monotonic()];
        quiet += Math.max(0, Math.min(nowWall - wall, nowMono - mono));
        [wall, mono] = [nowWall, nowMono];
        if (run.steered && answered && prompted && !over && running.size === 0 && quiet >= STEERED_SILENCE_MS) {
          run.steered = false;
          closing = true;
          return void managed.cancelTurn().catch(() => undefined);
        }
        const limit = running.size > 0 ? this.watchdog.toolMs : this.watchdog.idleMs;
        if (over || !prompted || limit <= 0 || quiet < limit) return;
        const snapshot = managed.snapshot();
        if (snapshot.pendingPermissions.length + snapshot.pendingElicitations.length > 0) return void (quiet = 0);
        void managed.cancelTurn().catch(() => undefined);
        settle(failure("idle_watchdog", `the agent said nothing for ${Math.round(limit / 60_000)} minutes, so it was stopped`));
      };
      const timer = setInterval(() => {
        watch();
        later(managed.snapshot());
      }, LOOK_EVERY_MS);
      offs.push(() => clearInterval(timer));
      run.settle = () => settle({ outcome: "cancelled", error: null });
      if (limitMs !== undefined) {
        const limit = setTimeout(() => {
          void managed.cancelTurn().catch(() => undefined);
          settle(failure("timed_out", "the agent did not finish in time"));
        }, limitMs);
        offs.push(() => clearTimeout(limit));
      }

      const result = managed.prompt(prompt, [], "plugin");
      if (result.kind !== "accepted") settle(failure("not_accepted", `the agent did not take the prompt (${result.kind})`));
      prompted = true;
    });
  }
}
