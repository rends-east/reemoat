import { describeError } from "./http.js";
import { IDLE_PARK_SWEEP_MS } from "./registry.js";

const SLEPT_SWEEPS = 2;

export interface IdleParkOptions {
  park: () => Promise<string[]>;
  enabled?: () => boolean;
  reap?: (awakeSince: number | null) => readonly string[];
  reapEnabled?: () => boolean;
  schedule?: (fn: () => void, ms: number) => { cancel: () => void };
  sweepMs?: number;
  now?: () => number;
  onParked?: (ids: readonly string[]) => void;
  onAbandoned?: (ids: readonly string[]) => void;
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
    if (now - this.lastTick > SLEPT_SWEEPS * (this.options.sweepMs ?? IDLE_PARK_SWEEP_MS)) this.awakeSince = now;
    this.lastTick = now;
    if (!this.running) {
      this.running = true;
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
