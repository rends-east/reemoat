import { realpath } from "node:fs/promises";

import {
  TEAM_ERROR_MESSAGE_MAX_CHARS,
  TEAM_EVENTS_MAX,
  TEAM_HARNESSES_MAX,
  type TeamClaimedRun,
  type TeamEvent,
  type TeamHarness,
  type TeamHolding,
  type TeamMachineMessage,
  type TeamOutcome,
  type TeamRefusal,
  type TeamRunError,
} from "@reemoat/protocol";

import type { AgentId } from "../acp/agents.js";
import type { AgentHandle } from "../events.js";
import { describeError } from "../http.js";
import type { ManagedSession, SessionRegistry, SessionSnapshot } from "../registry.js";
import { runEvent, Said, storable } from "./events.js";
import { descendants, killPids } from "./killtree.js";

const DEFAULT_SLOTS = 4;
const CANCEL_GRACE_MS = 5_000;
const LOOK_EVERY_MS = 500;
const UNANSWERED_MS = 30_000;
const BATCH_BYTES = 3 * 1024 * 1024;

export interface TeamRunnerOptions {
  registry: SessionRegistry;
  slots?: number;
  onWarning?: (detail: string) => void;
}

interface Sent {
  id: string;
  kind: "run_started" | "run_events" | "run_finished";
  upto: number;
  at: number;
}

interface Finish {
  outcome: TeamOutcome;
  text: string;
  error: TeamRunError | null;
}

/** Events and the finish stay here until the server has acked them. */
interface Run {
  readonly claimed: TeamClaimedRun;
  readonly said: Said;
  managed: ManagedSession | null;
  handle: AgentHandle | null;
  events: TeamEvent[];
  seq: number;
  started: boolean;
  finish: Finish | null;
  sent: Sent | null;
  cancelled: boolean;
  grace: NodeJS.Timeout | null;
  /** Ends the wait on the turn. */
  settle: (() => void) | null;
  /** The server no longer wants to hear of it. */
  orphaned: boolean;
  released: boolean;
}

function newRun(claimed: TeamClaimedRun): Run {
  return {
    claimed,
    said: new Said(),
    managed: null,
    handle: null,
    events: [],
    seq: 0,
    started: false,
    finish: null,
    sent: null,
    cancelled: false,
    grace: null,
    settle: null,
    orphaned: false,
    released: false,
  };
}

type TurnEnd = { outcome: TeamOutcome; error: TeamRunError | null };

function failure(code: string, message: string): TurnEnd {
  return { outcome: "failed", error: { code, message: storable(message).slice(0, TEAM_ERROR_MESSAGE_MAX_CHARS) } };
}

async function real(path: string): Promise<string> {
  return realpath(path).catch(() => path);
}

export class TeamRunner {
  private readonly registry: SessionRegistry;
  private readonly slots: number;
  private readonly warn: (detail: string) => void;
  private readonly runs = new Map<string, Run>();
  private readonly stopping = new Map<string, Promise<void>>();
  /** By run id, resolved once no agent of it is left here; it outlives the run's own entry. */
  private readonly alive = new Map<string, Promise<void>>();
  private readonly listeners = new Set<() => void>();
  private messages = 0;

  constructor(options: TeamRunnerOptions) {
    this.registry = options.registry;
    this.slots = options.slots ?? DEFAULT_SLOTS;
    this.warn = options.onWarning ?? (() => {});
  }

  get free(): number {
    let busy = 0;
    for (const run of this.runs.values()) if (!run.released) busy += 1;
    return Math.max(0, this.slots - busy);
  }

