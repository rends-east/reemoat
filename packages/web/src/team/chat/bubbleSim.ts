import type { Pose } from "./bubbleArt";
import { aim, DISC, FLOAT, gapOf, legTo, nextAct, PLOP_MS, plopAt, tossedAt, touchOf, wallOf, type Flight, type Strike, type Touch } from "./bubbleKick";
import { along, lengthOf, type Leg, type Point } from "./bubblePath";

export type Ink = "grey" | "blue" | "pink" | "light";

export interface Swimmer { x: number; y: number; pitch: number; facing: 1 | -1; pose: Pose; tail: number }

export interface Boat { x: number; y: number; tilt: number; dip: number; spin: number }

export interface Soap { x: number; y: number; vx: number; vy: number; wide: number; ink: Ink; age: number; life: number; drop: boolean }

export interface Leap { since: number; dir: 1; was: 1 | -1; legs: Leg[]; splashed: number }

export interface Aimed { strike: Strike; side: 1 | -1; touch: Touch; disc: Point }

export interface Charge { since: number; legs: Leg[]; aimed: Aimed | null; followed: Touch | null }

export interface Toss { since: number; flight: Flight; hit: number; landed: number | null }

export interface Give { since: number; angle: number; amount: number }

export interface Bubble {
  size: number;
  time: number;
  shark: Swimmer;
  boat: Boat;
  soaps: Soap[];
  leap: Leap | null;
  due: number | null;
  charge: Charge | null;
  toss: Toss | null;
  kicks: number;
  struck: number;
  home: 1 | -1;
  turned: { since: number; from: 1 | -1 } | null;
  give: Give | null;
  dent: { since: number; angle: number } | null;
  blow: { since: number; x: number; y: number; angle: number } | null;
  ripples: { since: number; x: number }[];
  leapt: number;
  next: number;
  phase: number;
  sunk: number;
  energy: number;
  typed: number;
  tail: number;
  squash: number;
  bob: number;
  lean: Point;
}

export interface Heard { typed: boolean; near: Point | null }

export const radiusOf = (size: number): number => size / 2 - 0.5;

export const surfaceOf = (x: number, time: number): number => Math.sin(x / 3.4 + time / 330) * 0.9 + Math.sin(x / 7.5 - time / 750) * 0.7;

export const waveAt = (x: number, time: number): number => Math.max(0, Math.round(surfaceOf(x, time)));

export const SWAY = 3;
export const RIPPLE_MS = 700;
export const ROUND_MS = 8000;
export const TURN_MS = 700;
export const REST_MS = 4000;
const CALM_MS = 2000;
const FIRST_MS = 100;
const FIRST_STRIKE_MS = 2500;
const WINDUP_S = 0.5;
const DASH_S = 0.28;
const FLICK_S = 0.36;
const THROUGH_S = 0.2;
const FLIP_MS = 400;
const HOMING = 3;
const HUNT_MS = 2400;
const POP_MS = 120;
const ROOMY = 70;
const TURNING: readonly Pose[] = ["quarter", "narrow", "front", "narrow", "quarter"];

const reachOf = (size: number): number => Math.max(7, radiusOf(size) - 17);
const depthOf = (size: number): number => Math.max(9, radiusOf(size) * 0.36);
const clamp = (value: number, most: number): number => Math.max(-most, Math.min(most, value));
const duckOf = (size: number): number => radiusOf(size) * 0.17;
const boatAt = (size: number): number => radiusOf(size) * (size < ROOMY ? 0.5 : 0.18);
const smooth = (part: number): number => part * part * (3 - 2 * part);
const waves = (time: number): number => Math.sin(time / 1900) * 2 + Math.sin(time / 1100 + 1) * 0.8;

