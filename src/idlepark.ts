import { describeError } from "./http.js";
import { IDLE_PARK_SWEEP_MS } from "./registry.js";

const SLEPT_SWEEPS = 2;

// One clock for two sweeps, park before reap, so a turn abandoned this tick is not parked in it (Q2.224).
// Whether a session may go is ManagedSession.parkable's; this class only decides when to look.
export interface IdleParkOptions {
  park: () => Promise<string[]>;
  /** A thunk read at every tick, since the environment is read after construction; it gates park alone. */
  enabled?: () => boolean;
  /** Given when this machine last woke, null while it has not slept: silence is counted from there at the earliest (Q2.290). */
  reap?: (awakeSince: number | null) => readonly string[];
  reapEnabled?: () => boolean;
  schedule?: (fn: () => void, ms: number) => { cancel: () => void };
  sweepMs?: number;
  now?: () => number;
  /** Reported so an operator can tell a parked agent from a crashed one. */
  onParked?: (ids: readonly string[]) => void;
  onAbandoned?: (ids: readonly string[]) => void;
  /** A sweep that threw: said once, and again only after it has passed. */
  onWarning?: (detail: string) => void;
}

export class IdleParking {
  private timer: { cancel: () => void } | null = null;
  private stopped: Promise<void> | null = null;
  private running = false;
  private readonly failing = new Set<string>();
  private lastTick: number;
  private awakeSince: number | null = null;

  private constructor(private readonly options: IdleParkOptions) {
    this.lastTick = this.now();
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }

  /** Always armed: enabled is asked at every tick, not once. */
  static start(options: IdleParkOptions): IdleParking {
    const parking = new IdleParking(options);
    parking.arm();
    return parking;
  }

  shutdown(): Promise<void> {
    return (this.stopped ??= this.doShutdown());
  }

  private async doShutdown(): Promise<void> {
    this.timer?.cancel();
    this.timer = null;
    // An in-flight sweep is not awaited: shutdown stops every session anyway, and the first exit record wins.
  }

  private arm(): void {
    if (this.stopped !== null) return;
    const schedule =
      this.options.schedule ??
      ((fn, ms) => {
        const handle = setTimeout(fn, ms);
        handle.unref();
        return { cancel: () => clearTimeout(handle) };
      });
    this.timer = schedule(() => void this.tick(), this.options.sweepMs ?? IDLE_PARK_SWEEP_MS);
  }

  private async tick(): Promise<void> {
    this.timer = null;
    if (this.stopped !== null) return;
    const now = this.now();
    // Nothing ran for longer than two of these are ever apart: the machine slept, and what is silent now had no chance to speak.
    if (now - this.lastTick > SLEPT_SWEEPS * (this.options.sweepMs ?? IDLE_PARK_SWEEP_MS)) this.awakeSince = now;
    this.lastTick = now;
    // Skipped, not queued: guards an injected schedule that fires twice.
    if (!this.running) {
      this.running = true;
      // One try each: a throw in one sweep must not cost the other its turn.
      await this.sweep("parking idle sessions", async () => {
        if (!(this.options.enabled?.() ?? true)) return;
        const parked = await this.options.park();
        if (parked.length > 0) this.options.onParked?.(parked);
      });
      await this.sweep("giving up on wedged turns", () => {
        if (!(this.options.reapEnabled?.() ?? true)) return;
        const abandoned = this.options.reap?.(this.awakeSince) ?? [];
        if (abandoned.length > 0) this.options.onAbandoned?.(abandoned);
      });
      this.running = false;
    }
    this.arm();
  }

  /** A throw here would stop the timer arming. */
  private async sweep(name: string, run: () => void | Promise<void>): Promise<void> {
    try {
      await run();
      this.failing.delete(name);
    } catch (error) {
      if (this.failing.has(name)) return;
      this.failing.add(name);
      this.options.onWarning?.(`${name} failed: ${describeError(error)}`);
    }
  }
}
