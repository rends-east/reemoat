import { GREY, at, director, dip, shot, span, spring, track, typedParts, typing, listParts, type Frame, type Parts } from "../parts/timeline";

export const LENGTH = 12.6;
export const TEXT = "List what changed, newest first.";
const TYPED = typing(TEXT, 1.35);

export const CREATE = { x: 358, y: 404, width: 420, height: 36 } as const;
export const CHOOSE = { x: 702, y: 160, width: 76, height: 40 } as const;
export const PICK = { x: 606, y: 204, width: 172, height: 36 } as const;

const view = (x: number, top: number): { x: number; y: number; w: number } => ({ x, y: top - 14.4, w: 540 });
const FORM = view(298, 70);
const FOOT = view(298, 215);
const DONE = view(298, 22);
const AGENT = view(260, 18);

const CLICKS = { text: 1.15, create: 3.95, choose: 7.0, pick: 8.0 } as const;

const film = director({
  clicks: Object.values(CLICKS),
  start: { screen: [432, 262] },
  moves: [
    { from: 0.15, to: 0.98, at: { world: [560, 250] }, bend: 0.16 },
    { from: 2.9, to: 3.8, at: { world: [600, 422] }, bend: -0.18 },
    { from: 4.4, to: 5.0, at: { screen: [420, 268] }, bend: -0.14 },
    { from: 6.1, to: 6.85, at: { world: [748, 180] }, bend: 0.18 },
    { from: 7.3, to: 7.9, at: { world: [670, 222] }, bend: -0.12 },
    { from: 8.4, to: 9.0, at: { screen: [420, 268] }, bend: -0.14 },
  ],
  tracks: [
    ...shot(0, 0.01, FORM, FORM),
    ...shot(3.1, 3.75, FORM, FOOT),
    ...shot(4.25, 4.95, FOOT, DONE),
    ...shot(5.6, 6.3, DONE, AGENT),
    track("form", 4.2, 4.5, 1, 0),
    track("page", 4.4, 4.7, 0, 1),
    track("page", 5.75, 6.0, 1, 0),
    track("agent", 5.9, 6.2, 0, 1),
    track("menu", 7.22, 7.4, 0, 1),
    track("menu", 8.28, 8.46, 1, 0),
    track("given", 8.32, 8.67, 0, 1, spring),
    track("pointer.shown", 0.12, 0.34, 0, 1),
    track("pointer.shown", 4.7, 4.95, 1, 0),
    track("pointer.shown", 6.05, 6.3, 0, 1),
    track("pointer.shown", 8.9, 9.15, 1, 0),
  ],
});

const { value, over } = film;

function picture(time: number): Parts {
  const given = value("given", time);
  return {
    ...typedParts("text", TEXT, TYPED.count(time), time > CLICKS.text && time < 3.6),
    form: { opacity: value("form", time) || (time < 4.2 ? 1 : 0) },
    "create.hover": { opacity: over(time, CREATE, 3.4, 4.1) },
    "create.button": { move: dip(time, CLICKS.create) },
    "create.lit": { opacity: span(time, TYPED.end, TYPED.end + GREY) },
    page: { opacity: value("page", time) },
    agent: { opacity: value("agent", time) },
    "choose.press": { move: dip(time, CLICKS.choose) },
    ...listParts("menu", value("menu", time)),
    "row.pick": { opacity: time > 7.75 && time < 8.3 ? 1 : 0 },
    "pick.press": { move: dip(time, CLICKS.pick) },
    given: { opacity: span(given, 0, 0.6) },
    choose: { move: at(0, 64 * Math.min(1, given)) },
    "side.count.before": { opacity: 1 - span(time, 4.4, 4.6) },
    "side.count.after": { opacity: span(time, 4.4, 4.6) },
  };
}

export const frameAt = (time: number): Frame => film.frame(time, picture(time));
export const stillFrame = (): Frame => film.still(frameAt(9.5));
