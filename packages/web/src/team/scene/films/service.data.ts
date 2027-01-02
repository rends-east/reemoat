import { at, mix, move, round, soft, span, spring, tickParts, turn, type Frame, type Parts } from "../parts/timeline";

export const LENGTH = 15;
const STILL = 14;
const PANS = [[1.9, 2.55], [4.4, 5.05], [7.6, 8.45], [9.7, 10.2], [11.65, 12.2], [14.3, 14.55]] as const;
export const CENTRES = [[0.8, 8.2], [0, 1], [0, 12.2], [0, 11.7], [0, 3.6], [0.6, 22.3]] as const;
const FACE = 72;
const MIDDLE = [182, 205] as const;

export const WORDS = [["Build", "your"], ["first", "agent"]] as const;
export const SIGNS = [{ key: "code", x: 74, y: 142 }, { key: "docs", x: 290, y: 142 }, { key: "tests", x: 182, y: 286 }] as const;
export const STEPS = [{ key: "one", done: 5.7, width: 200 }, { key: "two", done: 6.35, width: 156 }, { key: "three", done: 7, width: 180 }] as const;
export const COLUMNS = { todo: 42, done: 186, width: 136, top: 120, height: 226 } as const;
const ROW = { top: 152, step: 32, inset: 6 } as const;
const SENT = [8.7, 8.1, 8.3] as const;
export const CARDS = [
  { key: "a", who: 0, row: 0, sent: SENT[0] },
  { key: "b", who: 1, row: 1, sent: 8.5 },
  { key: "c", who: 2, row: 2, sent: SENT[2] },
  { key: "d", who: 1, row: 3, sent: SENT[1] },
  { key: "e", who: 2, row: 0 },
  { key: "f", who: 0, row: 1 },
] as const;
export const TEAM = [{ key: "builder", board: 182, peek: 182, slogan: 182 }, { key: "designer", board: 92, peek: 118, slogan: 120 }, { key: "tester", board: 272, peek: 246, slogan: 244 }] as const;
const FLIGHT = 0.6;
const TASK = { x: 42, y: 100 } as const;
const NOTE = { x: 42, y: 166 } as const;

const ramp = (t: number, from: number, long: number): number => soft(span(t, from, from + long));
const glide = (t: number, from: number, long: number): number => move(span(t, from, from + long));
const grown = (t: number, from: number, long: number): number => (t <= from ? 0 : spring(span(t, from, from + long)));
const held = (t: number, up: number, down: number, long = 0.3): number => ramp(t, up, long) * (1 - ramp(t, down, long));
const placed = (x: number, y: number, scale = 1): string => at(x, y, scale === 1 ? "" : ` scale(${round(scale, 1000)})`);

function opening(t: number): Parts {
  const parts: Parts = {};
  WORDS.flat().forEach((_, index) => {
    const shown = t >= 14.4 ? ramp(t, 14.5 + index * 0.07, 0.26) : 1 - ramp(t, 1.75, 0.3);
    parts[`word${index}`] = { opacity: shown, move: at(0, t >= 14.4 ? 10 * (1 - shown) : -14 * (1 - shown)) };
  });
  const way = glide(t, 2, 0.55);
  parts["dot"] = { opacity: held(t, 1.4, 2.15), move: placed(mix(294, MIDDLE[0], way) - 6, mix(224, 142, way) - 6, grown(t, 1.4, 0.35) * (1 + 2.4 * way)) };
  const ripple = span(t, 1.45, 1.95);
  parts["ripple"] = { opacity: ripple > 0 && ripple < 1 ? 0.6 * (1 - ripple) : 0, move: placed(283, 213, 0.4 + 1.6 * soft(ripple)) };
  return parts;
}

interface Pose {
  x: number;
  y: number;
  s: number;
  o: number;
}

const between = (a: Pose, b: Pose, p: number): Pose => ({ x: mix(a.x, b.x, p), y: mix(a.y, b.y, p), s: mix(a.s, b.s, p), o: mix(a.o, b.o, p) });