export function createBubble(size: number): Bubble {
  return {
    size,
    time: 0,
    shark: { x: -reachOf(size) * 0.5, y: depthOf(size), pitch: 0, facing: 1, pose: "side", tail: 1 },
    boat: { x: boatAt(size), y: 0, tilt: 0, dip: 0, spin: 0 },
    soaps: [],
    leap: null,
    due: null,
    charge: null,
    toss: null,
    kicks: 0,
    struck: 0,
    home: 1,
    turned: null,
    give: null,
    dent: null,
    blow: null,
    ripples: [],
    leapt: -REST_MS,
    next: FIRST_MS,
    phase: Math.PI / 3,
    sunk: 0,
    energy: 0,
    typed: -10000,
    tail: 0,
    squash: 0,
    bob: 0,
    lean: { x: 0, y: 0 },
  };
}

function splash(bubble: Bubble, x: number, random: () => number): void {
  const radius = radiusOf(bubble.size);
  const near = bubble.boat.x + (x > bubble.boat.x ? 1 : -1) * 9;
  const placed: Soap[] = [];
  const many = 6 + Math.floor(random() * 3);
  for (let i = 0; i < many; i += 1) {
    const side = i % 2 === 0 ? -1 : 1;
    const wide = [4, 3, 5, 3, 4, 3, 3, 3][i]!;
    const roll = random();
    let y = -wide / 2 - 1 - random() * 1.5;
    let at = x;
    for (let tries = 0; tries < 12; tries += 1) {
      const most = Math.sqrt(Math.max(0, (radius - wide - 2) ** 2 - y * y));
      const out = x + side * (2 + Math.floor(i / 2) * 4.5);
      at = Math.max(x > bubble.boat.x ? near + wide / 2 : -most, Math.min(x > bubble.boat.x ? most : near - wide / 2, out));
      if (!placed.some((one) => Math.hypot(one.x - at, one.y - y) < (one.wide + wide) / 2 + 0.5)) break;
      y -= 2.5;
    }
    placed.push({
      x: at,
      y,
      vx: side * (1 + random() * 3),
      vy: -20 - random() * 18,
      wide,
      ink: roll < 0.18 ? "pink" : roll < 0.36 ? "blue" : "grey",
      age: 0,
      life: 520 + (((i * 3) % many) / many) * 320 + random() * 60,
      drop: false,
    });
  }
  bubble.soaps.push(...placed);
  for (let i = 0; i < 4; i += 1) {
    bubble.soaps.push({ x: x + (random() - 0.5) * 4, y: -1, vx: (random() - 0.5) * 34, vy: -20 - random() * 14, wide: 1, ink: "grey", age: 0, life: 500, drop: true });
  }
}

function jump(bubble: Bubble): Leap {
  const radius = radiusOf(bubble.size);
  const { shark } = bubble;
  const dir = 1;
  const small = bubble.size < ROOMY;
  const half = (radius - 14) * (small ? 0.47 : 0.84);
  const middle = small ? -radius * 0.25 : boatAt(bubble.size);
  const high = radius * (small ? 0.6 : 0.58);
  const depth = depthOf(bubble.size);
  const air = 1.05;
  const up = (4 * high) / air;
  const over = (2 * half) / air;
  const reach = reachOf(bubble.size);
  const speed = { x: reach * Math.sin(bubble.phase) * ((Math.PI * 2) / (ROUND_MS / 1000)), y: 0 };
  const takeoff = { x: middle - dir * half, y: 0 };
  const landing = { x: middle + dir * half, y: 0 };
  const under = { x: takeoff.x - dir * radius * (small ? 0.02 : 0.16), y: depth + radius * (small ? 0.04 : 0.06) };
  const sunk = { x: landing.x - dir * radius * (small ? 0.08 : 0.04), y: depth * 0.75 };
  const back = { x: dir * reach * 0.5, y: depth };
  const home = (reach * Math.sin(Math.PI / 3) * Math.PI * 2) / (ROUND_MS / 1000);
  const legs: Leg[] = [
    { time: Math.max(0.75, Math.abs(under.x - shark.x) / 24), from: { x: shark.x, y: shark.y }, out: speed, to: under, in: { x: dir * 7, y: 0 } },
    { time: 0.45, from: under, out: { x: dir * 7, y: 0 }, to: takeoff, in: { x: dir * over, y: -up } },
    { time: air, from: takeoff, out: { x: dir * over, y: -up }, to: landing, in: { x: dir * over, y: up } },
    { time: 0.5, from: landing, out: { x: dir * over, y: up }, to: sunk, in: { x: 0, y: 0 } },
    { time: 1.6, from: sunk, out: { x: 0, y: 0 }, to: back, in: { x: -dir * home, y: 0 } },
  ];
  return { since: bubble.time, dir, was: shark.facing, legs, splashed: 0 };
}

