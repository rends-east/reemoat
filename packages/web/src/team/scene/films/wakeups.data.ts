import { GREY, fade, at, director, dip, press, round, shot, soft, span, spring, track, typedParts, typing, windowParts, HEAD_ADD, listParts, type Frame, type Parts } from "../parts/timeline";

export const LENGTH = 20.4;
export const NOTE = "Publish the release notes";
export const HOURS = ["Fri, Jan 1, 18:00", "Fri, Jan 1, 22:00", "Sat, Jan 2, 02:00", "Sat, Jan 2, 06:00", "Sat, Jan 2, 10:00"] as const;
export const SKY = { left: 324, right: 744, base: 200, top: 90 } as const;
const MIDDLE = (SKY.left + SKY.right) / 2;
export const ARC = `M${SKY.left} ${SKY.base}Q${MIDDLE} ${2 * SKY.top - SKY.base} ${SKY.right} ${SKY.base}`;

export const MENU = { x: 516, y: 66, width: 388, height: 128 } as const;
export const SHEET = { x: 212, y: 40, width: 496, height: 304 } as const;
export const TODO = { x: 16, y: 102, width: 464, height: 22 } as const;
export const AMOUNT = { x: 128, y: 170, width: 352, height: 24 } as const;
export const SAVE = { x: 16, y: 254, width: 464, height: 36 } as const;

const WHOLE = { x: 0, y: -32.5, w: 940 };
const PLUS = { x: 380, y: -6, w: 540 };
const NOTES = { x: 190, y: 18, w: 540 };
const SAVING = { x: 190, y: 89, w: 540 };
const NEAR = { x: 262, y: 2, w: 548 };
const TYPED = typing(NOTE, 4.7, 0.9);
const CLICKS = { plus: 2.3, task: 3.5, todo: 4.55, amount: 6.65, save: 8.1 } as const;
const MADE = CLICKS.save + 0.6;

const RAMP = 0.05;
const cruising = (p: number): number => (p < RAMP ? (p * p) / (2 * RAMP) : p > 1 - RAMP ? 1 - RAMP - (1 - p) ** 2 / (2 * RAMP) : p - RAMP / 2) / (1 - RAMP);

const film = director({
  clicks: Object.values(CLICKS),
  start: { screen: [430, 262] },
  moves: [
    { from: 1.2, to: 2.0, at: { world: [888, 47] }, bend: 0.16 },
    { from: 2.65, to: 3.15, at: { world: [660, 116] }, bend: -0.12 },
    { from: 3.85, to: 4.4, at: { world: [SHEET.x + 220, SHEET.y + TODO.y + 11] }, bend: 0.14 },
    { from: 5.95, to: 6.5, at: { world: [SHEET.x + 462, SHEET.y + AMOUNT.y + 14] }, bend: -0.1 },
    { from: 7.25, to: 7.8, at: { world: [SHEET.x + 248, SHEET.y + SAVE.y + 18] }, bend: 0.1 },
    { from: 8.45, to: 9.15, at: { screen: [420, 262] }, bend: -0.16 },
  ],
  tracks: [
    ...shot(0, 0.1, WHOLE, WHOLE),
    ...shot(1.25, 1.95, WHOLE, PLUS),
    ...shot(3.75, 4.4, PLUS, NOTES),
    ...shot(5.8, 6.45, NOTES, SAVING),
    ...shot(8.3, 9.0, SAVING, NEAR),
    ...shot(LENGTH - 0.3, LENGTH - 0.28, NEAR, WHOLE),
    ...fade("menu", CLICKS.plus + 0.05, CLICKS.task + 0.24, 0.15),
    track("left", 1.25, 1.65, 1, 0),
    track("left", 8.18, 8.34, 0, 1),
    track("list", 3.75, 4.15, 1, 0),
    track("list", 8.18, 8.34, 0, 1),
    track("below", 1.25, 1.65, 1, 0),
    track("find", 5.0, 5.3, 1, 0),
    track("side", 1.25, 1.65, 1, 0),
    track("wake", 5.8, 6.2, 1, 0),
    track("sheet", CLICKS.task + 0.25, CLICKS.task + 0.5, 0, 1),
    track("sheet", CLICKS.save + 0.24, CLICKS.save + 0.42, 1, 0),
    track("row", MADE, MADE + 0.45, 0, 1, spring),
    track("sky", 10.4, 10.8, 0, 1),
    track("day", 10.8, 15.6, 0, 1, cruising),
    track("sky.in", 16.4, 16.55, 0, 1),
    track("sky", 16.55, 16.85, 1, 0),
    track("comment", 17.2, 17.6, 0, 1, spring),
    track("pointer.shown", 1.2, 1.4, 0, 1),
    track("pointer.shown", 8.8, 9.1, 1, 0),
  ],
});