function gathered(t: number, index: number): Pose {
  const own = TEAM[index]!;
  const up = glide(t, 10.3 + index * 0.1, 0.45);
  const away = glide(t, 11.65, 0.55);
  const bob = Math.sin(Math.PI * span(t, 10.9 + index * 0.12, 11.2 + index * 0.12));
  const peek: Pose = { x: own.peek, y: NOTE.y + 34 - 46 * up - 7 * bob, s: 0.75, o: ramp(t, 10.3 + index * 0.1, 0.15) };
  return between(peek, { x: own.slogan, y: 124, s: 0.667, o: 1 - ramp(t, 14.35, 0.3) }, away);
}

function face(t: number, index: number): Pose {
  const own = TEAM[index]!;
  if (t >= 10.2) return gathered(t, index);
  const board: Pose = { x: own.board, y: 72, s: 0.69, o: 1 };
  const melted: Pose = between(board, { x: MIDDLE[0], y: MIDDLE[1], s: 0.3, o: 0 }, glide(t, 9.7, 0.45));
  const sent = SENT[index]!;
  const bob = Math.sin(Math.PI * span(t, sent - 0.15, sent + 0.25));
  const sending: Pose = { ...melted, y: melted.y - 7 * bob, s: melted.s + 0.06 * bob };
  if (index > 0) {
    const come = glide(t, 7.75 + index * 0.1, 0.45);
    return { ...sending, y: sending.y - 14 * (1 - come), s: sending.s * (0.8 + 0.2 * come), o: sending.o * ramp(t, 7.75 + index * 0.1, 0.3) };
  }
  if (t >= 8.15) return sending;
  const born: Pose = { x: 294, y: 224, s: 12 / FACE, o: 0 };
  const big: Pose = { x: 182, y: 142, s: 1.38, o: 1 };
  const way = glide(t, 2, 0.55);
  let pose: Pose = { ...between(born, big, way), o: ramp(t, 2.1, 0.3) };
  pose = between(pose, { x: 182, y: TASK.y, s: 0.84, o: 1 }, glide(t, 4.4, 0.65));
  return between(pose, board, glide(t, 7.6, 0.68));
}

function meeting(t: number): Parts {
  const parts: Parts = {};
  const typed = Math.ceil(span(t, 2.55, 3) * 7) / 7;
  parts["name"] = { opacity: held(t, 2.5, 4.4, 0.2), clip: `inset(-4px ${round((1 - typed) * 100)}% -4px 0px)` };
  SIGNS.forEach((sign, index) => {
    const come = glide(t, 2.9 + index * 0.18, 0.45);
    const gone = glide(t, 4.35, 0.4);
    const out = come * (1 - gone);
    parts[`sign.${sign.key}`] = {
      opacity: ramp(t, 2.9 + index * 0.18, 0.25) * (1 - ramp(t, 4.35, 0.25)),
      move: placed(mix(182, sign.x, out) - 32, mix(142, sign.y, out) - 32, 0.5 + 0.5 * out),
    };
  });
  return parts;
}

function working(t: number): Parts {
  const come = glide(t, 4.4, 0.65);
  const back = glide(t, 7.6, 0.68);
  const parts: Parts = {
    task: {
      opacity: ramp(t, 4.4, 0.25) * (1 - ramp(t, 7.75, 0.3)),
      move: placed(mix(TASK.x, COLUMNS.todo + ROW.inset, back), mix(mix(TASK.y + 36, TASK.y, come), ROW.top, back), mix(1, 0.443, back)),
    },
    busy: { opacity: ramp(t, 5.05, 0.25), move: turn(t) },
    "busy.words": { opacity: ramp(t, 5.05, 0.25) },
  };
  for (const step of STEPS) {
    Object.assign(parts, tickParts(`step.${step.key}`, t, step.done));
    parts[`bar.${step.key}`] = { opacity: 0.6 + 0.4 * ramp(t, step.done, 0.3) };
  }
  return parts;
}

const slot = (row: number): number => ROW.top + row * ROW.step;