function spray(bubble: Bubble, x: number, many: number, random: () => number): void {
  for (let i = 0; i < many; i += 1) {
    const side = i % 2 === 0 ? -1 : 1;
    bubble.soaps.push({ x: x + side * (3 + random() * 4), y: -1, vx: side * (10 + random() * 18), vy: -24 - random() * 26, wide: 1, ink: random() < 0.25 ? "blue" : "grey", age: 0, life: 620, drop: true });
  }
  for (const side of [-1, 1]) bubble.soaps.push({ x: x + side * 9, y: -2, vx: side * (4 + random() * 4), vy: -12 - random() * 8, wide: 3, ink: side < 0 ? "blue" : "grey", age: 0, life: 420 + random() * 160, drop: false });
}

const discOf = (bubble: Bubble): Point => ({ x: bubble.boat.x, y: bubble.boat.y + bubble.boat.dip - FLOAT });

const homeOf = (bubble: Bubble): number => bubble.home * boatAt(bubble.size) + Math.sin(bubble.time / 2800) * 1.2;

function within(bubble: Bubble, x: number, y: number): Point {
  const most = Math.sqrt(Math.max(0, (radiusOf(bubble.size) - 11) ** 2 - y * y));
  return { x: Math.max(-most, Math.min(most, x)), y };
}

function runUp(bubble: Bubble, disc: Point, from: Point, pace: Point, seconds: number): { legs: Leg[]; aimed: Aimed } {
  const scale = radiusOf(bubble.size) / 34.5;
  const strike: Strike = bubble.struck % 2 === 0 ? "nose" : "tail";
  const side = bubble.home;
  const touch = touchOf(strike, side, disc);
  const back = within(bubble, touch.x - side * 17 * scale, 4.4);
  const dip = within(bubble, touch.x - side * 7 * scale, touch.y + 3.5 * scale);
  const under = { x: disc.x * 0.4, y: depthOf(bubble.size) + duckOf(bubble.size) };
  const dash = strike === "nose" ? DASH_S : FLICK_S;
  const round = Math.max(0.7, seconds - WINDUP_S - dash);
  const heading = Math.sign(back.x - from.x) || side;
  const first = Math.hypot(under.x - from.x, under.y - from.y) + 4;
  const split = first / (first + Math.hypot(back.x - under.x, back.y - under.y) + 4);
  const cross = { x: heading * 13 * scale, y: 0 };
  const legs = [
    legTo(from, pace, under, cross, round * split),
    legTo(under, cross, back, { x: side * 6, y: 0 }, round * (1 - split)),
    legTo(back, { x: side * 6, y: 0 }, dip, { x: side * 22 * scale, y: 3 }, WINDUP_S),
    legTo(dip, { x: side * 22 * scale, y: 3 }, touch, { x: side * 24 * scale, y: -30 * scale }, dash),
  ];
  return { legs, aimed: { strike, side, touch, disc } };
}

function hunt(bubble: Bubble, seconds: number): void {
  const { shark } = bubble;
  const pace = { x: shark.facing * reachOf(bubble.size) * 0.5, y: 0 };
  const disc = { x: homeOf(bubble), y: -FLOAT };
  bubble.charge = { since: bubble.time, followed: null, ...runUp(bubble, disc, { x: shark.x, y: shark.y }, pace, seconds) };
}

