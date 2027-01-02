import { GREY, at, director, dip, press, round, shot, SEEN, SLIDE, sliding, span, track, typedParts, typing, windowParts, HEAD_ADD, type Frame, type Parts } from "../parts/timeline";

export const LENGTH = 9.2;
export const NAME = "Website";
export const SHEET = { x: 250, y: 120, width: 420, height: 228 } as const;
export const CREATE = { x: 16, y: 174, width: 388, height: 36 } as const;

const WHOLE = { x: 0, y: -32.5, w: 940 };
const PLUS = { x: 380, y: -6, w: 540 };
const FORM = { x: 190, y: 98, w: 540 };
const PAGE = { x: 258, y: 2, w: 540 };

const TYPED = typing(NAME, 3.4);
const CLICKS = { plus: 2.3, create: 5.0 } as const;
const OPEN = CLICKS.plus + 0.25;
const CLOSE = CLICKS.create + 0.24;
const GO = CLICKS.create + SEEN + 0.15;

const film = director({
  clicks: Object.values(CLICKS),
  start: { screen: [430, 262] },
  moves: [
    { from: 1.2, to: 2.0, at: { world: [888, 47] }, bend: 0.16 },
    { from: 4.2, to: 4.75, at: { world: [SHEET.x + CREATE.x + 260, SHEET.y + CREATE.y + 18] }, bend: -0.14 },
    { from: 5.5, to: 6.2, at: { screen: [420, 262] }, bend: 0.14 },
  ],
  tracks: [
    ...shot(0, 0.1, WHOLE, WHOLE),
    ...shot(1.25, 1.95, WHOLE, PLUS),
    ...shot(2.55, 3.25, PLUS, FORM),
    ...shot(5.25, 5.95, FORM, PAGE),
    ...shot(LENGTH - 0.31, LENGTH - 0.29, PAGE, WHOLE),
    track("left", 1.25, 1.65, 1, 0),
    track("list", 2.65, 2.95, 1, 0),
    track("list", 5.05, 5.22, 0, 1),
    track("left", 5.05, 5.22, 0, 1),
    track("sheet", OPEN, OPEN + 0.25, 0, 1),
    track("sheet", CLOSE, CLOSE + 0.18, 1, 0),
    track("page", GO, GO + SLIDE, 0, 1, sliding),
    track("pointer.shown", 1.2, 1.4, 0, 1),
    track("pointer.shown", 5.9, 6.2, 1, 0),
  ],
});

const { value, over } = film;

function picture(time: number): Parts {
  const out = span(time, LENGTH - 0.55, LENGTH - 0.32);
  const back = span(time, LENGTH - 0.28, LENGTH - 0.02);
  const ended = time > LENGTH - 0.29;
  const open = value("sheet", time);
  const page = value("page", time);
  const gone = time > GO + SLIDE && !ended;
  const typed = time > 3.2 && time < 6 ? TYPED.count(time) : 0;
  return {
    ...typedParts("pj.name", NAME, typed, time > 3.3 && time < 4.4),
    "pj.add.button": { move: dip(time, CLICKS.plus) },
    "pj.add.hover": { opacity: over(time, HEAD_ADD, 1.9, 2.5) },
    "pj.add.down": { opacity: press(time, CLICKS.plus) },
    scrim: { opacity: open },
    ...windowParts("pj.sheet", SHEET, open),
    "pj.create.hover": { opacity: over(time, { x: SHEET.x + CREATE.x, y: SHEET.y + CREATE.y, width: CREATE.width, height: CREATE.height }, 4.5, 5.3) },
    "pj.create.button": { move: dip(time, CLICKS.create) },
    "pj.create.lit": { opacity: span(time, TYPED.end, TYPED.end + GREY) },
    "pj.side": { opacity: ended ? 1 : time < 2 ? span(1.65 - time, 0, 0.4) : 0 },
    "pj.left": { opacity: ended ? 1 : gone ? 0 : value("left", time) },
    "pj.list": { opacity: ended ? 1 : gone ? 0 : value("list", time) },
    page: { opacity: time > GO ? 1 - back : 0, move: at(round(672 * (1 - page)), 0) },
    "page.in": { opacity: 1 - out },
  };
}

export const frameAt = (time: number): Frame => film.frame(time, picture(time));
export const stillFrame = (): Frame => film.still(frameAt(7.5));
