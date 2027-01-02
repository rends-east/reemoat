import { skin, soapCells, backFrame, lineFrame, type Cell } from "./bubbleFrame";
import { along, type Leg } from "./bubblePath";
import { radiusOf, type Bubble, type Ink, type Swimmer } from "./bubbleSim";

export const BURST_MS = 2200;
export const DIVE_MS = 250;
export const POP_MS = 600;

const THROUGH_MS = 700;
const HEADING = (-52 * Math.PI) / 180;
const SOAPS = 22;
const DROPS = 30;
const GRAVITY = 170;

const chance = (at: number, salt: number): number => {
  const value = Math.sin(at * 12.9898 + salt * 78.233) * 43758.5453;
  return value - Math.floor(value);
};

export interface Flying extends Swimmer { alpha: number }

export interface Burst { cells: Cell[]; shark: Flying | null }

function route(bubble: Bubble): Leg[] {
  const radius = radiusOf(bubble.size);
  const from = { x: bubble.shark.x, y: bubble.shark.y };
  const rim = { x: Math.cos(HEADING) * radius, y: Math.sin(HEADING) * radius };
  const under = { x: rim.x - radius * 0.65, y: radius * 0.45 };
  const out = { x: rim.x + 2, y: rim.y - 3 };
  const leaving = { x: 24, y: -34 };
  const dive = DIVE_MS / 1000;
  const rise = (THROUGH_MS - DIVE_MS) / 1000;
  return [
    { time: dive, from, out: { x: 0, y: 30 }, to: under, in: { x: 18, y: 0 } },
    { time: rise, from: under, out: { x: 18, y: 0 }, to: out, in: leaving },
  ];
}

function sharkAt(bubble: Bubble, ms: number): Flying {
  const legs = route(bubble);
  let at;
  let speed;
  if (ms <= THROUGH_MS) ({ at, speed } = along(legs, ms / 1000));
  else {
    const end = legs[1]!;
    const t = (ms - THROUGH_MS) / 1000;
    at = { x: end.to.x + end.in.x * t, y: end.to.y + end.in.y * t + (GRAVITY * t * t) / 2 };
    speed = { x: end.in.x, y: end.in.y + GRAVITY * t };
  }
  const pitch = Math.max(-45, Math.min(45, (Math.atan2(speed.y, Math.abs(speed.x) + 4) * 180) / Math.PI));
  return { x: at.x, y: at.y, pitch, facing: speed.x >= 0 ? 1 : -1, pose: "side", tail: Math.floor(ms / 120) % 4, alpha: Math.min(1, (BURST_MS - ms) / 200) };
}

function soaps(bubble: Bubble, ms: number): Cell[] {
  const radius = radiusOf(bubble.size);
  const cells: Cell[] = [];
  const t = ms - POP_MS;
  for (let i = 0; i < SOAPS; i += 1) {
    const turn = HEADING + ((i + chance(i, 1) * 0.7) / SOAPS) * Math.PI * 2;
    const inner = i % 4 === 3 ? 0.55 : 0.92;
    const life = 320 + ((i * 7) % SOAPS) * 56 + chance(i, 2) * 80;
    if (t >= life) continue;
    const fast = 70 + chance(i, 3) * 130;
    const slow = 0.22;
    const gone = fast * slow * (1 - Math.exp(-t / 1000 / slow));
    const rise = (5 + chance(i, 4) * 9) * Math.max(0, t / 1000 - 0.25);
    const sway = Math.sin(t / 190 + i) * 1.6 * Math.min(1, t / 400);
    const ink: Ink = i % 5 === 0 ? "pink" : i % 5 === 2 ? "blue" : "grey";
    const wide = 3 + Math.floor(chance(i, 5) ** 1.4 * 9);
    const x = Math.cos(turn) * (radius * inner + gone) + sway;
    const y = Math.sin(turn) * (radius * inner + gone * (Math.sin(turn) < 0 ? 0.55 : 0.85)) - rise;
    cells.push(...soapCells({ x, y, wide, ink, age: t, life }));
  }
  for (let i = 0; i < DROPS; i += 1) {
    const x = (chance(i, 6) * 2 - 1) * radius * 0.9;
    const y = chance(i, 7) * Math.sqrt(radius * radius - x * x) * 0.9;
    const s = t / 1000;
    const alpha = 0.75 * Math.max(0, 1 - s / (0.6 + chance(i, 8) * 0.5));
    if (alpha <= 0) continue;
    const across = x * (1 + Math.min(s, 0.4));
    const down = y - (6 + chance(i, 9) * 20) * s + 90 * s * s;
    cells.push({ x: across, y: down, ink: "grey", alpha }, { x: across, y: down - 1, ink: "grey", alpha: alpha * 0.5 });
  }
  return cells;
}

export function burstFrame(bubble: Bubble, ms: number): Burst {
  if (ms >= BURST_MS) return { cells: [], shark: null };
  const shark = sharkAt(bubble, ms);
  if (ms < POP_MS) return { cells: [...backFrame(bubble), ...lineFrame(bubble)], shark };
  const opened = ((ms - POP_MS) / 120) * Math.PI;
  const torn = opened >= Math.PI ? [] : skin(radiusOf(bubble.size), bubble.squash).filter((cell) => {
    const off = Math.abs(((Math.atan2(cell.y, cell.x) - HEADING + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    return off > opened;
  });
  return { cells: [...torn, ...soaps(bubble, ms)], shark };
}
