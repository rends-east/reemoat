import type { Mouth, Pose } from "./seaArt";

export const ROWS = 48;
export const LINE = 16;
export const SURFACE = LINE + 3;
export const APEX = 8;
export const DEEP = ROWS - 9;

const REACH = 13;
const SIDE = 15;
const CRUISE = 1.35;
const HUNT = 4.6;
const LUNGE = 5.6;
const STEER = 1.3;
const NEAR = 20;
const BITE = 6;
const ROOM = 6;
const COME = 14;
const SLIP = 6;
const FISH_PACE = 10;
const RESTS = 36;
const HUNGRY = 18;
const CHEW = 12;
const CONTENT = 18;

export type Random = () => number;

export interface Point { x: number; y: number }

export interface Shark { x: number; y: number; dir: 1 | -1; angle: number; pose: Pose; mouth: Mouth }

export interface Fish { x: number; y: number; dir: 1 | -1; pace: number; fleeing: boolean }

export interface Speck { x: number; y: number; vx: number; vy: number; fall: number; life: number }

export interface Swell { x: number; life: number }

export const WAYS = ["cruise", "dive", "leap", "bottom", "turn"] as const;

export type Way = (typeof WAYS)[number];

export type Mood =
  | { kind: "way"; way: Way; plan: readonly Shark[] }
  | { kind: "chase"; wait: number; turn: readonly Shark[] }
  | { kind: "lunge"; vx: number; vy: number; left: number }
  | { kind: "eat"; left: number }
  | { kind: "content"; left: number };

export interface Sea {
  cols: number;
  tick: number;
  shark: Shark;
  fish: Fish | null;
  mood: Mood;
  specks: readonly Speck[];
  swells: readonly Swell[];
  rest: number;
  since: number;
  caught: number;
  last: Way;
}

export interface Hand { at: Point | null; moved: boolean }

const within = (value: number, from: number, to: number): number => Math.min(to, Math.max(from, value));

const snapped = (dx: number, dy: number): number => (Math.abs(dx) + Math.abs(dy) < 0.2 ? 0 : within(Math.round((Math.atan2(-dy, Math.abs(dx)) * 180) / Math.PI / 15) * 15, -60, 60));

const facing = (dx: number, before: 1 | -1): 1 | -1 => (dx > 0.05 ? 1 : dx < -0.05 ? -1 : before);

export const snout = (shark: Shark): Point => {
  const a = (shark.angle * Math.PI) / 180;
  return { x: shark.x + shark.dir * REACH * Math.cos(a), y: shark.y - REACH * Math.sin(a) };
};

function turning(from: Shark): Shark[] {
  const back: 1 | -1 = from.dir === 1 ? -1 : 1;
  const held = { ...from, angle: 0, mouth: 0 as Mouth };
  return [
    { ...held, pose: "quarter" },
    { ...held, pose: "front" },
    { ...held, pose: "front", dir: back },
    { ...held, pose: "quarter", dir: back },
    { ...held, pose: "side", dir: back },
  ];
}

interface Mark { x: number; y: number; pace: number }

function along(from: Shark, marks: readonly Mark[]): Shark[] {
  const points: Mark[] = [{ x: from.x, y: from.y, pace: marks[0]?.pace ?? 1 }, ...marks];
  const at = (i: number): Mark => points[within(i, 0, points.length - 1)]!;
  const line: Mark[] = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let n = 1; n <= 40; n += 1) {
      const t = n / 40;
      const curve = (p: number, q: number, r: number, s: number): number => 0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t * t + (3 * q - p - 3 * r + s) * t * t * t);
      line.push({ x: curve(a.x, b.x, c.x, d.x), y: curve(a.y, b.y, c.y, d.y), pace: b.pace + (c.pace - b.pace) * t });
    }
  }
  const spots: Point[] = [{ x: from.x, y: from.y }];
  let gone = 0;
  let before = points[0]!;
  for (const point of line) {
    gone += Math.hypot(point.x - before.x, point.y - before.y);
    before = point;
    if (gone < point.pace) continue;
    gone = 0;
    spots.push({ x: point.x, y: point.y });
  }
  let dir = from.dir;
  return spots.slice(1).map((spot, i) => {
    const behind = spots[i]!;
    const ahead = spots[i + 2] ?? spot;
    dir = facing(spot.x - behind.x, dir);
    return { x: spot.x, y: spot.y, dir, angle: snapped(ahead.x - behind.x, ahead.y - behind.y), pose: "side", mouth: 0 };
  });
}