const { value, over } = film;

function onArc(p: number): { x: number; y: number } {
  const q = 1 - p;
  return { x: q * q * SKY.left + 2 * q * p * MIDDLE + p * p * SKY.right, y: q * q * SKY.base + 2 * q * p * (2 * SKY.top - SKY.base) + p * p * SKY.base };
}

function picture(time: number): Parts {
  const out = span(time, LENGTH - 0.55, LENGTH - 0.32);
  const back = span(time, LENGTH - 0.28, LENGTH - 0.02);
  const ended = time > LENGTH - 0.29;
  const open = value("sheet", time);
  const row = value("row", time);
  const day = value("day", time);
  const sky = value("sky", time);
  const hidden = value("sky.in", time);
  const comment = value("comment", time);
  const sun = span(day, 0.6, 1);
  const moonAt = onArc(0.1 + 0.86 * span(day, 0, 0.66));
  const sunAt = onArc(0.06 + 0.58 * sun);
  const hour = Math.min(HOURS.length - 1, Math.floor(day * HOURS.length));
  const note = time < 9 ? TYPED.count(time) : 0;
  const digits = time < 6.9 ? 0 : time < 7.08 ? 1 : 2;
  const woken = time >= 16.5;
  const parts: Parts = {
    ...typedParts("wk.note", NOTE, note, time > 4.6 && time < 5.85),
    "wk.in.hint": { opacity: digits === 0 ? 1 : 0 },
    "wk.add.button": { move: dip(time, CLICKS.plus) },
    "wk.add.hover": { opacity: over(time, HEAD_ADD, 1.9, 2.7) },
    "wk.add.down": { opacity: press(time, CLICKS.plus) },
    ...listParts("wk.menu", value("menu", time)),
    "row.wk.task": { opacity: over(time, { x: MENU.x + 4, y: MENU.y + 40, width: MENU.width - 8, height: 28 }, 2.7, 3.8) },
    scrim: { opacity: open },
    ...windowParts("wk.sheet", SHEET, open),
    "wk.save.hover": { opacity: over(time, { x: SHEET.x + SAVE.x, y: SHEET.y + SAVE.y, width: SAVE.width, height: SAVE.height }, 7.7, 8.4) },
    "wk.save.button": { move: dip(time, CLICKS.save) },
    "wk.save.lit": { opacity: span(time, 7.08, 7.08 + GREY) },
    "wk.list": { opacity: ended ? 1 : woken ? 0 : value("list", time) },
    "wk.side": { opacity: ended ? 1 : value("side", time) },
    "wk.head": { opacity: ended ? 1 : woken ? 0 : value("left", time) },
    "wk.plus": { opacity: ended ? 1 : woken ? 0 : value("list", time) },
    "wk.tabs": { opacity: ended ? 1 : value("left", time) },
    "wk.taskhead": { opacity: ended ? 1 : value("left", time) },
    "wk.task9": { opacity: ended ? 1 : value("left", time) },
    "wk.find": { opacity: ended ? 1 : value("find", time) },
    "wk.wake": { opacity: value("wake", time) },
    "wk.who": { opacity: value("wake", time) },
    "wk.row": { opacity: woken ? 0 : Math.min(1, row), move: at(0, round(8 * (1 - Math.min(1, row)))) },
    "wk.below": { opacity: ended ? 1 : value("below", time), move: at(0, woken ? 0 : round(53 * Math.min(1, soft(row)))) },
    sky: { opacity: sky },
    "sky.in": { opacity: Math.min(span(time, 10.75, 10.95), 1 - hidden) },
    moon: { opacity: 1 - span(day, 0.61, 0.67), move: at(moonAt.x - 20, moonAt.y - 20) },
    sun: { opacity: span(day, 0.6, 0.63), move: at(sunAt.x - 22, sunAt.y - 22, ` rotate(${Math.round(90 * sun)}deg)`) },
    "wk.task": { opacity: woken ? 1 - back : 0 },
    "wk.task.in": { opacity: 1 - out },
    "wk.comment": { opacity: Math.min(1, comment), move: at(0, round(10 * (1 - Math.min(1, comment)))) },
  };
  for (let count = 0; count <= "16".length; count += 1) {
    parts[`wk.in.word${count}`] = { opacity: count === digits ? 1 : 0 };
    parts[`wk.in.bar${count}`] = { opacity: time > 6.7 && time < 7.25 ? 1 : 0 };
  }
  HOURS.forEach((_, index) => (parts[`hour${index}`] = { opacity: index === hour ? 1 : 0 }));
  return parts;
}

export const frameAt = (time: number): Frame => film.frame(time, picture(time));
export const stillFrame = (): Frame => film.still(frameAt(19.2));
