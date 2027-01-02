import { GREY, fade, at, director, dip, press, round, shot, SEEN, SLIDE, sliding, span, soft, track, typing, HEAD_ADD, listParts, type Frame, type Parts } from "../parts/timeline";
import { shown } from "../team/kit";

export const LENGTH = 15.8;
export const TITLE = "Launch crew";
export const MENU = { x: 722, y: 66, width: 184, height: 64 } as const;
export const LEADERS = { x: 576, y: 294, width: 204 } as const;
export const SPARES = { x: 420, y: 314, width: 224 } as const;
export const CREATE = { x: 280, y: 412, width: 500, height: 36 } as const;
const SCROLLED = 150;

const WHOLE = { x: 0, y: -32.5, w: 940 };
const PLUS = { x: 380, y: -6, w: 540 };
const NAME = { x: 256, y: -6, w: 540 };
const ROWS = { x: 256, y: 212, w: 540 };
const CREW = { x: 256, y: 45, w: 544 };
const LOW = { x: 250, y: 125, w: 600 };

const TYPED = typing(TITLE, 4.5);
const CLICKS = { plus: 2.4, item: 3.4, leader: 6.6, ada: 7.5, add: 8.4, builder: 9.2, max: 9.7, create: 10.7 } as const;
const CREATED = CLICKS.create + SEEN;
const ARRIVE = { builder: 11.9, max: 12.5 } as const;

const film = director({
  clicks: Object.values(CLICKS),
  start: { screen: [430, 262] },
  moves: [
    { from: 1.4, to: 2.15, at: { world: [888, 48] }, bend: 0.16 },
    { from: 2.65, to: 3.15, at: { world: [780, 82] }, bend: -0.12 },
    { from: 5.95, to: 6.4, at: { world: [730, 279] }, bend: 0.14 },
    { from: 6.9, to: 7.3, at: { world: [650, 342] }, bend: -0.12 },
    { from: 7.75, to: 8.2, at: { world: [330, 332] }, bend: 0.14 },
    { from: 8.65, to: 9.0, at: { world: [500, 382] }, bend: -0.1 },
    { from: 9.4, to: 9.6, at: { world: [500, 430] }, bend: -0.1 },
    { from: 10.0, to: 10.5, at: { world: [640, 430] }, bend: 0.12 },
    { from: 11.0, to: 11.7, at: { screen: [470, 262] }, bend: -0.16 },
  ],
  tracks: [
    ...shot(0, 0.1, WHOLE, WHOLE),
    ...shot(1.25, 1.95, WHOLE, PLUS),
    ...shot(3.65, 4.35, PLUS, NAME),
    ...shot(5.35, 6.0, NAME, ROWS),
    ...shot(10.9, 11.5, ROWS, CREW),
    ...shot(11.75, 12.4, CREW, LOW),
    ...shot(LENGTH - 0.31, LENGTH - 0.29, LOW, WHOLE),
    track("top", 5.35, 5.75, 1, 0),
    track("members", 5.45, 5.95, 0, 1),
    track("list", 1.25, 1.65, 1, 0),
    track("scroll", 9.98, 10.5, 0, 1),
    track("crew", 11.25, 11.65, 1, 0),
    track("new", CLICKS.item + SEEN, CLICKS.item + SEEN + SLIDE, 0, 1, sliding),
    track("page", CREATED, CREATED + SLIDE, 0, 1, sliding),
    ...fade("menu", CLICKS.plus + 0.05, CLICKS.item + 0.24, 0.15),
    ...fade("leaders", CLICKS.leader + 0.05, CLICKS.ada + 0.24, 0.15),
    ...fade("spares", CLICKS.add + 0.05, 10.05, 0.15),
    track("pointer.shown", 1.4, 1.6, 0, 1),
    track("pointer.shown", 11.4, 11.7, 1, 0),
  ],
});

const { value, over } = film;