function launch(bubble: Bubble, aimed: Aimed, random: () => number): void {
  const radius = radiusOf(bubble.size);
  const disc = discOf(bubble);
  const { side, touch } = aimed;
  const flight = aim(disc, side, radius, random, (one) => {
    for (let at = 0.15; at < 0.6; at += 0.05) {
      const place = tossedAt(one, at);
      if (Math.hypot(place.x - touch.x, place.y - touch.y) < 13) return false;
    }
    return true;
  });
  bubble.toss = { since: bubble.time, flight, hit: 0, landed: null };
  bubble.struck += 1;
  bubble.kicks += 1;
  bubble.home = side === 1 ? -1 : 1;
  bubble.give = { since: bubble.time, angle: Math.atan2(flight.parts[0]!.speed.y, flight.parts[0]!.speed.x), amount: 0.3 };
  bubble.ripples.push({ since: bubble.time, x: disc.x });
  const toward = Math.atan2(touch.y - disc.y, touch.x - disc.x);
  bubble.blow = { since: bubble.time, x: disc.x + Math.cos(toward) * DISC, y: disc.y + Math.sin(toward) * DISC, angle: toward };
  spray(bubble, disc.x, 6, random);
  const on = { x: bubble.shark.x + side * 1.6, y: bubble.shark.y - 1.8 };
  const through = legTo({ x: bubble.shark.x, y: bubble.shark.y }, { x: side * 8, y: -10 }, on, { x: side * 3, y: 4 }, THROUGH_S);
  const home = { x: -side * reachOf(bubble.size) * 0.5, y: depthOf(bubble.size) + duckOf(bubble.size) };
  const cruise = (reachOf(bubble.size) * Math.sin(Math.PI / 3) * Math.PI * 2) / (ROUND_MS / 1000);
  bubble.charge = { since: bubble.time, aimed: null, followed: touch, legs: [through, legTo(on, { x: side * 3, y: 4 }, home, { x: -side * cruise, y: 0 }, 1.7)] };
  bubble.next = bubble.time + gapOf(random()) - HUNT_MS;
}

function face(bubble: Bubble, wanted: 1 | -1): void {
  const { shark } = bubble;
  if (bubble.turned === null && wanted !== shark.facing) bubble.turned = { since: bubble.time, from: shark.facing };
  const { turned } = bubble;
  if (turned === null) {
    shark.pose = "side";
    return;
  }
  const part = (bubble.time - turned.since) / FLIP_MS;
  shark.pose = part < 1 ? TURNING[Math.floor(part * TURNING.length)]! : "side";
  shark.facing = part < 0.5 ? turned.from : turned.from === 1 ? -1 : 1;
  if (part >= 1) bubble.turned = null;
}

function follow(bubble: Bubble, charge: Charge, random: () => number): void {
  const { shark } = bubble;
  const total = lengthOf(charge.legs);
  const seconds = Math.min(total, (bubble.time - charge.since) / 1000);
  const moved = along(charge.legs, seconds);
  const { aimed, followed } = charge;
  const left = total - seconds;
  const disc = discOf(bubble);
  const closing = aimed === null ? 0 : smooth(Math.max(0, Math.min(1, 1 - left / (WINDUP_S + FLICK_S))));
  shark.x = moved.at.x + (aimed === null ? 0 : (disc.x - aimed.disc.x) * closing);
  shark.y = moved.at.y + (aimed === null ? 0 : (disc.y - aimed.disc.y) * closing);
  const tangent = (Math.atan2(moved.speed.y, Math.abs(moved.speed.x) + 8) * 180) / Math.PI;
  let pitch = clamp(tangent, 20);
  if (followed !== null && moved.leg === 0) pitch = followed.pitch * (1 - seconds / THROUGH_S * 0.5);
  if (aimed !== null && left < FLICK_S) pitch = aimed.touch.pitch * (1 - left / FLICK_S) ** 2;
  shark.pitch += clamp(pitch - shark.pitch, 6);
  const ahead: 1 | -1 = moved.speed.x > 2 ? 1 : moved.speed.x < -2 ? -1 : shark.facing;
  if (followed !== null && moved.leg === 0) face(bubble, shark.facing);
  else face(bubble, aimed !== null && left < FLIP_MS / 1000 + 0.06 ? aimed.touch.facing : ahead);
  if (left > 0) return;
  if (aimed === null) {
    bubble.phase = aimed === null && shark.x < 0 ? (Math.PI * 5) / 3 : (Math.PI * 2) / 3;
    bubble.sunk = shark.y - depthOf(bubble.size) - waves(bubble.time) * (radiusOf(bubble.size) / 34);
    bubble.charge = null;
    return;
  }
  Object.assign(shark, { pose: aimed.touch.pose, facing: aimed.touch.facing, pitch: aimed.touch.pitch });
  bubble.turned = null;
  launch(bubble, aimed, random);
}

