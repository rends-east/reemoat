import { bezier, compile, type Curve, type Track } from "../player";

export const STAGE = { width: 460, height: 240 } as const;
export const WORLD = { width: 920, height: 480 } as const;

export interface Point {
  x: number;
  y: number;
}
export interface View {
  x: number;
  y: number;
  w: number;
}
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Part {
  move?: string;
  opacity?: number;
  clip?: string;
  dash?: number;
}
export type Parts = Record<string, Part>;
export interface Frame {
  parts: Parts;
  pointer: Point & { opacity: number; scale: number };
  ring: Point & { opacity: number; size: number };
}
export type Anchor = { world: readonly [number, number] } | { screen: readonly [number, number] };
export interface Move {
  from: number;
  to: number;
  at: Anchor;
  bend: number;
}

export const TOP = 22;
export const GREY = 0.15;
const CUT = 12.25;
export const raised = (view: View): View => ({ x: view.x, y: Math.max(view.y, TOP - (CUT * view.w) / STAGE.width), w: view.w });

export const move = bezier(0.3, 0, 0.1, 1);
export const camera = bezier(0.4, 0, 0.1, 1);
export const spring = bezier(0.34, 1.3, 0.4, 1);
export const soft = bezier(0.2, 0, 0.2, 1);
export const landing = bezier(0.35, 0, 0.15, 1.06);
const back: Curve = (p) => 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2;

export const round = (n: number, places = 100): number => Math.round(n * places) / places;
export const mix = (a: number, b: number, p: number): number => a + (b - a) * p;
export const span = (p: number, from: number, to: number): number => Math.min(1, Math.max(0, (p - from) / (to - from)));
export const at = (x: number, y: number, rest = ""): string => `translate(${round(x)}px, ${round(y)}px)${rest}`;
export const turn = (time: number): string => `rotate(${Math.round((time * 400) % 360)}deg)`;

export const track = (who: string, from: number, to: number, a: number, b: number, curve: Curve = soft): Track => ({ who, from, to, a, b, curve });
export const fade = (who: string, up: number, down: number, long = 0.2): Track[] => [track(who, up, up + long, 0, 1), track(who, down, down + long, 1, 0)];

export function paced<T extends { length: number; frameAt(time: number): Frame }>(film: T, lead: number): T {
  return { ...film, length: film.length + lead, frameAt: (time: number) => film.frameAt(Math.max(0, time - lead)) };
}

export const SEEN = 0.25;
export const SLIDE = 0.52;
export const sliding = bezier(0.3, 0.15, 0.4, 1);

export function rested<T extends { length: number; frameAt(time: number): Frame }>(film: T, from: number, long: number): T {
  const frameAt = (time: number): Frame => {
    if (time <= from) return film.frameAt(time);
    if (time >= from + long) return film.frameAt(time - long);
    const held = film.frameAt(from);
    const alive = film.frameAt(time).parts;
    const parts = Object.fromEntries(Object.entries(held.parts).map(([key, part]) => [key, /busy.*\.\d$|\.ring$/.test(key) ? { ...part, ...(alive[key]?.move !== undefined && { move: alive[key].move }) } : part]));
    return { ...held, parts };
  };
  return { ...film, length: film.length + long, frameAt };
}

export const relay = (p: number): { out: number; in: number } => ({ out: 1 - span(p, 0, 0.5), in: span(p, 0.5, 1) });

export const WHOLE: View = { x: 0, y: -27, w: WORLD.width };
export const shot = (from: number, to: number, a: View, b: View): Track[] => [
  track("view.x", from, to, a.x, b.x, camera),
  track("view.y", from, to, a.y, b.y, camera),
  track("view.w", from, to, a.w, b.w, camera),
];
export function zoom(scale: number, x: number, y: number): View {
  const w = STAGE.width / scale;
  const h = STAGE.height / scale;
  return { x: Math.min(WORLD.width - w, Math.max(0, x - w / 2)), y: Math.min(WORLD.height - h, Math.max(0, y - h / 2)), w };
}

const DOWN = 0.08;
const UP = 0.2;
const RING_SECONDS = 0.22;
const HOVER_SAMPLES = [0, 0.035, 0.07];

export function press(time: number, click: number): number {
  const since = time - click;
  if (since <= 0 || since >= DOWN + UP) return 0;
  return since < DOWN ? soft(since / DOWN) : 1 - back((since - DOWN) / UP);
}
export const dip = (time: number, click: number): string => `scale(${round(1 - 0.03 * press(time, click), 10000)})`;

export interface Director {
  value(who: string, time: number): number;
  viewAt(time: number): View;
  pointerAt(time: number): Point;
  over(time: number, box: Box, from: number, to: number): number;
  frame(time: number, parts: Parts): Frame;
  still(frame: Frame, parts?: Parts): Frame;
}

