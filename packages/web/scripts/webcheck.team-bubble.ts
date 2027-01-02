import { check } from "./webcheck.env.js";

const { createBubble, stepBubble, radiusOf, REST_MS, SWAY } = await import("../src/team/chat/bubbleSim.js");
const { swimmer, angleOf } = await import("../src/team/chat/bubbleArt.js");
const { soapCells } = await import("../src/team/chat/bubbleFrame.js");
const { burstFrame, BURST_MS, DIVE_MS, POP_MS } = await import("../src/team/chat/bubbleBurst.js");
type Bubble = ReturnType<typeof createBubble>;

const FRAME = 16;
const SECOND = 1000;
const dice = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const play = (size: number, seed: number, ms: number, typed: (at: number) => boolean, each?: (bubble: Bubble, at: number) => void): Bubble => {
  const random = dice(seed);
  const bubble = createBubble(size);
  for (let at = 0; at < ms; at += FRAME) {
    stepBubble(bubble, FRAME, { typed: typed(at), near: null }, random);
    each?.(bubble, at);
  }
  return bubble;
};
const seeds = Array.from({ length: 12 }, (_, index) => index * 7919 + 3);
const sizes = [70, 56, 48];
const body = (bubble: Bubble) => swimmer(bubble.shark.pose, bubble.shark.tail, bubble.shark.facing, angleOf(bubble.shark.pitch)).map(([x, y]) => ({ x: x + bubble.shark.x, y: y + bubble.shark.y }));
const beyond = (bubble: Bubble, cells: { x: number; y: number }[]): number => cells.filter((cell) => Math.hypot(cell.x, cell.y) > radiusOf(bubble.size) + 1.5).length;

const out: Record<number, number> = {};
const hit: Record<number, number> = {};
let sunk = 0;
let jumps = 0;
let pale = 0;
let squares = 0;
const poses = new Set<string>();
for (const size of sizes) {
  out[size] = 0;
  hit[size] = 0;
  for (const seed of seeds) {
    let last: { x: number; y: number } | null = null;
    play(size, seed, 60 * SECOND, (at) => at % 16000 > 11000 && at % 160 < FRAME, (bubble) => {
      const { shark, boat } = bubble;
      const cells = body(bubble);
      const soaps = bubble.soaps.map((soap) => soapCells(soap));
      out[size] = (out[size] ?? 0) + beyond(bubble, cells) + beyond(bubble, soaps.flat());
      if (bubble.leap !== null && shark.y < -4 && cells.some((cell) => Math.hypot(cell.x - boat.x, cell.y - (boat.y - 4)) < 6.5)) hit[size] = (hit[size] ?? 0) + 1;
      if (boat.y > 1 || Math.abs(bubble.bob) > SWAY + 0.5) sunk += 1;
      if (last !== null && Math.hypot(shark.x - last.x, shark.y - last.y) > (bubble.leap === null ? 0.8 : 1.6)) jumps += 1;
      last = { x: shark.x, y: shark.y };
      if (cells.length < 20) pale += 1;
      squares += soaps.filter((one) => one.length === 4 && new Set(one.map((cell) => Math.round(cell.x))).size === 2 && new Set(one.map((cell) => Math.round(cell.y))).size === 2 && Math.max(...one.map((cell) => cell.x)) - Math.min(...one.map((cell) => cell.x)) < 1.5).length;
      poses.add(shark.pose);
    });
  }
}
check("nothing leaves the bubble before it bursts, at each of its three sizes", out, { 70: 0, 56: 0, 48: 0 });
check("the shark glides: no jump between two frames, and its body is always whole", [jumps, pale], [0, 0]);
check("it turns through every pose instead of flipping", [...poses].sort(), ["front", "narrow", "quarter", "side"]);
check("a leap never goes through the agent's sign", hit, { 70: 0, 56: 0, 48: 0 });
check("the sign stays afloat and the bubble sways by no more than it says", sunk, 0);
check("a splash is made of rings and dots, never of squares", squares, 0);