function course(way: Way, from: Shark, cols: number): Shark[] {
  const low = SIDE;
  const high = Math.max(low, cols - SIDE);
  const room = (dir: number): number => Math.max(0, dir > 0 ? high - from.x : from.x - low);
  const need = way === "leap" ? 96 : way === "turn" ? 0 : 70;
  const back = room(from.dir) < need * 0.75 && room(-from.dir) > room(from.dir);
  const first = back ? turning(from) : [];
  const start = first.at(-1) ?? from;
  const reach = room(start.dir);
  const k = need === 0 ? 1 : Math.min(1, reach / need);
  const x = (offset: number): number => within(start.x + start.dir * offset * k, low, high);
  const mark = (offset: number, y: number, pace: number): Mark => ({ x: x(offset), y, pace });
  if (way === "cruise") return [...first, ...along(start, [mark(16, SURFACE, CRUISE), mark(44, SURFACE, CRUISE), mark(70, SURFACE, 1.1)])];
  if (way === "dive") return [...first, ...along(start, [mark(14, LINE + 12, 2), mark(28, DEEP, 2.6), mark(46, DEEP, 1.4), mark(70, SURFACE, 1.6)])];
  if (way === "bottom") return [...first, ...along(start, [mark(14, DEEP, 1.4), mark(36, DEEP, 0.9), mark(54, DEEP, 0.9), mark(70, SURFACE + 8, 1.2)])];
  if (way === "leap") {
    return [...first, ...along(start, [mark(12, DEEP - 3, 1.4), mark(24, DEEP - 1, 2.6), mark(36, LINE + 8, 3.6), mark(48, APEX + 1, 3.4), mark(58, APEX, 2.4), mark(68, APEX + 3, 2.6), mark(78, LINE + 10, 3.4), mark(86, DEEP - 6, 2.2), mark(96, SURFACE + 5, 1.2)])];
  }
  const middle = cols / 2;
  const toward = facing(middle - start.x, start.dir);
  const opening = toward === start.dir ? first : [...first, ...turning(start)];
  const faced = opening.at(-1) ?? start;
  const there = along(faced, [{ x: within(middle, low, high), y: SURFACE + 7, pace: 1.6 }]);
  const round = turning(there.at(-1) ?? faced);
  const after = round.at(-1)!;
  return [...opening, ...there, ...round, ...along(after, [{ x: within(after.x + after.dir * 28, low, high), y: SURFACE + 2, pace: 1.3 }])];
}

function next(sea: Sea, shark: Shark, random: Random): { mood: Mood; last: Way } {
  const open = WAYS.filter((one) => one !== sea.last);
  const way = open[Math.min(open.length - 1, Math.floor(random() * open.length))]!;
  return { mood: { kind: "way", way, plan: course(way, shark, sea.cols) }, last: way };
}

export function createSea(cols: number): Sea {
  const shark: Shark = { x: SIDE + 6, y: SURFACE, dir: 1, angle: 0, pose: "side", mouth: 0 };
  return { cols, tick: 0, shark, fish: null, mood: { kind: "way", way: "cruise", plan: course("cruise", shark, cols) }, specks: [], swells: [], rest: 0, since: HUNGRY, caught: 0, last: "cruise" };
}

const inSea = (at: Point, cols: number): Point => ({ x: within(at.x, 4, cols - 5), y: at.y < LINE ? within(at.y, APEX, LINE - 2) : within(at.y, LINE + 2, ROWS - 4) });

function swim(fish: Fish | null, hand: Hand, cols: number, mayCome: boolean): Fish | null {
  if (fish !== null && fish.fleeing) {
    const x = fish.x + fish.dir * 7;
    return x < -8 || x > cols + 8 ? null : { ...fish, x, pace: 7 };
  }
  if (fish === null) {
    if (hand.at === null || !hand.moved || !mayCome) return null;
    const at = inSea(hand.at, cols);
    return { ...at, dir: at.x < cols / 2 ? -1 : 1, pace: 0, fleeing: false };
  }
  if (hand.at === null) return { ...fish, fleeing: true, dir: fish.x < cols / 2 ? -1 : 1 };
  const to = inSea(hand.at, cols);
  const far = Math.hypot(to.x - fish.x, to.y - fish.y);
  const step = far <= FISH_PACE ? 1 : FISH_PACE / far;
  const x = fish.x + (to.x - fish.x) * step;
  const y = fish.y + (to.y - fish.y) * step;
  return { x, y, dir: facing(x - fish.x, fish.dir), pace: Math.max(Math.min(far, FISH_PACE), fish.pace * 0.75), fleeing: false };
}

