export type Curve = (p: number) => number;

export function bezier(x1: number, y1: number, x2: number, y2: number): Curve {
  const at = (a: number, b: number, t: number): number => 3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t;
  return (p) => {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    let low = 0;
    let high = 1;
    let t = p;
    for (let step = 0; step < 16; step += 1) {
      if (at(x1, x2, t) < p) low = t;
      else high = t;
      t = (low + high) / 2;
    }
    return at(y1, y2, t);
  };
}

export interface Track {
  who: string;
  from: number;
  to: number;
  a: number;
  b: number;
  curve: Curve;
}

export function compile(tracks: readonly Track[]): (who: string, time: number) => number {
  const held = new Map<string, Track[]>();
  for (const one of [...tracks].sort((a, b) => a.from - b.from)) held.set(one.who, [...(held.get(one.who) ?? []), one]);
  return (who, time) => {
    const own = held.get(who);
    let value = own?.[0]?.a ?? 0;
    for (const one of own ?? []) {
      if (time <= one.from) break;
      value = time >= one.to ? one.b : one.a + (one.b - one.a) * one.curve((time - one.from) / (one.to - one.from));
    }
    return value;
  };
}

const LONGEST_STEP_MS = 50;
const LOOK_EVERY_MS = 200;

export class Player {
  private time = 0;
  private last: number | null = null;
  private frame = 0;
  private looked = -Infinity;
  private covered = false;
  private readonly watch: IntersectionObserver;

  private constructor(private readonly element: Element, private readonly length: number, private readonly draw: (time: number) => void) {
    this.watch = new IntersectionObserver((entries) => (entries.at(-1)?.isIntersecting === true ? this.run() : this.halt()));
    this.watch.observe(element);
    document.addEventListener("visibilitychange", this.forget);
  }

  static start(element: Element, length: number, draw: (time: number) => void): () => void {
    const player = new Player(element, length, draw);
    return () => player.stop();
  }

  private readonly forget = (): void => {
    this.last = null;
  };

  private readonly tick = (now: number): void => {
    if (now - this.looked > LOOK_EVERY_MS) {
      this.looked = now;
      this.covered = [...document.querySelectorAll('[aria-modal="true"]')].some((one) => !one.contains(this.element));
    }
    if (!this.covered) {
      if (this.last !== null) this.time = (this.time + Math.min(now - this.last, LONGEST_STEP_MS) / 1000) % this.length;
      this.draw(this.time);
    }
    this.last = now;
    this.frame = requestAnimationFrame(this.tick);
  };

  private run(): void {
    if (this.frame !== 0) return;
    this.last = null;
    this.frame = requestAnimationFrame(this.tick);
  }

  private halt(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private stop(): void {
    this.halt();
    this.watch.disconnect();
    document.removeEventListener("visibilitychange", this.forget);
  }
}