function picture(time: number): Parts {
  const out = span(time, LENGTH - 0.55, LENGTH - 0.32);
  const back = span(time, LENGTH - 0.28, LENGTH - 0.02);
  const ended = time > LENGTH - 0.29;
  const typed = time > 4.3 ? TYPED.count(time) : 0;
  const page = value("page", time);
  const fresh = value("new", time);
  const led = soft(span(time, CLICKS.ada + 0.05, CLICKS.ada + 0.25));
  const builder = span(time, CLICKS.builder, CLICKS.builder + 0.2);
  const max = span(time, CLICKS.max, CLICKS.max + 0.2);
  const crew = value("crew", time);
  const parts: Parts = {
    "sq.name.hint": { opacity: typed === 0 ? 1 : 0 },
    "sq.add.button": { move: dip(time, CLICKS.plus) },
    "sq.add.hover": { opacity: over(time, HEAD_ADD, 1.9, 2.8) },
    "sq.add.down": { opacity: press(time, CLICKS.plus) },
    "sq.list": { opacity: ended || time < CLICKS.item + SEEN + SLIDE ? 1 : 0 },
    "sq.list.left": { opacity: ended ? 1 : value("list", time) },
    ...listParts("sq.menu", value("menu", time)),
    "row.sq.new": { opacity: over(time, { x: MENU.x + 4, y: MENU.y + 4, width: MENU.width - 8, height: 28 }, 2.7, 3.7) },
    "sq.new": { opacity: time > CLICKS.item + SEEN && page < 1 ? 1 : 0, move: at(round(672 * (1 - fresh)), 0) },
    "sq.new.top": { opacity: value("top", time) },
    "sq.new.members": { opacity: time < 3 || time > 5.4 ? value("members", time) : 0 },
    "sq.pick.press": { opacity: 1 - led },
    "sq.led": { opacity: led },
    ...listParts("sq.leaders", value("leaders", time)),
    "row.sq.ada": { opacity: over(time, { x: LEADERS.x + 4, y: LEADERS.y + 34, width: LEADERS.width - 8, height: 28 }, 7.0, 7.7) },
    ...listParts("sq.spares", value("spares", time)),
    "row.sq.builder": { opacity: over(time, { x: SPARES.x + 4, y: SPARES.y + 54, width: SPARES.width - 8, height: 28 }, 8.75, 9.35) },
    "row.sq.max": { opacity: over(time, { x: SPARES.x + 4, y: SPARES.y + 102, width: SPARES.width - 8, height: 28 }, 9.4, 10.0) },
    "sq.tick.builder": { opacity: builder },
    "sq.tick.max": { opacity: max },
    "sq.m.builder": { opacity: builder, move: at(0, 6 * (1 - builder)) },
    "sq.m.max": { opacity: max, move: at(0, 6 * (1 - max)) },
    "sq.addrow.press": { move: at(0, round(44 * (soft(builder) + soft(max)))) },
    "sq.scroll": { move: at(0, round(-SCROLLED * value("scroll", time))) },
    "sq.above": { opacity: 1 - span(value("scroll", time), 0, 0.4) },
    "sq.create.hover": { opacity: over(time, CREATE, 10.1, 11.1) },
    "sq.create.button": { move: dip(time, CLICKS.create) },
    "sq.create.lit": { opacity: span(time, CLICKS.max + 0.2, CLICKS.max + 0.2 + GREY) },
    "sq.page": { opacity: time > CREATED ? 1 - back : 0, move: at(round(672 * (1 - page)), 0) },
    "sq.page.in": { opacity: 1 - out },
    "sq.page.top": { opacity: crew },
    "sq.after": { move: at(0, round(85 * (soft(span(time, ARRIVE.builder, ARRIVE.builder + 0.28)) + soft(span(time, ARRIVE.max, ARRIVE.max + 0.28))))) },
    "sq.page.props": { opacity: crew },
  };
  (["builder", "max"] as const).forEach((who) => {
    const from = ARRIVE[who];
    parts[`sq.row.${who}`] = { ...shown(time, from), move: at(0, round(8 * (1 - soft(span(time, from, from + 0.28))))) };
    parts[`sq.line.${who}`] = { dash: round(1 - soft(span(time, from - 0.1, from + 0.3)), 10000), opacity: time > from - 0.1 ? 1 : 0 };
  });
  for (let count = 0; count <= TITLE.length; count += 1) {
    parts[`sq.name.word${count}`] = { opacity: count === typed ? 1 : 0 };
    parts[`sq.name.bar${count}`] = { opacity: time > 4.4 && time < 5.3 ? 1 : 0 };
  }
  parts["sq.count1"] = { opacity: time < ARRIVE.builder ? 1 : 0 };
  parts["sq.count2"] = { opacity: time >= ARRIVE.builder && time < ARRIVE.max ? 1 : 0 };
  parts["sq.count3"] = { opacity: time >= ARRIVE.max ? 1 : 0 };
  return parts;
}

export const frameAt = (time: number): Frame => film.frame(time, picture(time));
export const stillFrame = (): Frame => film.still(frameAt(14));