const passes = (from: Point, to: Point, at: Point): number => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const long = dx * dx + dy * dy;
  const t = long === 0 ? 0 : within(((at.x - from.x) * dx + (at.y - from.y) * dy) / long, 0, 1);
  return Math.hypot(at.x - from.x - dx * t, at.y - from.y - dy * t);
};

const moved = (shark: Shark, vx: number, vy: number, cols: number, mouth: Mouth): Shark => {
  const x = within(shark.x + vx, SIDE, Math.max(SIDE, cols - SIDE));
  const y = within(shark.y + vy, APEX, DEEP + 2);
  return { x, y, dir: facing(vx, shark.dir), angle: snapped(vx, vy), pose: "side", mouth };
};

const heading = (shark: Shark, fish: Point, pace: number): { vx: number; vy: number } => {
  const dx = fish.x - shark.x;
  const dy = fish.y - shark.y;
  const flat = Math.max(Math.abs(dx), Math.abs(dy) / 1.7, 0.01);
  const ux = shark.dir * flat;
  const far = Math.hypot(ux, dy) || 1;
  return { vx: (ux / far) * pace, vy: (dy / far) * pace };
};


function hunt(sea: Sea, fish: Fish): { shark: Shark; mood: Mood; eaten: boolean } {
  const { shark, cols } = sea;
  const mood: Mood = sea.mood.kind === "chase" || sea.mood.kind === "lunge" ? sea.mood : { kind: "chase", wait: 0, turn: [] };
  if (mood.kind === "lunge") {
    const want = heading(shark, fish, LUNGE);
    const vx = mood.vx + within(want.vx - mood.vx, -STEER, STEER);
    const vy = mood.vy + within(want.vy - mood.vy, -STEER, STEER);
    const after = moved(shark, vx, vy, cols, 2);
    const eaten = fish.pace < SLIP && passes(snout(shark), snout(after), fish) <= BITE;
    if (eaten) return { shark: { ...after, mouth: 2 }, mood: { kind: "eat", left: CHEW }, eaten };
    if (mood.left <= 1) return { shark: { ...after, mouth: 0 }, mood: { kind: "chase", wait: 5, turn: [] }, eaten };
    return { shark: after, mood: { kind: "lunge", vx, vy, left: mood.left - 1 }, eaten };
  }
  if (mood.turn.length > 0) return { shark: mood.turn[0]!, mood: { kind: "chase", wait: 0, turn: mood.turn.slice(1) }, eaten: false };
  if (mood.wait > 0) {
    const flat = (shark.angle * Math.PI) / 180;
    return { shark: moved(shark, shark.dir * 3 * Math.cos(flat), -1.5 * Math.sin(flat), cols, 0), mood: { kind: "chase", wait: mood.wait - 1, turn: [] }, eaten: false };
  }
  const walled = shark.dir > 0 ? shark.x >= cols - SIDE - 0.5 : shark.x <= SIDE + 0.5;
  const far = Math.max(0, Math.hypot(fish.x - shark.x, fish.y - shark.y) - REACH);
  const ahead = (fish.x - shark.x) * shark.dir;
  if (ahead < ROOM && (walled || ahead < -COME)) {
    const [head, , , back, side] = turning(shark);
    const turn = [back!, side!];
    return { shark: head!, mood: { kind: "chase", wait: 0, turn }, eaten: false };
  }
  if (ahead < ROOM) return { shark: moved(shark, shark.dir * HUNT, within(fish.y - shark.y, -1, 1), cols, 0), mood: { kind: "chase", wait: 0, turn: [] }, eaten: false };
  const want = heading(shark, fish, Math.min(HUNT, Math.max(2.8, far)));
  if (far < NEAR) {
    const aim = heading(shark, fish, LUNGE);
    return { shark: moved(shark, want.vx, want.vy, cols, 1), mood: { kind: "lunge", vx: aim.vx, vy: aim.vy, left: Math.ceil(far / LUNGE) + 2 }, eaten: false };
  }
  return { shark: moved(shark, want.vx, want.vy, cols, far < NEAR * 1.6 ? 1 : 0), mood: { kind: "chase", wait: 0, turn: [] }, eaten: false };
}