  /** Told when there may be something to send, or a slot came free. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  holding(): TeamHolding[] {
    return [...this.runs.values()].filter((run) => !run.orphaned).map((run) => ({ run: run.claimed.run, attempt: run.claimed.attempt }));
  }

  async harnesses(): Promise<TeamHarness[]> {
    const offered = await this.registry.sessionRuntime.availability();
    return offered.filter((one) => one.available).slice(0, TEAM_HARNESSES_MAX).map((one) => ({ id: one.id, name: one.displayName }));
  }

  take(claimed: TeamClaimedRun): void {
    const held = this.runs.get(claimed.run);
    if (held !== undefined && held.claimed.attempt >= claimed.attempt) return;
    if (held !== undefined) this.abandon(held);
    const run = newRun(claimed);
    this.runs.set(claimed.run, run);
    // An earlier attempt's agent works in the same folder, so this one waits until it is gone.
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

  /** What is to be sent now: one message a run at a time, so the server sees each run's in order. */
  outbox(): TeamMachineMessage[] {
    const now = Date.now();
    const out: TeamMachineMessage[] = [];
    for (const run of this.runs.values()) {
      if (run.orphaned || (run.sent !== null && now - run.sent.at < UNANSWERED_MS)) continue;
      const message = this.next(run, `${++this.messages}`);
      if (message !== null) out.push(message);
    }
    return out;
  }

  /** The socket went: whatever was not answered is said again. */
  unsent(): void {
    for (const run of this.runs.values()) run.sent = null;
  }

  ack(id: string, refused?: TeamRefusal, last?: number): void {
    const run = [...this.runs.values()].find((one) => one.sent?.id === id);
    if (run === undefined) return;
    const sent = run.sent!;
    run.sent = null;
    if (refused === "gap" && last !== undefined) {
      run.events = run.events.filter((event) => event.seq > last);
      // What the server lacks is gone: the finish still has to arrive.
      if (run.events[0] !== undefined && run.events[0].seq !== last + 1) run.events = [];
    } else if (refused !== undefined) {
      this.warn(`team run ${run.claimed.run}: the server refused ${sent.kind} as ${refused}`);
      this.abandon(run);
    } else if (sent.kind === "run_started") {
      run.started = true;
    } else if (sent.kind === "run_events") {
      run.events = run.events.filter((event) => event.seq > sent.upto);
    } else {
      this.runs.delete(run.claimed.run);
      run.orphaned = true;
    }
    this.changed();
  }

