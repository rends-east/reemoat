import { swimmer, type Pose } from "./bubbleArt";
import type { Leg, Point } from "./bubblePath";

export const DISC = 7;
export const FLOAT = 3.5;

export type Strike = "nose" | "tail";

export interface Flown { at: number; from: Point; speed: Point; turn: number; spin: number }

export interface Bounce { at: number; angle: number; force: number }

export interface Flight { time: number; gravity: number; parts: Flown[]; bounces: Bounce[] }

export interface Tossed { x: number; y: number; vx: number; vy: number; spin: number }

export interface Touch { x: number; y: number; pitch: number; facing: 1 | -1; pose: Pose }

const STEP = 1 / 240;
const LOSS = 0.65;
const SLIDE = 0.96;
const UPRIGHT = 0.4;

export const wallOf = (radius: number): number => radius - DISC - 0.5;

export function mirror(speed: Point, normal: Point, keep: number, slide: number): Point {
  const into = speed.x * normal.x + speed.y * normal.y;
  const along = { x: speed.x - into * normal.x, y: speed.y - into * normal.y };
  return { x: along.x * slide - into * keep * normal.x, y: along.y * slide - into * keep * normal.y };
}

export function flightOf(start: Point, speed: Point, wall: number, gravity: number, spin: number): Flight {
  const parts: Flown[] = [{ at: 0, from: start, speed, turn: 0, spin }];
  const bounces: Bounce[] = [];
  for (let at = STEP; at < 3; at += STEP) {
    const part = parts[parts.length - 1]!;
    const t = at - part.at;
    const x = part.from.x + part.speed.x * t;
    const y = part.from.y + part.speed.y * t + (gravity * t * t) / 2;
    const now = { x: part.speed.x, y: part.speed.y + gravity * t };
    if (now.y > 0 && y >= -FLOAT) return { time: at, gravity, parts, bounces };
    const far = Math.hypot(x, y);
    if (far <= wall) continue;
    const normal = { x: x / far, y: y / far };
    const into = now.x * normal.x + now.y * normal.y;
    if (into <= 0) continue;
    const off = mirror(now, normal, LOSS, SLIDE);
    const grip = Math.sign(parts[0]!.spin) * into * (wall > 24 ? 0.8 : 0.4);
    bounces.push({ at, angle: Math.atan2(y, x), force: into });
    parts.push({ at, from: { x: normal.x * wall, y: normal.y * wall }, speed: { x: off.x + normal.y * grip, y: off.y - normal.x * grip }, turn: part.turn + part.spin * t, spin: -part.spin * 0.7 });
  }
  return { time: 3, gravity, parts, bounces };
}

export function tossedAt(flight: Flight, seconds: number): Tossed {
  const at = Math.max(0, Math.min(flight.time, seconds));
  let part = flight.parts[0]!;
  for (const one of flight.parts) if (one.at <= at) part = one;
  const t = at - part.at;
  const level = Math.min(1, (flight.time - at) / UPRIGHT);
  return {
    x: part.from.x + part.speed.x * t,
    y: part.from.y + part.speed.y * t + (flight.gravity * t * t) / 2,
    vx: part.speed.x,
    vy: part.speed.y + flight.gravity * t,
    spin: (part.turn + part.spin * t) * level * level * (3 - 2 * level),
  };
}

const wanted = (roll: number, main: boolean): number => {
  if (!main) return roll < 0.6 ? 2 : 1;
  if (roll < 0.08) return 1;
  return roll < 0.3 ? 3 : 2;
};

export function aim(start: Point, side: 1 | -1, radius: number, random: () => number, clear: (flight: Flight) => boolean): Flight {
  const wall = wallOf(radius);
  const gravity = radius * 0.8;
  const reach = Math.sqrt(2 * gravity * Math.max(6, wall - FLOAT));
  const bounces = wanted(random(), radius > 30);
  let spare: Flight | null = null;
  let near = Infinity;
  for (let tries = 0; tries < 140; tries += 1) {
    const lean = ((18 + random() * 70) * Math.PI) / 180;
    const strength = reach * (1.1 + random() * 1.6);
    const flight = flightOf(start, { x: side * Math.cos(lean) * strength, y: -Math.sin(lean) * strength }, wall, gravity, side * (1.6 + random() * 2.2));
    if (flight.bounces.length < 1 || flight.bounces.length > 3 || flight.time < 1.1 || flight.time > 1.7) continue;
    const miss = Math.abs(flight.bounces.length - bounces) + (clear(flight) ? 0 : 0.5) + (tossedAt(flight, flight.time).x * side < 0 ? 0 : 0.25);
    if (miss < near) {
      spare = flight;
      near = miss;
    }
    if (miss === 0 || (miss < 0.5 && tries > 70)) break;
  }
  return spare ?? flightOf(start, { x: side * reach * 0.6, y: -reach * 1.5 }, wall, gravity, side * 2);
}

export function touchOf(strike: Strike, side: 1 | -1, disc: Point): Touch {
  const facing = strike === "nose" ? side : side === 1 ? -1 : 1;
  const pitch = strike === "nose" ? -40 : 40;
  const dots = swimmer("side", 1, facing, pitch);
  const toward = { x: side * Math.cos((50 * Math.PI) / 180), y: -Math.sin((50 * Math.PI) / 180) };
  const gap = (far: number): number => Math.min(...dots.map(([x, y]) => Math.hypot(x - toward.x * far, y - toward.y * far)));
  let far = 24;
  while (far > 0 && gap(far - 0.2) >= DISC + 0.1) far -= 0.2;
  return { x: disc.x - toward.x * far, y: disc.y - toward.y * far, pitch, facing, pose: "side" };
}

export function nextAct(roll: number, kicks: number): "leap" | "kick" {
  return kicks >= 5 || (kicks >= 4 && roll < 0.5) ? "leap" : "kick";
}

export const gapOf = (roll: number): number => 6000 + roll * 1000;

export const PLOP_MS = 1300;

export function plopAt(ms: number): { dip: number; rise: number; tilt: number } {
  if (ms >= PLOP_MS) return { dip: 0, rise: 0, tilt: 0 };
  const left = 1 - ms / PLOP_MS;
  const swing = Math.sin((ms / 560) * Math.PI * 2) * Math.exp(-ms / 420) * Math.min(1, left * 3);
  return { dip: Math.max(0, swing) * 6.6, rise: Math.min(0, swing) * 5.5, tilt: Math.sin((ms / 700) * Math.PI * 2) * 11 * left * left };
}

export function giveOf(age: number, amount: number): { along: number; across: number } {
  const wave = amount * Math.exp(-age / 110) * Math.cos(age / 58) * Math.max(0, Math.min(1, (420 - age) / 100));
  return { along: 1 + wave, across: 1 - wave * 0.75 };
}

export function legTo(from: Point, out: Point, to: Point, into: Point, time: number): Leg {
  return { time, from, out, to, in: into };
}