const splash = (x: number, random: Random): Speck[] =>
  Array.from({ length: 14 }, (_, i) => ({ x: x + (i - 6.5) * 0.9, y: LINE - 1 - (i % 2), vx: (i - 6.5) * 0.3 + (random() - 0.5), vy: -1.4 - random() * 1.8, fall: 0.45, life: 9 }));

const crumbs = (at: Point, random: Random): Speck[] => [
  ...Array.from({ length: 3 }, () => ({ x: at.x, y: at.y, vx: (random() - 0.5) * 3, vy: random() - 0.3, fall: 0.2, life: 6 })),
  ...Array.from({ length: 2 }, () => ({ x: at.x + (random() - 0.5) * 4, y: at.y - 2, vx: (random() - 0.5) * 0.4, vy: -0.7 - random() * 0.5, fall: 0, life: 10 })),
];

export function stepSea(sea: Sea, hand: Hand, random: Random): Sea {
  const cols = sea.cols;
  const rest = hand.moved ? 0 : sea.rest + 1;
  const since = sea.since + 1;
  let fish = swim(sea.fish, hand, cols, since >= HUNGRY && sea.mood.kind !== "eat" && sea.mood.kind !== "content");
  if (fish !== null && !fish.fleeing && rest >= RESTS) fish = { ...fish, fleeing: true, dir: fish.x < cols / 2 ? -1 : 1 };
  let shark = sea.shark;
  let mood = sea.mood;
  let last = sea.last;
  let caught = sea.caught;
  let fed = since;
  const born: Speck[] = [];

  if (mood.kind === "eat") {
    const left = mood.left - 1;
    const mouth: Mouth = Math.floor(left / 2) % 2 === 0 ? 0 : 2;
    shark = { ...shark, mouth, angle: 0, x: within(shark.x + shark.dir * 0.4, SIDE, cols - SIDE) };
    if (left % 4 === 0) born.push(...crumbs(snout(shark), random));
    mood = left > 0 ? { kind: "eat", left } : { kind: "content", left: CONTENT };
  } else if (fish !== null && !fish.fleeing) {
    const hunted = hunt(sea, fish);
    shark = hunted.shark;
    mood = hunted.mood;
    if (hunted.eaten) {
      born.push(...crumbs(fish, random));
      fish = null;
      fed = 0;
      caught += 1;
    }
  } else if (mood.kind === "content") {
    shark = moved(shark, shark.dir * 0.6, within(SURFACE + 4 - shark.y, -0.6, 0.6), cols, 0);
    shark = { ...shark, angle: 0 };
    mood = mood.left > 1 ? { kind: "content", left: mood.left - 1 } : { kind: "way", way: sea.last, plan: [] };
  } else if (mood.kind === "way" && mood.plan.length > 0) {
    shark = mood.plan[0]!;
    mood = { kind: "way", way: mood.way, plan: mood.plan.slice(1) };
  } else {
    const chosen = next(sea, { ...shark, mouth: 0, pose: "side" }, random);
    mood = chosen.mood;
    last = chosen.last;
    if (mood.kind === "way" && mood.plan.length > 0) {
      shark = mood.plan[0]!;
      mood = { ...mood, plan: mood.plan.slice(1) };
    }
  }

  const swells = sea.swells.map((one) => ({ ...one, life: one.life - 1 })).filter((one) => one.life > 0);
  const before = snout(sea.shark);
  const after = snout(shark);
  if ((before.y - LINE) * (after.y - LINE) < 0 && shark.pose === "side" && Math.abs(shark.angle) >= 30) {
    born.push(...splash(after.x, random));
    swells.push({ x: after.x, life: 8 });
  }
  const specks = [...sea.specks.map((one) => ({ ...one, x: one.x + one.vx, y: one.y + one.vy, vy: one.vy + one.fall, life: one.life - 1 })).filter((one) => one.life > 0), ...born];

  return { cols, tick: sea.tick + 1, shark, fish, mood, specks, swells, rest, since: fed, caught, last };
}
