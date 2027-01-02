export type Dot = [number, number, number];

const SHUT = [
  ".............##...........",
  "............###...........",
  "###........####...........",
  ".###......#####...........",
  "..###..###########........",
  "...###################....",
  "....###########g#########.",
  "....###########g#####e####",
  "....########g#g###########",
  "...###++++++g#.....#######",
  "..###.+++++++++++++++++++.",
  ".###......###+++++++++....",
  "##........###.............",
  "..........#...............",
];

const HALF = [
  ".............##...........",
  "............###...........",
  "###........####...........",
  ".###......#####...........",
  "..###..###########........",
  "...###################....",
  "....###########g#########.",
  "....###########g#####e####",
  "....########g#g###########",
  "...###++++++g#.#..#..#.###",
  "..###.+++++++++...........",
  ".###......###++++#++#++...",
  "##........###.+++++++++...",
  "..........#...............",
];

const WIDE = [
  ".............##...........",
  "............###......####.",
  "###........####....#######",
  ".###......#####..####e####",
  "..###..################.##",
  "...######################.",
  "....###########g#..#..#...",
  "....###########g#.........",
  "....########g#g##.........",
  "...###++++++g#+++#..#..#..",
  "..###.+++++++++++++++++...",
  ".###......###+++++++++....",
  "##........###.............",
  "..........#...............",
];

const TAILS = [
  ["", "", "###", ".###", "..###", "", "", "", "", "", "..###", ".###", "##", ""],
  ["", "", ".###", "..###", "..###", "", "", "", "", "", "..###", "..##", ".##", ""],
  ["", "", "..###", "...##", "...##", "", "", "", "", "", "...##", "..##", "..#", ""],
];

const FRONT = [
  ".......##.......",
  ".......##.......",
  "......####......",
  "....########....",
  "...##########...",
  "..###e####e###..",
  "..############..",
  ".##############.",
  "#####.#..#.#####",
  "###.#......#.###",
  "##..#.#..#.#..##",
  "#....++++++....#",
  "......++++......",
];

const QUARTER = [
  "........##........",
  ".......###........",
  "......####........",
  ".##..########.....",
  "..#############...",
  "...############e#.",
  "....##############",
  "...###########.#.#",
  "..###++++####.....",
  ".##...+++++++#+#..",
  "........##.++++...",
  ".......##.........",
];

const FISH = [
  ["#...###..", "##.#####.", ".######e#", "##.#####.", "#...###.."],
  [".#..###..", ".#.#####.", ".######e#", ".#.#####.", ".#..###.."],
];

export const WEED = [
  [".#.", "#..", ".#.", "..#", ".#."],
  ["#..", ".#.", "..#", ".#.", ".#."],
];
export const STONE = [".##..", "####."];

export type Mouth = 0 | 1 | 2;
export type Pose = "side" | "quarter" | "front";

const MOUTHS = [SHUT, HALF, WIDE];
const cache = new Map<string, Dot[]>();

const SAMPLES = [-0.33, 0, 0.33];

const toneOf = (cell: string): number => (cell === "+" ? 0.45 : 1);

function withTail(rows: readonly string[], tail: readonly string[]): string[] {
  return rows.map((row, y) => {
    const end = tail[y] ?? "";
    if (end === "") return row;
    return [...row].map((cell, x) => (x < 5 ? (end[x] ?? ".") : cell)).join("");
  });
}

function turned(rows: readonly string[], degrees: number): Dot[] {
  const height = rows.length;
  const width = Math.max(...rows.map((row) => row.length));
  const middle = { x: (width - 1) / 2, y: (height - 1) / 2 };
  const a = (degrees * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const reach = Math.ceil(Math.hypot(width, height) / 2);
  const dots: Dot[] = [];
  const holes = new Set<string>();
  rows.forEach((row, y) => [...row].forEach((cell, x) => {
    if (cell !== "e" && cell !== "g") return;
    const dx = x - middle.x;
    const dy = y - middle.y;
    holes.add(`${Math.round(dx * cos + dy * sin + middle.x) - Math.round(middle.x)},${Math.round(-dx * sin + dy * cos + middle.y) - Math.round(middle.y)}`);
  }));
  for (let v = -reach; v <= reach; v += 1) for (let u = -reach; u <= reach; u += 1) {
    if (holes.has(`${u},${v}`)) continue;
    let full = 0;
    let pale = 0;
    for (const sy of SAMPLES) for (const sx of SAMPLES) {
      const du = u + sx + Math.round(middle.x) - middle.x;
      const dv = v + sy + Math.round(middle.y) - middle.y;
      const cell = rows[Math.round(du * sin + dv * cos + middle.y)]?.[Math.round(du * cos - dv * sin + middle.x)];
      if (cell === undefined || cell === ".") continue;
      if (cell === "+") pale += 1;
      else full += 1;
    }
    if (full + pale >= 5) dots.push([u, v, full >= pale ? 1 : toneOf("+")]);
  }
  return dots;
}

export function sharkDots(pose: Pose, mouth: Mouth, tail: number, angle: number, dir: number): Dot[] {
  const key = `${pose}|${mouth}|${tail}|${angle}|${dir}`;
  const held = cache.get(key);
  if (held !== undefined) return held;
  const rows = pose === "front" ? FRONT : pose === "quarter" ? QUARTER : withTail(MOUTHS[mouth] ?? SHUT, TAILS[tail] ?? []);
  const dots = turned(rows, pose === "side" ? angle : 0).map(([x, y, tone]): Dot => [dir < 0 ? -x : x, y, tone]);
  cache.set(key, dots);
  return dots;
}

export function fishDots(frame: number, dir: number): Dot[] {
  return turned(FISH[frame % FISH.length] ?? [], 0).map(([x, y, tone]): Dot => [dir < 0 ? -x : x, y, tone]);
}