function drift(bubble: Bubble, dt: number, random: () => number): void {
  const { boat, time, toss } = bubble;
  const wall = wallOf(radiusOf(bubble.size));
  const afloat = -Math.max(0, surfaceOf(boat.x, time) * 0.6);
  const level = clamp((surfaceOf(boat.x - 4, time) - surfaceOf(boat.x + 4, time)) * 4, 7);
  const home = (): void => {
    boat.x += (homeOf(bubble) - boat.x) * (1 - Math.exp(-dt * HOMING));
  };
  if (toss === null) {
    home();
    boat.y += (afloat - boat.y) * Math.min(1, dt * 4);
    boat.tilt += (level - boat.tilt) * Math.min(1, dt * 4);
    return;
  }
  const seconds = (time - toss.since) / 1000;
  if (toss.landed === null) {
    const one = tossedAt(toss.flight, seconds);
    boat.x = one.x;
    boat.y = one.y + FLOAT;
    boat.dip = 0;
    boat.spin = (one.spin * 180) / Math.PI;
    boat.tilt = 0;
    const bounce = toss.flight.bounces[toss.hit];
    if (bounce !== undefined && seconds >= bounce.at) {
      toss.hit += 1;
      bubble.dent = { since: time, angle: bounce.angle };
      bubble.give = { since: time, angle: bounce.angle, amount: -Math.min(0.3, 0.14 + bounce.force / 400) };
    }
    if (seconds < toss.flight.time) return;
    toss.landed = time;
    boat.spin = 0;
    bubble.give = { since: time, angle: Math.PI / 2, amount: -0.22 };
    bubble.ripples.push({ since: time, x: one.x }, { since: time + 260, x: one.x });
    spray(bubble, one.x, 10, random);
  }
  const since = time - toss.landed!;
  const plop = plopAt(since);
  home();
  const settled = smooth(Math.min(1, since / PLOP_MS));
  boat.y = plop.rise + afloat * settled;
  boat.dip = plop.dip;
  boat.tilt = plop.tilt + level * settled;
  const most = Math.sqrt(Math.max(0, wall * wall - (boat.y + boat.dip - FLOAT) ** 2));
  boat.x = clamp(boat.x, most);
  if (since >= PLOP_MS) bubble.toss = null;
}

export function settle(bubble: Bubble): void {
  if (bubble.toss === null && bubble.charge === null) return;
  bubble.charge = null;
  bubble.toss = null;
  bubble.turned = null;
  bubble.give = null;
  bubble.dent = null;
  bubble.blow = null;
  bubble.ripples = [];
  bubble.home = 1;
  bubble.shark.pitch = 0;
  bubble.shark.pose = "side";
  bubble.phase = Math.PI / 3;
  bubble.sunk = bubble.shark.y - depthOf(bubble.size);
  Object.assign(bubble.boat, { x: homeOf(bubble), y: 0, tilt: 0, dip: 0, spin: 0 });
  bubble.next = bubble.time + 1200;
}

