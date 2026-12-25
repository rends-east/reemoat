/** Feed events held until the next frame and applied together; no React, so the checks can run it. */
import type { FeedEvent } from "./types";

/** Asks for `run` to be called once; the answer takes that back. */
export type Schedule = (run: () => void) => () => void;

// A hidden tab has no frames, so a timer stands beside the frame.
const HIDDEN_MS = 200;

export const nextFrame: Schedule = (run) => {
  let done = false;
  const once = (): void => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    run();
  };
  const timer = setTimeout(once, HIDDEN_MS);
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(once);
  return () => {
    done = true;
    clearTimeout(timer);
  };
};

export class FeedQueue {
  private waiting: FeedEvent[] = [];
  private cancel: (() => void) | null = null;

  private constructor(
    private readonly apply: (events: FeedEvent[]) => void,
    private readonly schedule: Schedule,
  ) {}

  static create(apply: (events: FeedEvent[]) => void, schedule: Schedule = nextFrame): FeedQueue {
    return new FeedQueue(apply, schedule);
  }

  push(event: FeedEvent): void {
    this.waiting.push(event);
    this.cancel ??= this.schedule(() => this.flush());
  }

  /** Applies what waits, now and in the order it came. */
  flush(): void {
    if (this.waiting.length === 0) return;
    this.cancel?.();
    this.cancel = null;
    const events = this.waiting;
    this.waiting = [];
    this.apply(events);
  }

  drop(): void {
    this.cancel?.();
    this.cancel = null;
    this.waiting = [];
  }
}