function board(t: number): Parts {
  const melt = glide(t, 9.7, 0.45);
  const gone = 1 - ramp(t, 9.7, 0.3);
  const label = ramp(t, 7.85, 0.3) * gone;
  const parts: Parts = { "col.todo": { opacity: label }, "col.done": { opacity: label } };
  TEAM.forEach((one, index) => {
    const pose = face(t, index);
    parts[`who.${one.key}`] = { opacity: ramp(t, 8, 0.25) * gone };
    parts[`orbit.${one.key}`] = { opacity: held(t, 7.95 + index * 0.08, 9.65, 0.25), move: `${at(pose.x - 30, pose.y - 30)} ${turn(t + index * 0.3)}` };
  });
  CARDS.forEach((card, index) => {
    const flies = "sent" in card;
    const way = flies ? glide(t, card.sent, FLIGHT) : 0;
    const lift = Math.sin(Math.PI * way);
    const x = flies ? mix(COLUMNS.todo, COLUMNS.done, way) + ROW.inset : COLUMNS.done + ROW.inset;
    const y = slot(card.row + (flies ? 0 : 4 * glide(t, 8.0, 0.45)));
    const arrived = flies ? ramp(t, card.sent + FLIGHT - 0.12, 0.2) : 1;
    const come = glide(t, 7.75 + index * 0.05, 0.4);
    parts[`card.${card.key}`] = {
      opacity: ramp(t, 7.75 + index * 0.05, 0.3) * gone,
      move: placed(mix(x, MIDDLE[0] - 62, melt * 0.7), mix(y + 12 * (1 - come), MIDDLE[1] - 15, melt * 0.7), (1 + 0.03 * lift) * (1 - 0.3 * melt)),
    };
    parts[`todo.${card.key}`] = { opacity: 1 - arrived };
    parts[`done.${card.key}`] = { opacity: arrived, move: `scale(${round(flies ? 0.6 + 0.4 * grown(t, card.sent + FLIGHT - 0.12, 0.35) : 1, 1000)})` };
  });
  return parts;
}

function centred(t: number): string {
  let x: number = CENTRES[0][0];
  let y: number = CENTRES[0][1];
  PANS.forEach(([from, to], index) => {
    const way = move(span(t, from, to));
    const next = CENTRES[(index + 1) % CENTRES.length]!;
    x = mix(x, next[0], way);
    y = mix(y, next[1], way);
  });
  return at(x, y);
}

function ending(t: number): Parts {
  const come = glide(t, 9.85, 0.5);
  const leave = glide(t, 11.65, 0.35);
  const gone = 1 - ramp(t, 14.35, 0.28);
  const first = ramp(t, 11.9, 0.4);
  const second = ramp(t, 12.55, 0.4);
  const run = span(t, 13.0, 13.6);
  return {
    ready: { opacity: ramp(t, 9.85, 0.3) * (1 - ramp(t, 11.65, 0.3)), move: placed(NOTE.x, NOTE.y + 14 * (1 - come) - 16 * leave, 0.86 + 0.14 * come) },
    "slogan.one": { opacity: first * gone, move: at(0, 12 * (1 - glide(t, 11.9, 0.5))) },
    "slogan.two": { opacity: second * gone, move: at(0, 12 * (1 - glide(t, 12.55, 0.5))) },
    glow: { opacity: run > 0 && run < 1 ? Math.min(1, 4 * run, 4 * (1 - run)) : 0 },
    "glow.run": { move: `translateX(${round(mix(-100, 250, move(run)))}%)` },
  };
}

export function frameAt(time: number): Frame {
  const t = time % LENGTH;
  const parts: Parts = { world: { move: centred(t) }, ...opening(t), ...meeting(t), ...working(t), ...board(t), ...ending(t) };
  TEAM.forEach((one, index) => {
    const pose = face(t, index);
    parts[`face.${one.key}`] = { opacity: pose.o, move: placed(pose.x - FACE / 2, pose.y - FACE / 2, pose.s) };
  });
  return { parts, pointer: { x: 0, y: 0, opacity: 0, scale: 1 }, ring: { x: 0, y: 0, opacity: 0, size: 0 } };
}

export const stillFrame = (): Frame => frameAt(STILL);
