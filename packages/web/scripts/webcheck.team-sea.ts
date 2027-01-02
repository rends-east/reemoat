import { check } from "./webcheck.env.js";

const { createSea, stepSea, DEEP, ROWS } = await import("../src/team/views/seaSim.js");
const { frameOf } = await import("../src/team/views/seaFrame.js");
type Sea = ReturnType<typeof createSea>;
type At = { x: number; y: number };

const COLS = 160;
const SECOND = 12;
const dice = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const play = (seed: number, ticks: number, hand: (tick: number) => At | null, each?: (sea: Sea, before: Sea) => void): Sea => {
  const random = dice(seed);
  let sea = createSea(COLS);
  for (let tick = 0; tick < ticks; tick += 1) {
    const at = hand(tick);
    const last = tick === 0 ? null : hand(tick - 1);
    const before = sea;
    sea = stepSea(sea, { at, moved: at !== null && (last === null || last.x !== at.x || last.y !== at.y) }, random);
    each?.(sea, before);
  }
  return sea;
};
const seeds = Array.from({ length: 40 }, (_, index) => index * 7919 + 3);

let twice = 0;
const seen = new Set<string>();
let out = 0;
let high = ROWS;
let strays = 0;
for (const seed of seeds) {
  play(seed, 60 * SECOND, () => null, (sea, before) => {
    if (sea.fish !== null) strays += 1;
    if (sea.mood.kind === "way") seen.add(sea.mood.way);
    if (sea.mood.kind === "way" && before.mood.kind === "way" && sea.mood.plan !== before.mood.plan && sea.mood.plan.length > before.mood.plan.length && sea.mood.way === before.mood.way) twice += 1;
    if (sea.shark.y < 0 || sea.shark.y > DEEP + 2 || sea.shark.x < 0 || sea.shark.x > COLS) out += 1;
    high = Math.min(high, sea.shark.y);
  });
}
check("alone, the shark goes every way it knows", seen.size, 5);
check("and never the same one twice running", twice, 0);
check("it leaps clear of the water and stays in the picture", [high < 14, out], [true, 0]);
check("no fish comes without a pointer", strays, 0);

const slow = seeds.filter((seed) => play(seed, 4 * SECOND, (tick) => ({ x: 120 - tick * 0.5, y: 32 })).caught > 0).length;
check("a slow pointer is caught within four seconds", slow >= seeds.length * 0.95, true);

const quick = seeds.filter((seed) => play(seed, 3 * SECOND, (tick) => ({ x: Math.floor(tick / 2) % 2 === 0 ? 20 : 140, y: 30 })).caught > 0).length;
check("a quick one gets away for three seconds", quick, 0);

let left = 0;
let drawn = 0;
for (const seed of seeds.slice(0, 10)) {
  play(seed, 10 * SECOND, (tick) => ({ x: 80 + 120 * Math.sin(tick / 9), y: 24 + 60 * Math.cos(tick / 7) }), (sea) => {
    if (sea.fish !== null && !sea.fish.fleeing && (sea.fish.x < 0 || sea.fish.x > COLS || sea.fish.y < 0 || sea.fish.y > ROWS)) left += 1;
    drawn += frameOf(sea).filter(([x, y]) => x < 0 || y < 0 || x >= COLS || y >= ROWS).length;
  });
}
check("a pointer outside the sea does not take the fish out of it", left, 0);
check("nothing is drawn outside the picture, so never over the words", drawn, 0);

const rested = play(11, 12 * SECOND, (tick) => (tick < 2 * SECOND ? { x: tick % 4 < 2 ? 20 : 140, y: 30 } : null));
check("the pointer gone, the fish flees and the shark goes back to its ways", [rested.fish, rested.mood.kind], [null, "way"]);
