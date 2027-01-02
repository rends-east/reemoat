import { GREY, at, director, dip, shot, span, spring, track, typedParts, typing, listParts, type Frame, type Parts } from "../parts/timeline";

export const LENGTH = 13.05;
export const NAME = "Tracker";
const TYPED = typing(NAME, 1.35);

export const ADD = { x: 358, y: 200, width: 420, height: 36 } as const;
export const CHOOSE = { x: 702, y: 142, width: 76, height: 28 } as const;
export const GIVE = { x: 398, y: 226, width: 380, height: 28 } as const;
export const PICK = { x: 606, y: 174, width: 172, height: 36 } as const;

const FORM = { x: 298, y: 1.6, w: 540 };
const AGENT = { x: 260, y: 3.6, w: 540 };
const CLICKS = { name: 1.15, add: 2.75, choose: 6.3, pick: 7.35, give: 8.65 } as const;

const film = director({
  clicks: Object.values(CLICKS),
  start: { screen: [432, 262] },
  moves: [
    { from: 0.15, to: 0.98, at: { world: [752, 100] }, bend: 0.18 },
    { from: 1.95, to: 2.55, at: { world: [590, 218] }, bend: -0.16 },
    { from: 3.2, to: 3.9, at: { screen: [420, 268] }, bend: -0.14 },
    { from: 5.4, to: 6.15, at: { world: [748, 156] }, bend: 0.18 },
    { from: 6.65, to: 7.2, at: { world: [670, 192] }, bend: -0.12 },
    { from: 7.9, to: 8.5, at: { world: [416, 240] }, bend: 0.14 },
    { from: 9.0, to: 9.6, at: { screen: [420, 268] }, bend: -0.14 },
  ],
  tracks: [
    ...shot(0, 0.01, FORM, FORM),
    ...shot(4.8, 5.5, FORM, AGENT),
    track("form", 2.98, 3.18, 1, 0),
    track("page", 3.17, 3.47, 0, 1),
    track("page", 4.85, 5.1, 1, 0),
    track("agent", 5.05, 5.35, 0, 1),
    track("menu", 6.55, 6.73, 0, 1),
    track("menu", 7.6, 7.78, 1, 0),
    track("asked", 7.65, 7.9, 0, 1),
    track("asked", 8.95, 9.15, 1, 0),
    track("given", 9.1, 9.45, 0, 1, spring),
    track("pointer.shown", 0.12, 0.34, 0, 1),
    track("pointer.shown", 3.5, 3.75, 1, 0),
    track("pointer.shown", 5.35, 5.6, 0, 1),
    track("pointer.shown", 9.4, 9.65, 1, 0),
  ],
});

const { value, over } = film;

function picture(time: number): Parts {
  const given = value("given", time);
  const asked = value("asked", time);
  const menu = value("menu", time);
  return {
    ...typedParts("app", NAME, TYPED.count(time), time > CLICKS.name && time < 2.3),
    form: { opacity: time < 2.98 ? 1 : value("form", time) },
    "name.asked": { opacity: TYPED.count(time) === 0 ? 1 : 0 },
    "add.hover": { opacity: over(time, ADD, 2.1, 2.86) },
    "add.button": { move: dip(time, CLICKS.add) },
    "add.lit": { opacity: span(time, TYPED.end, TYPED.end + GREY) },
    page: { opacity: value("page", time) },
    agent: { opacity: value("agent", time) },
    "choose.press": { move: dip(time, CLICKS.choose) },
    ...listParts("menu", menu),
    "row.pick": { opacity: time > 7.1 && time < 7.65 ? 1 : 0 },
    "pick.press": { move: dip(time, CLICKS.pick) },
    asked: { opacity: asked },
    "give.hover": { opacity: time > 8.4 && time < 8.95 ? 1 : 0 },
    "give.press": { move: dip(time, CLICKS.give) },
    given: { opacity: span(given, 0, 0.6) },
    choose: { move: at(0, 50 * Math.min(1, given)) },
  };
}

export const frameAt = (time: number): Frame => film.frame(time, picture(time));
export const stillFrame = (): Frame => film.still(frameAt(9.9));
