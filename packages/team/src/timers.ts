import type pg from "pg";
import { CALLS_KEPT_MS } from "./accounts.js";
import { dropBodies, dueSchedules, failSchedule, monitor, runSchedule } from "./autopilots.js";
import type { Feed } from "./feed.js";
import type { Env } from "./firings.js";
import { dueCheckins, runCheckin } from "./checkins.js";
import { dueWakeups, failWakeup, runWakeup } from "./wakeups.js";
import { dueChatWakeups, failChatWakeup, runChatWakeup } from "./chatwakeups.js";

export interface TimerOptions {
  pool: pg.Pool;
  feed: Feed;
  env: Env;
  tickMs: number;
  onWarning: (message: string) => void;
  /** Asks its Git servers on its own, so that a slow one holds nothing here back. */
  git: { kick(): void };
  /** Likewise: it speaks to providers. */
  apps: { kick(): void };
}

const FIRST_LOOK_MS = 60_000;
const DAY_MS = 24 * 60 * 60_000;

/** Runs what has fallen due by `feed.now()`, one pass at a time; a write that made something due asks for another. */
export class Timers {
  private passing: Promise<void> | null = null;
  private again = false;
  private stopped = false;
  private lookAt: number;
  private wokenTo = 0;
  private readonly startedAt: number;
  private readonly every: NodeJS.Timeout;

  private constructor(private readonly options: TimerOptions) {
    this.startedAt = options.feed.now();
    this.lookAt = this.startedAt + FIRST_LOOK_MS;
    this.every = setInterval(() => this.kick(), options.tickMs);
    options.feed.onDue = () => this.kick();
  }

  static start(options: TimerOptions): Timers {
    const timers = new Timers(options);
    timers.kick();
    return timers;
  }

  private kick(): void {
    if (this.stopped) return;
    if (this.passing !== null) {
      this.again = true;
      return;
    }
    this.passing = this.pass()
      .catch((error: unknown) => this.options.onWarning(`timers: ${String(error)}`))
      .then(() => {
        this.passing = null;
        const more = this.again;
        this.again = false;
        if (more) this.kick();
      });
  }

  private async pass(): Promise<void> {
    const { pool, feed, env, onWarning } = this.options;
    this.options.git.kick();
    this.options.apps.kick();
    await this.wake();
    for (const due of await dueSchedules(pool, feed.now())) {
      if (this.stopped) return;
      try {
        await runSchedule(feed, due.id, due.workspaceId, env, this.startedAt);
      } catch (error) {
        onWarning(`schedule ${due.id}: ${String(error)}`);
        await failSchedule(feed, due.id, due.workspaceId, error);
      }
    }
    for (const due of await dueWakeups(pool, feed.now())) {
      if (this.stopped) return;
      try {
        await runWakeup(feed, due.id, due.workspaceId, env.tell);
      } catch (error) {
        onWarning(`wake-up ${due.id}: ${String(error)}`);
        await failWakeup(feed, due.id, error);
      }
    }
    for (const due of await dueChatWakeups(pool, feed.now())) {
      if (this.stopped) return;
      try {
        await runChatWakeup(feed, due.id, due.workspaceId, env.tell);
      } catch (error) {
        onWarning(`chat wake-up ${due.id}: ${String(error)}`);
        await failChatWakeup(feed, due.id);
      }
    }
    for (const due of await dueCheckins(pool, feed.now())) {
      if (this.stopped) return;
      try {
        await runCheckin(feed, due.projectId, due.workspaceId, env, this.startedAt);
      } catch (error) {
        onWarning(`check-in ${due.projectId}: ${String(error)}`);
      }
    }
    if (feed.now() < this.lookAt) return;
    this.lookAt = feed.now() + DAY_MS;
    await monitor(feed, pool);
    await dropBodies(pool, feed.now());
    await pool.query("DELETE FROM app_calls WHERE at <= $1", [feed.now() - CALLS_KEPT_MS]);
  }

  /** The machines of runs whose pause, or whose agent's hold, has ended since the last look. */
  private async wake(): Promise<void> {
    const { pool, feed, env } = this.options;
    const now = feed.now();
    const paused = await pool.query("SELECT DISTINCT machine_id FROM runs WHERE status = 'queued' AND not_before > $1 AND not_before <= $2", [this.wokenTo, now]);
    const freed = await pool.query("SELECT id, machine_id FROM agents WHERE held_code IS NOT NULL AND held_until > $1 AND held_until <= $2", [this.wokenTo, now]);
    this.wokenTo = now;
    for (const row of [...paused.rows, ...freed.rows]) env.tell.notify(row.machine_id);
    for (const row of freed.rows) env.tell.agentChanged?.(row.id);
  }

  async close(): Promise<void> {
    this.stopped = true;
    clearInterval(this.every);
    await this.passing;
  }
}