function swim(bubble: Bubble, dt: number): void {
  const { shark } = bubble;
  const reach = reachOf(bubble.size);
  const rate = ((Math.PI * 2) / (ROUND_MS / 1000)) * (1 + bubble.energy * 0.6);
  bubble.phase = (bubble.phase + rate * dt) % (Math.PI * 2);
  bubble.sunk += ((bubble.toss === null ? 0 : duckOf(bubble.size)) - bubble.sunk) * (1 - Math.exp(-dt * 2.5));
  const x = -reach * Math.cos(bubble.phase);
  const y = depthOf(bubble.size) + waves(bubble.time) * (radiusOf(bubble.size) / 34) + bubble.sunk;
  const vx = reach * Math.sin(bubble.phase) * rate;
  const vy = (y - shark.y) / Math.max(dt, 0.001);
  const end = Math.round(bubble.phase / Math.PI) * Math.PI;
  const since = (bubble.phase - end) / rate;
  const turn = TURN_MS / 2000 / (1 + bubble.energy * 0.6);
  const after: 1 | -1 = Math.cos(end) > 0 ? 1 : -1;
  shark.x = x;
  shark.y = y;
  if (Math.abs(since) < turn) {
    shark.facing = since < 0 ? (after === 1 ? -1 : 1) : after;
    shark.pose = Math.abs(since) < turn / 5 ? "front" : Math.abs(since) < (turn * 3) / 5 ? "narrow" : "quarter";
    shark.pitch -= clamp(shark.pitch, 5);
  } else {
    shark.facing = Math.sin(bubble.phase) >= 0 ? 1 : -1;
    shark.pose = "side";
    const wanted = clamp(Math.round((Math.atan2(vy, Math.abs(vx) + 3) * 36) / Math.PI) * 5, 15);
    shark.pitch = Math.round((shark.pitch + clamp(wanted - shark.pitch, 5)) / 5) * 5;
  }
}

function fly(bubble: Bubble, leap: Leap, random: () => number): void {
  const { shark } = bubble;
  const seconds = (bubble.time - leap.since) / 1000;
  const moved = along(leap.legs, seconds);
  shark.x = moved.at.x;
  shark.y = moved.at.y;
  const home = moved.leg === 4;
  const into = home ? seconds - lengthOf(leap.legs.slice(0, 4)) : seconds;
  const from = home ? leap.dir : leap.was;
  const to: 1 | -1 = home ? -1 : leap.dir;
  const turning = from !== to && into < 0.5;
  shark.pose = turning ? TURNING[Math.floor(into / 0.1)]! : "side";
  shark.facing = turning && into < 0.25 ? from : to;
  const tangent = (Math.atan2(moved.speed.y, Math.abs(moved.speed.x) + (moved.leg === 2 ? 0 : 8)) * 180) / Math.PI;
  shark.pitch = turning ? 0 : clamp(tangent, 50);
  const passed = moved.leg >= 3 ? 2 : moved.leg >= 2 ? 1 : 0;
  if (passed > leap.splashed) {
    splash(bubble, (passed === 1 ? leap.legs[2]!.from : leap.legs[2]!.to).x, random);
    leap.splashed = passed;
  }
  if (seconds < lengthOf(leap.legs)) return;
  bubble.phase = (Math.PI * 4) / 3;
  bubble.sunk = shark.y - depthOf(bubble.size) - waves(bubble.time) * (radiusOf(bubble.size) / 34);
  bubble.leap = null;
}

