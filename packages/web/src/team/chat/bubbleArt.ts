import type { Dot } from "../views/seaArt";

export type Pose = "side" | "quarter" | "narrow" | "front";

type Outline = readonly (readonly [number, number])[];

interface Shape { body: Outline[]; belly: Outline[]; kept: Outline; eyes: Outline }

const BODY: Outline = [[9.4, -1.5], [9.4, 1.5], [8, 2.8], [4, 3.4], [0, 3.2], [-3.5, 2], [-6.6, 0.8], [-6.6, -0.8], [-3.5, -1.8], [0, -2.8], [4, -3], [8, -2.5]];
const BACK_FIN: Outline = [[-0.6, -2.4], [-1.4, -6.8], [0, -7], [3.6, -2.6]];
const LOWER_FIN: Outline = [[0.4, 2.8], [3.4, 3], [0.8, 5.4], [-0.4, 5.4]];
const BELLY: Outline = [[9.4, 0.8], [9.4, 1.5], [8, 2.8], [4, 3.4], [0, 3.2], [-3.5, 2], [-3, 1], [0, 1], [5, 0.9]];

const tail = (swing: number): Outline => [[-6, -0.9], [-8.4, -3.6 + swing], [-10, -3.6 + swing], [-8.2, 0], [-9.6, 3.2 + swing], [-8, 3.2 + swing], [-6, 0.9]];

const FRONT: Shape = {
  body: [
    [[-1.2, -2.9], [1.2, -2.9], [2.8, -1.6], [3.1, 0.6], [2.2, 2.4], [0, 3], [-2.2, 2.4], [-3.1, 0.6], [-2.8, -1.6]],
    [[-1.4, -2.4], [-0.7, -7], [0.7, -7], [1.4, -2.4]],
    [[2.2, 0.8], [4.4, 3], [4.2, 4], [1.8, 2.6]],
    [[-2.2, 0.8], [-4.4, 3], [-4.2, 4], [-1.8, 2.6]],
  ],
  belly: [[[-2.6, 1], [2.6, 1], [2.2, 2.4], [0, 3], [-2.2, 2.4]]],
  kept: [[0, -4], [0, -5]],
  eyes: [[-1.6, -0.8], [1.6, -0.8]],
};

const SQUEEZE: Record<Exclude<Pose, "front">, number> = { side: 0.95, quarter: 0.74, narrow: 0.54 };
const SWING = [-0.8, 0, 0.8, 0];
const REACH = 12;

const flat = (pose: Exclude<Pose, "front">, swing: number): Shape => {
  const wide = SQUEEZE[pose];
  const squeeze = (outline: Outline): Outline => outline.map(([x, y]) => [x * wide, y]);
  return {
    body: [BODY, BACK_FIN, LOWER_FIN, tail(swing)].map(squeeze),
    belly: [squeeze(BELLY)],
    kept: squeeze([[0.6, -3.6], [0, -4.8], [-0.6, -5.8]]),
    eyes: squeeze(pose === "side" ? [[6.4, -0.7], [2.4, 0.4], [0.4, 0.4]] : [[6.4, -0.7]]),
  };
};

function inside(outline: Outline, x: number, y: number): boolean {
  let within = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i, i += 1) {
    const [ax, ay] = outline[i]!;
    const [bx, by] = outline[j]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within;
  }
  return within;
}

const cache = new Map<string, Dot[]>();

export function swimmer(pose: Pose, beat: number, facing: number, angle: number): Dot[] {
  const key = `${pose}|${beat}|${facing}|${angle}`;
  const held = cache.get(key);
  if (held !== undefined) return held;
  const shape = pose === "front" ? FRONT : flat(pose, SWING[beat % SWING.length]!);
  const turn = (angle * Math.PI) / 180;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const cells = new Map<string, Dot>();
  for (let y = -REACH; y <= REACH; y += 1) for (let x = -REACH; x <= REACH; x += 1) {
    let filled = 0;
    let pale = 0;
    for (let sample = 0; sample < 16; sample += 1) {
      const sx = (x - 0.375 + (sample % 4) * 0.25) * facing;
      const sy = y - 0.375 + Math.floor(sample / 4) * 0.25;
      const u = sx * cos + sy * sin;
      const v = sy * cos - sx * sin;
      if (u < -10.2 || u > 9.6 || v < -7.2 || v > 5.6) continue;
      if (!shape.body.some((outline) => inside(outline, u, v))) continue;
      filled += 1;
      if (shape.belly.some((outline) => inside(outline, u, v))) pale += 1;
    }
    if (filled >= 8) cells.set(`${x},${y}`, [x, y, pale * 2 > filled ? 0.45 : 1]);
  }
  const placed = ([u, v]: readonly [number, number]): [number, number] => [Math.round((u * cos - v * sin) * facing), Math.round(u * sin + v * cos)];
  for (const point of shape.kept) {
    const [x, y] = placed(point);
    cells.set(`${x},${y}`, [x, y, 1]);
  }
  for (const point of shape.eyes) {
    const [x, y] = placed(point);
    cells.delete(`${x},${y}`);
  }
  const dots = [...cells.values()];
  cache.set(key, dots);
  return dots;
}

export const angleOf = (pitch: number): number => {
  const step = Math.abs(pitch) > 15 ? 10 : 5;
  return Math.round(pitch / step) * step;
};