const leaps = (seed: number, ms: number, typed: (at: number) => boolean): number[] => {
  const begun: number[] = [];
  let flying = false;
  play(70, seed, ms, typed, (bubble, at) => {
    if (bubble.leap !== null && !flying) begun.push(at);
    flying = bubble.leap !== null;
  });
  return begun;
};
const typing = seeds.map((seed) => leaps(seed, 20 * SECOND, (at) => at >= 3000 && at % 128 < FRAME).filter((at) => at >= 3000));
check("typing brings the first leap within a second and a half, in most of its places", typing.filter(([first = Infinity]) => first <= 4500).length >= seeds.length * 0.9, true);
check("and then no oftener than it says", typing.every((begun) => begun.every((at, index) => index === 0 || at - (begun[index - 1] ?? 0) >= REST_MS)), true);
check("left alone it leaps now and then", seeds.every((seed) => { const count = leaps(seed, 120 * SECOND, () => false).length; return count >= 3 && count <= 9; }), true);

const late = seeds.map((seed) => play(70, seed, 2000 + (seed % 9000), () => false));
const weight = (bubble: Bubble, ms: number): number => burstFrame(bubble, ms).cells.reduce((sum, cell) => sum + cell.alpha, 0);
check("the burst dives, pierces and is over within two and a half seconds", [DIVE_MS < POP_MS, POP_MS <= 750, BURST_MS <= 2500], [true, true, true]);
check("nothing is left at its end", late.every((bubble) => burstFrame(bubble, BURST_MS).cells.length === 0 && burstFrame(bubble, BURST_MS).shark === null), true);
check("the shark keeps its full colour until the last moment", late.every((bubble) => [0, 400, 800, 1200, 1600, 1900].every((ms) => { const { shark } = burstFrame(bubble, ms); return shark === null || shark.alpha === 1; })), true);
check("the little bubbles go one after the other, not all at once", late.every((bubble) => weight(bubble, 900) > weight(bubble, 1500) && weight(bubble, 1500) > weight(bubble, 2000) && weight(bubble, 1500) > 0), true);

const { DISC, FLOAT, mirror, wallOf } = await import("../src/team/chat/bubbleKick.js");
const kicked = seeds.map((seed) => {
  const begun: number[] = [];
  const bounces: number[] = [];
  const sides = new Set<number>();
  let outside = 0;
  let through = 0;
  let jump = 0;
  let seen: object | null = null;
  let last: { x: number; y: number } | null = null;
  const bubble = play(70, seed, 120 * SECOND, () => false, (one, at) => {
    const middle = { x: one.boat.x, y: one.boat.y - FLOAT };
    if (Math.hypot(middle.x, middle.y) + DISC > radiusOf(one.size) + 0.5) outside += 1;
    if (last !== null && Math.hypot(middle.x - last.x, middle.y - last.y) > 3) jump += 1;
    last = middle;
    if (one.toss !== null && one.toss !== seen) {
      seen = one.toss;
      begun.push(at);
      bounces.push(one.toss.flight.bounces.length);
      sides.add(Math.sign(one.toss.flight.parts[0]!.speed.x));
    }
    if (one.toss !== null && one.toss.landed === null && body(one).filter((cell) => Math.hypot(cell.x - middle.x, cell.y - middle.y) < DISC - 2).length > 0) through += 1;
  });
  return { begun, bounces, sides, outside, through, jump, bubble };
});
const apart = kicked.flatMap(({ begun }) => begun.slice(1).map((at, index) => at - (begun[index] ?? 0)));
const all = kicked.flatMap(({ bounces }) => bounces);
check("the first blow comes within four seconds", kicked.every(({ begun }) => (begun[0] ?? Infinity) <= 4000), true);
check("then one in six or seven seconds, and twice that only across a leap", [apart.every((gap) => gap >= 5900 && gap <= 13000), apart.filter((gap) => gap <= 7200).length >= apart.length * 0.7], [true, true]);
check("the sign bounces every time, twice as a rule, and is struck from both sides", [all.every((count) => count >= 1 && count <= 3), all.filter((count) => count >= 2).length >= all.length * 0.8, kicked.every(({ sides }) => sides.size === 2)], [true, true, true]);
check("it never leaves the bubble, never jumps, and never flies through the shark", kicked.map(({ outside, jump, through }) => outside + jump + through), kicked.map(() => 0));
const turned = mirror({ x: 3, y: -4 }, { x: 1, y: 0 }, 1, 1);
check("a wall throws back what comes straight and keeps what goes along", [turned.x, turned.y, wallOf(70) < 70 - DISC], [-3, -4, true]);
