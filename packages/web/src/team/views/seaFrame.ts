import { fishDots, sharkDots, STONE, WEED, type Dot } from "./seaArt";
import { LINE, ROWS, type Sea } from "./seaSim";

const EDGE = 24;
const PALE = 0.45;
const CRESTS = "...##.......###.......##...........####.....";

const DEPTHS = [
  { y: 22, every: 5, gap: 61, long: 2, from: 9 },
  { y: 27, every: 9, gap: 83, long: 1, from: 40 },
  { y: 31, every: 7, gap: 97, long: 3, from: 71 },
  { y: 36, every: 12, gap: 59, long: 1, from: 23 },
  { y: 40, every: 8, gap: 113, long: 2, from: 55 },
];

const BUBBLES = [{ at: 0.14, every: 61, from: 5 }, { at: 0.68, every: 97, from: 40 }, { at: 0.42, every: 149, from: 92 }, { at: 0.9, every: 113, from: 17 }];

const FLOOR = [{ at: 0.2, kind: "weed" }, { at: 0.47, kind: "stone" }, { at: 0.79, kind: "weed" }] as const;

const thinned = (x: number, y: number, cols: number): boolean => {
  const near = Math.min(x, cols - 1 - x);
  return near >= EDGE || (((x * 7 + y * 3) % 11) + 0.5) / 11 < near / EDGE;
};

const placed = (dots: readonly Dot[], x: number, y: number): Dot[] => {
  if (dots.length === 0) return [];
  const rows = dots.map((one) => one[1]);
  const top = Math.round(y) + Math.min(...rows);
  const bottom = Math.round(y) + Math.max(...rows);
  const lift = top < 0 ? -top : bottom >= ROWS ? ROWS - 1 - bottom : 0;
  return dots.map(([dx, dy, tone]) => [Math.round(x) + dx, Math.round(y) + dy + lift, tone]);
};

function water(sea: Sea): Dot[] {
  const { cols, tick } = sea;
  const dots: Dot[] = [];
  const run = Math.floor(tick / 2);
  for (let col = 0; col < cols; col += 1) {
    const pushed = sea.swells.reduce((most, one) => {
      const off = Math.abs(col - one.x);
      const high = off > 2 && off < 12 ? Math.round((one.life > 4 ? 3 : 2) * (1 - Math.abs(off - 6) / 7)) : 0;
      return Math.max(most, high);
    }, 0);
    const crest = CRESTS[(col + run) % CRESTS.length] === "#" ? 1 : 0;
    dots.push([col, LINE - Math.max(pushed, crest), 1]);
  }
  for (const depth of DEPTHS) {
    const drift = Math.floor(tick / depth.every);
    for (let start = depth.from; start < cols + depth.gap; start += depth.gap) {
      for (let i = 0; i < depth.long; i += 1) {
        const col = (((start + i - drift) % (cols + depth.gap)) + cols + depth.gap) % (cols + depth.gap);
        if (col < cols) dots.push([col, depth.y, PALE]);
      }
    }
  }
  for (const bubble of BUBBLES) {
    const age = (tick + bubble.from) % bubble.every;
    const row = ROWS - 3 - Math.floor(age / 2);
    if (row > LINE + 1) dots.push([Math.round(bubble.at * cols) + (Math.floor(age / 5) % 2), row, PALE]);
  }
  for (const thing of FLOOR) {
    const rows = thing.kind === "stone" ? STONE : (WEED[Math.floor(tick / 9) % WEED.length] ?? []);
    rows.forEach((row, y) => [...row].forEach((cell, x) => {
      if (cell === "#") dots.push([Math.round(thing.at * cols) + x, ROWS - rows.length + y, PALE]);
    }));
  }
  return dots;
}

export function frameOf(sea: Sea): Dot[] {
  const { shark, fish, cols, tick } = sea;
  const quick = sea.mood.kind === "chase" || sea.mood.kind === "lunge";
  const tail = [0, 1, 2, 1][(quick ? tick : Math.floor(tick / 2)) % 4] ?? 0;
  const body = placed(sharkDots(shark.pose, shark.mouth, tail, shark.angle, shark.dir), shark.x, shark.y);
  const prey = fish === null ? [] : placed(fishDots(Math.floor(tick / 2), fish.dir), fish.x, fish.y);
  const taken = new Set<number>();
  for (const [x, y] of [...body, ...prey]) for (let dx = -1; dx <= 1; dx += 1) for (let dy = -1; dy <= 1; dy += 1) taken.add((y + dy) * 1000 + x + dx);
  const back = water(sea).filter(([x, y]) => !taken.has(y * 1000 + x) && thinned(x, y, cols));
  const specks: Dot[] = sea.specks.map((one) => [Math.round(one.x), Math.round(one.y), one.life < 3 ? PALE : 1]);
  return [...back, ...body, ...prey, ...specks].filter(([x, y]) => x >= 0 && x < cols && y >= 0 && y < ROWS);
}