  private next(run: Run, id: string): TeamMachineMessage | null {
    const { run: runId, attempt } = run.claimed;
    const send = (kind: Sent["kind"], upto = 0): void => void (run.sent = { id, kind, upto, at: Date.now() });
    if (run.managed !== null && !run.started) {
      send("run_started");
      return { type: "run_started", id, run: runId, attempt, session: run.managed.id };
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
    if (this.runs.get(run.claimed.run) === run) this.runs.delete(run.claimed.run);
    this.stop(run);
  }

  private stop(run: Run): void {
    if (run.finish !== null || run.cancelled) return;
    run.cancelled = true;
    run.grace = setTimeout(() => {
      void this.kill(run).catch((error: unknown) => this.warn(`team run ${run.claimed.run}: could not kill its agent: ${describeError(error)}`));
    }, CANCEL_GRACE_MS);
    void run.managed?.cancelTurn().catch(() => undefined);
  }

  private async kill(run: Run): Promise<void> {
    if (run.finish !== null) return;
    const handle = run.handle;
    const tree = handle?.kind === "local" ? await descendants(handle.pid) : [];
    try {
      if (run.managed !== null) {
        // Stopped first, so the death that follows is not read as a crash worth a restart.
        void this.release(run.managed);
        await this.registry.sessionRuntime.kill(handle, "SIGKILL");
        killPids(tree);
      }
    } finally {
      run.settle?.();
      this.finish(run, { outcome: "cancelled", error: null });
    }
  }

  private finish(run: Run, end: TurnEnd): void {
    if (run.finish !== null) return;
    if (run.grace !== null) clearTimeout(run.grace);
    run.finish = run.cancelled ? { outcome: "cancelled", text: run.said.final, error: null } : { ...end, text: run.said.final };
    this.changed();
  }

  /** Parked: the process is given up and the conversation can still be resumed. */
  private release(managed: ManagedSession): Promise<void> {
    const stopped = managed.stop("parked").catch((error: unknown) => this.warn(`${managed.id}: could not be stopped: ${describeError(error)}`));
    this.stopping.set(managed.id, stopped);
    return stopped;
  }

  private async execute(run: Run): Promise<void> {
    let managed: ManagedSession | null = null;
    try {
      // Given up while it waited its turn.
      if (run.finish !== null || run.orphaned) return;
      managed = await this.open(run.claimed);
      // Cancelled and finished while it was starting.
      if (run.finish !== null) return;
      run.managed = managed;
      run.handle = managed.agentHandle;
      this.changed();
      if (run.cancelled) this.finish(run, { outcome: "cancelled", error: null });
      else this.finish(run, await this.follow(run, managed));
    } catch (error) {
      this.finish(run, failure("start_failed", describeError(error)));
    } finally {
      if (managed !== null) {
        await this.release(managed);
        this.stopping.delete(managed.id);
      }
      run.released = true;
      this.changed();
    }
  }

  private async open(claimed: TeamClaimedRun): Promise<ManagedSession> {
    const earlier = claimed.resume === null ? undefined : this.registry.get(claimed.resume);
    if (earlier !== undefined) {
      await this.stopping.get(earlier.id);
      if (earlier.resumable && earlier.agent === claimed.harness && (await real(earlier.requestedCwd)) === (await real(claimed.cwd))) {
        try {
          await earlier.resume();
          return earlier;
        } catch (error) {
          this.warn(`${earlier.id}: not resumed for team run ${claimed.run}: ${describeError(error)}`);
          void this.release(earlier);
        }
      }
    }
    return this.registry.create({ agent: claimed.harness as AgentId, cwd: claimed.cwd, origin: "team", teamRun: true });
  }

  private follow(run: Run, managed: ManagedSession): Promise<TurnEnd> {
    return new Promise((resolve) => {
      let said: string | null = null;
      let prompted = false;
      let over = false;
      const offs: (() => void)[] = [];
      const settle = (end: TurnEnd): void => {
        if (over) return;
        over = true;
        run.settle = null;
        for (const off of offs) off();
        resolve(end);
      };
      /** The turn is gone and no turn_end said how. */
      const gone = (): void => {
        if (over) return;
        managed.log.flush();
        if (over) return;
        settle(failure(managed.terminal ? "agent_exited" : "agent_error", said ?? managed.exit?.detail ?? "the agent stopped before its turn ended"));
      };
      const look = (snapshot: SessionSnapshot): void => {
        if (over) return;
        for (const asked of snapshot.pendingPermissions) managed.answerPermission(asked.permissionId, { decision: "allow" });
        // Nobody is there to answer a question, and an unanswered one holds the turn for ever.
        for (const asked of snapshot.pendingElicitations) managed.answerElicitation(asked.elicitationId, { cancel: true });
        if (prompted && (managed.terminal || snapshot.turn === null)) setImmediate(gone);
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
        managed.log.subscribe(({ ts, event }) => {
          try {
            run.said.add(event);
            const told = runEvent(event);
            if (told !== null && !run.orphaned) {
              run.events.push({ seq: ++run.seq, at: ts, ...told });
              this.changed();
            }
            if (event.type === "error") said = event.message;
            if (event.type !== "turn_end") return;
            if (event.stopReason === "end_turn") settle({ outcome: "succeeded", error: null });
            else if (event.stopReason === "cancelled") settle({ outcome: "cancelled", error: null });
            else settle(failure(event.stopReason, said ?? `the agent's turn ended with ${event.stopReason}`));
          } catch (error) {
            this.warn(`team run ${run.claimed.run}: ${describeError(error)}`);
          }
        }),
        managed.watch(later),
      );
      const timer = setInterval(() => later(managed.snapshot()), LOOK_EVERY_MS);
      offs.push(() => clearInterval(timer));
      run.settle = () => settle({ outcome: "cancelled", error: null });

      // "plugin": no person sent it, so none of the notes written for one is added.
      const result = managed.prompt(run.claimed.prompt, [], "plugin");
      if (result.kind !== "accepted") settle(failure("not_accepted", `the agent did not take the prompt (${result.kind})`));
      prompted = true;
    });
  }
}
