export const PULL = { max: 200, give: 0.55, quiet: 48, ended: 100, spring: 15, window: 64, least: 3, quick: 2, quickFall: 0.85, slowFall: 0.36, fresh: 1.5, freshBy: 0.4, still: 0.5, kept: 500 } as const;

type Heard = readonly [at: number, size: number];

export interface PullState {
  phase: "rest" | "pull" | "spring";
  x: number;
  from: number;
  speed: number;
  since: number;
  at: number;
  trail: readonly Heard[];
  born: number;
  peak: number;
  rate: number;
  floor: number;
  gliding: boolean;
  spent: boolean;
}

export const REST: PullState = { phase: "rest", x: 0, from: 0, speed: 0, since: 0, at: -Infinity, trail: [], born: 0, peak: 0, rate: 0, floor: Infinity, gliding: false, spent: false };

export function stretch(x: number): number {
  return x <= 0 ? 0 : PULL.max * (1 - 1 / ((x * PULL.give) / PULL.max + 1));
}

export function unstretch(d: number): number {
  const part = Math.min(Math.max(d, 0), PULL.max - 1) / PULL.max;
  return ((1 / (1 - part) - 1) * PULL.max) / PULL.give;
}

function slope(x: number): number {
  const part = (x * PULL.give) / PULL.max + 1;
  return PULL.give / (part * part);
}

export function sprung(from: number, speed: number, elapsed: number): number {
  const t = Math.max(elapsed, 0) / 1000;
  return (from + (speed + PULL.spring * from) * t) * Math.exp(-PULL.spring * t);
}

function tamed(from: number, speed: number): number {
  let held = speed;
  while (held > 1 && sprung(from, held, (1000 * held) / (PULL.spring * (held + PULL.spring * from))) > PULL.max) held *= 0.9;
  return held;
}

export function isStep(event: { deltaMode: number; deltaY: number; wheelDeltaY?: number }): boolean {
  if (event.deltaMode !== 0) return true;
  const wheel = Math.abs(event.wheelDeltaY ?? 0);
  return wheel >= 120 && wheel % 120 === 0 && Math.abs(wheel - 3 * Math.abs(event.deltaY)) > 3;
}

export function offsetAt(state: PullState, now: number): number {
  if (state.phase === "rest") return 0;
  if (state.phase === "pull") return stretch(state.x);
  return Math.min(PULL.max, sprung(state.from, state.speed, now - state.since));
}

export function speedAt(trail: readonly Heard[], at: number): number {
  let newest = trail.length - 1;
  while (newest >= 0 && trail[newest]![0] > at) newest -= 1;
  if (newest < 0) return 0;
  const cut = Math.min(at - PULL.window, trail[newest - PULL.least]?.[0] ?? Infinity);
  let sum = 0;
  let before = trail[0]![0] - 16;
  let last = before;
  for (let i = 0; i <= newest; i += 1) {
    const [t, size] = trail[i]!;
    if (t > cut) {
      sum += size;
      last = t;
    } else before = t;
  }
  return sum / Math.max(last - before, 8);
}

type Read = Pick<PullState, "at" | "trail" | "born" | "peak" | "rate" | "floor" | "gliding" | "spent">;

function read(state: PullState, size: number, now: number): Read {
  if (now - state.at > PULL.ended) return { at: now, trail: [[now, size]], born: now, peak: 0, rate: 0, floor: Infinity, gliding: false, spent: false };
  const trail: Heard[] = [...state.trail.filter(([t]) => t > now - PULL.kept), [now, size]];
  const rate = speedAt(trail, now);
  const held = { at: now, trail, born: state.born, peak: state.peak, rate, floor: state.floor, gliding: state.gliding, spent: state.spent };
  if (state.gliding) {
    const floor = Math.min(state.floor, rate);
    if (rate > floor * PULL.fresh && rate - floor >= PULL.freshBy) return { ...held, born: now, peak: rate, floor: Infinity, gliding: false, spent: false };
    return { ...held, floor };
  }
  if (now - state.born < PULL.window) return held;
  const peak = Math.max(state.peak, rate);
  return { ...held, peak, gliding: rate < peak * (peak >= PULL.quick ? PULL.quickFall : PULL.slowFall) };
}

function released(state: PullState, from: number, speed: number, now: number): PullState {
  return { ...state, phase: "spring", x: 0, from, speed: tamed(from, speed), since: now, spent: state.gliding };
}

export function fed(state: PullState, size: number, now: number, end: boolean): PullState {
  const held = offsetAt(state, now);
  const heard = read(state, size, now);
  const next = { ...state, ...heard };
  if (!end) return { ...next, phase: "rest", x: 0 };
  if (!heard.gliding) {
    const x = (state.phase === "pull" ? state.x : unstretch(held)) + size;
    return { ...next, phase: "pull", x };
  }
  const rate = heard.rate * 1000;
  if (state.phase === "pull") return released(next, stretch(state.x + size), slope(state.x + size) * rate, now);
  if (state.phase === "spring" || heard.spent) return next;
  return released(next, 0, rate, now);
}

export function ticked(state: PullState, now: number): PullState {
  if (state.phase === "pull" && now - state.at > PULL.quiet) return released(state, stretch(state.x), 0, now);
  if (state.phase === "spring" && now - state.since > 100 && offsetAt(state, now) < PULL.still) return { ...state, phase: "rest", x: 0 };
  return state;
}
