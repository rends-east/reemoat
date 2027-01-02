import { GREY, at, director, dip, move, round, soft, span, spring, track, typedParts, typing, type Frame, type Parts } from "../parts/timeline";
import { SIDE } from "../parts/side";
import { appear } from "../team/kit";

export const LENGTH = 11.8;
export const NAME = "Builder";
export const ABOUT = "Builds what you ask for";
const NAMED = typing(NAME, 3.45);
const TOLD = typing(ABOUT, 4.8);

export const OFF = { x: 0, y: -42 } as const;
export const NEXT = { x: 344, y: 289, width: 555, height: 36 } as const;
const VIEW = { x: 324, y: -3.5, w: 595 };
const CLICKS = { claude: 1.3, next: 2.3, name: 3.3, about: 4.65, create: 6.7 } as const;
const onPage = (x: number, y: number): [number, number] => [x + OFF.x, y + OFF.y];

const film = director({
  clicks: Object.values(CLICKS),
  start: { screen: [432, 262] },
  moves: [
    { from: 0.15, to: 1.1, at: { world: onPage(524, 236) }, bend: 0.16 },
    { from: 1.55, to: 2.14, at: { world: onPage(680, 310) }, bend: -0.14 },
    { from: 2.75, to: 3.15, at: { world: onPage(800, 217) }, bend: 0.14 },
    { from: 4.15, to: 4.5, at: { world: onPage(690, 261) }, bend: -0.12 },
    { from: 6.1, to: 6.55, at: { world: onPage(680, 310) }, bend: -0.16 },
    { from: 7.2, to: 8.0, at: { screen: [420, 268] }, bend: 0.12 },
  ],
  tracks: [
    track("view.x", 0, 0.01, VIEW.x, VIEW.x),
    track("view.y", 0, 0.01, VIEW.y, VIEW.y),
    track("view.w", 0, 0.01, VIEW.w, VIEW.w),
    track("one", 2.5, 2.62, 1, 0),
    track("two", 2.6, 2.82, 0, 1),
    track("two", 6.9, 7.05, 1, 0),
    track("three", 7.05, 7.3, 0, 1),
    track("chosen", 1.32, 1.5, 0, 1),
    track("first", 1.4, 1.75, 0.25, 1),
    track("second", 2.52, 2.8, 0, 0.25),
    track("second", 3.5, 3.8, 0.25, 1 / 3),
    track("second", 4.85, 5.35, 1 / 3, 2 / 3),
    track("second", 7.0, 7.5, 2 / 3, 1),
    track("pointer.shown", 0.12, 0.34, 0, 1),
    track("pointer.shown", 7.2, 7.45, 1, 0),
  ],
});

const { value, over } = film;
const SPARKS = [[-42, -10], [-28, -30], [4, -38], [34, -26], [42, 4], [30, 30], [-2, 38], [-36, 22]] as const;

function strip(name: string, share: number): Parts {
  const out = round(300 * (1 - share));
  return { [name]: { move: `translateX(${-out}px)` }, [`${name}.ink`]: { move: `translateX(${out}px)` } };
}

const onStage = (box: { x: number; y: number; width: number; height: number }) => ({ ...box, x: box.x + OFF.x, y: box.y + OFF.y });

function picture(time: number): Parts {
  const chosen = value("chosen", time);
  const named = NAMED.count(time);
  const told = TOLD.count(time);
  const face = spring(span(time, 6.96, 7.56));
  const wiggle = Math.sin(span(time, 7.54, 8.14) * Math.PI * 3) * (1 - span(time, 7.54, 8.14));
  const ripple = span(time, 7.24, 7.9);
  const spark = span(time, 7.2, 7.95);
  const parts: Parts = {
    ...typedParts("name", NAME, named, time > CLICKS.name && time < CLICKS.about),
    ...typedParts("about", ABOUT, told, time > CLICKS.about && time < 6.4),
    one: { opacity: value("one", time) },
    two: { opacity: value("two", time) },
    three: { opacity: value("three", time) },
    "claude.hover": { opacity: over(time, onStage({ x: 336, y: 210, width: 571, height: 45 }), 0.6, 1.5) },
    "claude.dot": { opacity: chosen, move: `scale(${round(spring(chosen), 1000)})` },
    "next.hover": { opacity: over(time, onStage(NEXT), 1.8, 2.4) },
    "next.button": { move: dip(time, CLICKS.next) },
    ...strip("fill.first", value("first", time)),
    ...strip("fill.second", value("second", time)),
    "name.placeholder": { opacity: named === 0 ? 1 : 0 },
    "about.placeholder": { opacity: told === 0 ? 1 : 0 },
    "create.hover": { opacity: over(time, onStage(NEXT), 6.2, 6.8) },
    "create.button": { move: dip(time, CLICKS.create) },
    "create.lit": { opacity: span(time, TOLD.end, TOLD.end + GREY) },
    alive: { move: `scale(${round(0.3 + 0.7 * face, 1000)}) rotate(${round(wiggle * 12)}deg)` },
    "alive.ripple": { opacity: ripple > 0 && ripple < 1 ? 0.6 * (1 - ripple) : 0, move: `scale(${round(1 + 0.8 * soft(ripple), 1000)})` },
    "ready.words": appear(time, 7.24),
    "ready.group": appear(time, 7.49),
    "side.made": { opacity: soft(span(time, 8.0, 8.28)) },
    "side.rest": { move: at(0, round(SIDE.step * soft(span(time, 8.0, 8.28)))) },
  };
  SPARKS.forEach(([x, y], index) => {
    const out = move(spark);
    parts[`spark${index}`] = { opacity: spark > 0 && spark < 1 ? 1 - spark : 0, move: at(x * out, y * out) };
  });
  return parts;
}

export const SPARK_COUNT = SPARKS.length;
export const frameAt = (time: number): Frame => film.frame(time, picture(time));
export const stillFrame = (): Frame => film.still(frameAt(8.8));