export function director({ tracks, moves, start, clicks }: { tracks: readonly Track[]; moves: readonly Move[]; start: Anchor; clicks: readonly number[] }): Director {
  const value = compile(tracks);
  const viewAt = (time: number): View => raised({ x: value("view.x", time), y: value("view.y", time), w: value("view.w", time) || WORLD.width });
  const onStage = (anchor: Anchor, view: View): Point => {
    if ("screen" in anchor) return { x: anchor.screen[0], y: anchor.screen[1] };
    const scale = STAGE.width / view.w;
    return { x: (anchor.world[0] - view.x) * scale, y: (anchor.world[1] - view.y) * scale };
  };
  const pointerAt = (time: number): Point => {
    const view = viewAt(time);
    let from = start;
    for (const one of moves) {
      if (time < one.from) break;
      if (time >= one.to) {
        from = one.at;
        continue;
      }
      const a = onStage(from, viewAt(one.from));
      const b = onStage(one.at, view);
      const p = move((time - one.from) / (one.to - one.from));
      const bow = 4 * p * (1 - p) * 0.5 * one.bend;
      return { x: a.x + (b.x - a.x) * p - (b.y - a.y) * bow, y: a.y + (b.y - a.y) * p + (b.x - a.x) * bow };
    }
    return onStage(from, view);
  };
  const over = (time: number, box: Box, from: number, to: number): number => {
    let held = 0;
    for (const before of HOVER_SAMPLES) {
      const when = time - before;
      if (when < from || when > to) continue;
      const view = viewAt(when);
      const point = pointerAt(when);
      const scale = view.w / STAGE.width;
      const x = view.x + point.x * scale;
      const y = view.y + point.y * scale;
      if (x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height) held += 1;
    }
    return held / HOVER_SAMPLES.length;
  };
  const frame = (time: number, parts: Parts): Frame => {
    const view = viewAt(time);
    const tip = pointerAt(time);
    const click = clicks.find((one) => time > one && time < one + RING_SECONDS);
    const grown = click === undefined ? 0 : soft((time - click) / RING_SECONDS);
    const ringAt = click === undefined ? tip : pointerAt(click);
    const held = clicks.reduce((most, one) => {
      const since = time - one;
      if (since <= 0 || since >= DOWN + UP) return most;
      return 1 - 0.14 * (since < DOWN ? soft(since / DOWN) : 1 - back((since - DOWN) / UP));
    }, 1);
    return {
      parts: { world: { move: `scale(${round(STAGE.width / view.w, 100000)}) ${at(-view.x, -view.y)}` }, ...parts },
      pointer: { x: tip.x, y: tip.y, opacity: value("pointer.shown", time), scale: held },
      ring: { x: ringAt.x, y: ringAt.y, opacity: click === undefined ? 0 : 0.5 * (1 - (time - click) / RING_SECONDS), size: grown },
    };
  };
  const still = (held: Frame, parts: Parts = {}): Frame => ({
    parts: { ...held.parts, ...parts },
    pointer: { ...held.pointer, opacity: 0 },
    ring: { ...held.ring, opacity: 0 },
  });
  return { value, viewAt, pointerAt, over, frame, still };
}

const DELAYS = [0.07, 0.05, 0.06, 0.09, 0.05, 0.04, 0.055, 0.085, 0.07, 0.045, 0.06, 0.05, 0.04, 0.075, 0.06, 0.09, 0.05, 0.07, 0.045, 0.055];

export function typing(text: string, from: number, pace = 1): { end: number; count(time: number): number } {
  const moments: number[] = [];
  let next = from;
  for (let index = 0; index < text.length; index += 1) {
    next += DELAYS[index % DELAYS.length]! * pace;
    moments.push(next);
  }
  return { end: next, count: (time) => moments.filter((one) => time >= one).length };
}

export function typedParts(name: string, text: string, count: number, caret: boolean): Parts {
  const parts: Parts = { [`${name}.hint`]: { opacity: count === 0 ? 1 : 0 } };
  for (let index = 0; index < text.length; index += 1) parts[`${name}.letter${index}`] = { opacity: index < count ? 1 : 0 };
  for (let index = 0; index <= text.length; index += 1) parts[`${name}.caret${index}`] = { opacity: caret && index === count ? 1 : 0 };
  return parts;
}

export const flash = (time: number, opens: number, closes?: number): number => {
  return time > opens && (closes === undefined || time < closes) ? 1 : 0;
};

export function windowParts(name: string, box: Box, open: number): Parts {
  const size = 0.96 + 0.04 * open;
  const moved = at(box.x + (box.width * (1 - size)) / 2, box.y + (box.height * (1 - size)) / 2 + 8 * (1 - open), ` scale(${round(size, 10000)})`);
  return { [name]: { move: moved, opacity: open > 0 ? 1 : 0 }, [`${name}.body`]: { opacity: open }, [`${name}.shade`]: { move: moved, opacity: open }, scrim: { opacity: open } };
}

export const listParts = (name: string, open: number): Parts => ({
  [name]: { opacity: open > 0 ? 1 : 0, move: at(0, -5 * (1 - open)), clip: `inset(-24px -24px ${round((1 - open) * 115 - 15)}% -24px round 14px)` },
});

export const LIST_ROW = 28;
export const rowBox = (list: Omit<Box, "height">, index: number): Box => ({ x: list.x + 4, y: list.y + 4 + index * LIST_ROW, width: list.width - 8, height: LIST_ROW });

export function tickParts(name: string, time: number, from: number): Parts {
  const ripple = span(time, from + 0.26, from + 0.76);
  return {
    [`${name}.circle`]: { dash: 1 - soft(span(time, from, from + 0.26)), opacity: time > from ? 1 : 0 },
    [`${name}.check`]: { dash: 1 - soft(span(time, from + 0.14, from + 0.36)), opacity: time > from + 0.14 ? 1 : 0 },
    [`${name}.ripple`]: { opacity: ripple > 0 && ripple < 1 ? 0.55 * (1 - ripple) : 0, move: `scale(${round(1 + 1.9 * ripple, 1000)})` },
  };
}

export const HEAD_ADD: Box = { x: WORLD.width - 48, y: 31, width: 32, height: 32 };

export const actParts = (name: string, time: number, click: number, hover: number): Parts => ({
  [`${name}.hover`]: { opacity: hover },
  [`${name}.down`]: { opacity: span(time, click, click + 0.04) * (1 - span(time, click + 0.16, click + 0.28)) },
  [`${name}.button`]: { move: dip(time, click) },
});