export function stepBubble(bubble: Bubble, ms: number, heard: Heard, random: () => number): void {
  const dt = ms / 1000;
  bubble.time += ms;
  const { boat, time } = bubble;
  const radius = radiusOf(bubble.size);
  if (heard.typed) {
    bubble.typed = time;
    bubble.due ??= Math.max(time + 320 + random() * 280, bubble.leapt + REST_MS);
  }
  bubble.energy = time - bubble.typed < CALM_MS ? Math.min(1, bubble.energy + dt * 1.5) : Math.max(0, bubble.energy - dt);
  if (bubble.due !== null && time - bubble.typed >= CALM_MS) bubble.due = null;
  const { toss, charge } = bubble;
  const landed = toss === null || toss.landed !== null;
  const typedLeap = bubble.due !== null && time >= bubble.due;
  const turn = time >= bubble.next && time - bubble.typed >= CALM_MS && bubble.due === null;
  const act = turn && bubble.leap === null && (charge === null || charge.aimed === null) ? nextAct(random(), bubble.kicks) : null;
  if (bubble.leap === null && landed && (typedLeap || act === "leap")) {
    if (charge !== null) bubble.phase = bubble.shark.facing === 1 ? Math.PI / 2 : (Math.PI * 3) / 2;
    bubble.charge = null;
    bubble.turned = null;
    bubble.home = 1;
    bubble.leap = jump(bubble);
    bubble.leapt = time;
    bubble.due = null;
    bubble.kicks = 0;
  } else if (act === "kick") {
    hunt(bubble, (bubble.struck === 0 ? FIRST_STRIKE_MS - time : HUNT_MS) / 1000);
  }
  if (bubble.leap !== null) {
    fly(bubble, bubble.leap, random);
    if (bubble.leap === null) bubble.next = time;
  } else if (bubble.charge !== null) follow(bubble, bubble.charge, random);
  else swim(bubble, dt);
  bubble.tail += dt * (7 + bubble.energy * 1.5);
  bubble.shark.tail = bubble.toss?.since === time ? 1 : Math.floor(bubble.tail) % 4;

  if (random() < dt * (0.4 + bubble.energy * 5) && bubble.shark.y > 6 && bubble.soaps.length < 40) {
    bubble.soaps.push({ x: bubble.shark.x + bubble.shark.facing * 9, y: bubble.shark.y, vx: 0, vy: -9, wide: random() < 0.6 ? 1 : 3, ink: "grey", age: 0, life: 500 + random() * 500, drop: false });
  }
  for (const one of bubble.soaps) {
    one.age += ms;
    if (one.drop) one.vy += 70 * dt;
    else {
      one.vx *= Math.exp(-3 * dt);
      one.vy += (-7 - one.vy) * Math.min(1, 3 * dt);
      one.x += Math.sin((time + one.life * 7) / 140) * 3 * dt;
    }
    one.x += one.vx * dt;
    one.y += one.vy * dt;
    const far = Math.hypot(one.x, one.y);
    const most = radius - one.wide - 1;
    if (far > most) {
      one.x *= most / far;
      one.y *= most / far;
      one.age = Math.max(one.age, one.life - POP_MS);
    }
  }

  drift(bubble, dt, random);
  const behind = (one: Soap): boolean => Math.hypot(one.x - boat.x, one.y - (boat.y + boat.dip - FLOAT)) > DISC + 0.5 + one.wide / 2;
  bubble.ripples = bubble.ripples.filter((one) => time - one.since < RIPPLE_MS);
  bubble.soaps = bubble.soaps.filter((one) => one.age < one.life && !(one.drop && one.vy > 0 && one.y > 0) && behind(one));
  bubble.bob = Math.sin((time / 5000) * Math.PI * 2) * SWAY;
  const since = time % 9000;
  bubble.squash = time > 9000 && since < 1500 ? Math.sin(since / 95) * 1.2 * (1 - since / 1500) : 0;
  const away = heard.near === null ? { x: 0, y: 0 } : { x: -heard.near.x * 3, y: -heard.near.y * 3 };
  const ease = Math.min(1, dt * 5);
  bubble.lean = { x: bubble.lean.x + (away.x - bubble.lean.x) * ease, y: bubble.lean.y + (away.y - bubble.lean.y) * ease };
}
