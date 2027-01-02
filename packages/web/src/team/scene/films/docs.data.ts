import { fade, at, director, dip, listParts, LIST_ROW, round, rowBox, shot, span, spring, track, typedParts, typing, zoom, type Frame, type Parts } from "../parts/timeline";
import { busyParts, pop, rise, swap, wipe } from "./paper";

export const LENGTH = 12.9;
const STILL = 9.4;

export const TITLE = "Launch plan";
const TITLE_TYPED = typing(TITLE, 1.35);

export const BARS = [{ y: 170, width: 500 }, { y: 192, width: 462 }, { y: 214, width: 318 }] as const;
export const STEPS = ["Freeze the copy", "Point the domain", "Tell the customers"] as const;
export const BOX = { x: 632, y: 392, width: 276, height: 44 } as const;
const MENU = { x: BOX.x, y: BOX.y - 96, width: 220 } as const;
export const AGENTS = [{ key: "ada", who: "ada", words: "Ada" }, { key: "builder", who: "builder", words: "Builder", press: "row.press" }, { key: "max", who: "max", words: "Max" }] as const;

const CLICKS = { title: 1.1, box: 3.72, builder: 4.86, send: 5.56 } as const;

const TEXT = { x: 0, y: 75, w: 640 };

const film = director({
  clicks: Object.values(CLICKS),
  start: { screen: [430, 262] },
  moves: [
    { from: 0.2, to: 0.94, at: { world: [150, 134] }, bend: 0.14 },
    { from: 1.5, to: 2.2, at: { world: [450, 262] }, bend: -0.12 },
    { from: 2.86, to: 3.56, at: { world: [762, 414] }, bend: -0.14 },
    { from: 4.2, to: 4.72, at: { world: [700, MENU.y + 4 + LIST_ROW * 1.5] }, bend: 0.2 },
    { from: 5.06, to: 5.44, at: { world: [886, 414] }, bend: -0.22 },
    { from: 5.9, to: 6.8, at: { screen: [404, 196] }, bend: 0.12 },
  ],
  tracks: [
    ...shot(0, 0.01, zoom(0.9, 250, 190), zoom(0.9, 250, 190)),
    ...shot(2.85, 3.9, zoom(0.9, 250, 190), zoom(0.92, 690, 340)),
    ...shot(5.66, 6.2, zoom(0.92, 690, 340), { x: 372, y: -2, w: 548 }),
    ...shot(6.86, 7.9, { x: 372, y: -2, w: 548 }, TEXT),

    track("talk.off", 6.86, 7.3, 0, 1),
    track("crumb", 2.3, 2.5, 0, 1),
    track("saved", 1.4, 1.5, 0, 1),
    track("saved", 2.5, 2.7, 1, 0),
    track("meta", 2.1, 2.4, 0, 1),
    track("bar0", 2.1, 2.5, 0, 1),
    track("bar1", 2.28, 2.68, 0, 1),
    track("bar2", 2.46, 2.84, 0, 1),
    track("heading", 2.72, 3.02, 0, 1),

    ...fade("menu", 4.08, 5.1, 0.18),
    track("at", 3.98, 4.0, 0, 1),
    track("at", 5.14, 5.16, 1, 0),
    track("name", 5.14, 5.28, 0, 1),
    track("name", 5.6, 5.72, 1, 0),

    track("thread", 5.66, 6.04, 0, 1, spring),
    ...fade("run", 6.1, 8.7, 0.24),
    track("step0", 7.5, 7.9, 0, 1, spring),
    track("step1", 7.9, 8.3, 0, 1, spring),
    track("step2", 8.3, 8.7, 0, 1, spring),
    track("glow", 9.0, 9.4, 1, 0),
    track("reply", 8.8, 9.15, 0, 1, spring),

    track("pointer.shown", 0.16, 0.4, 0, 1),
    track("pointer.shown", 9.2, 9.45, 1, 0),
  ],
});

const { value, over } = film;

export function frameAt(time: number): Frame {
  const typed = TITLE_TYPED.count(time);
  const sent = time >= CLICKS.send + 0.08;
  const thread = value("thread", time);
  const boxOn = time > CLICKS.box && time < CLICKS.send;
  const atShown = value("at", time);
  const name = value("name", time);
  const blink = Math.floor(time * 2.2) % 2 === 0 ? 1 : 0.15;
  const parts: Parts = {
    "doc.dock": { opacity: span(value("view.w", time), 505, 560) * (1 - value("talk.off", time)) },
    talk: { opacity: 1 - value("talk.off", time) },
    meta: { opacity: value("meta", time) * (1 - value("talk.off", time)) },
    ...typedParts("title", TITLE, typed, time > CLICKS.title && time < 2.7),
    ...swap("crumb", value("crumb", time)),
    ...swap("saved", value("saved", time), 0),
    ...swap("count", span(time, CLICKS.send + 0.1, CLICKS.send + 0.4)),
    heading: rise(value("heading", time)),
    ...listParts("menu", value("menu", time)),
    "row.ada": { opacity: over(time, rowBox(MENU, 0), 4.2, 4.9) },
    "row.builder": { opacity: Math.max(over(time, rowBox(MENU, 1), 4.2, 4.9), time > CLICKS.builder && time < 5.2 ? 1 : 0) },
    "row.max": { opacity: over(time, rowBox(MENU, 2), 4.2, 4.9) },
    "row.press": { move: dip(time, CLICKS.builder) },
    "box.hint": { opacity: atShown > 0 || name > 0 ? 0 : 1 },
    "box.at": { opacity: atShown },
    "box.name": { opacity: name },
    "box.caret": { opacity: boxOn ? blink : 0, move: at(name > 0.5 ? 66 : atShown > 0.5 ? 13 : 0, 0) },
    "send.ready": { opacity: name },
    "send.button": { move: dip(time, CLICKS.send) },
    none: { opacity: sent ? 0 : 1 },
    thread: rise(thread, 60 * (time < 7 ? 1 : 0)),
    run: rise(value("run", time)),
    ...busyParts("busy", time, value("run", time)),
    reply: pop(value("reply", time)),
  };
  BARS.forEach((_, index) => {
    const grown = wipe(value(`bar${index}`, time));
    parts[`bar${index}`] = { ...grown, opacity: grown.opacity! };
  });
  STEPS.forEach((_, index) => {
    const p = value(`step${index}`, time);
    parts[`step${index}`] = { opacity: Math.min(1, p), move: at(round(-10 * (1 - p)), 0) };
    parts[`step${index}.glow`] = { opacity: time < 9.4 ? (time < 9.0 ? 1 : value("glow", time)) : 0 };
  });
  return film.frame(time, parts);
}

export const stillFrame = (): Frame => film.still(frameAt(STILL));
