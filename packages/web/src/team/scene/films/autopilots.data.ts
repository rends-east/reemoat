import { GREY, at, director, listParts, dip, round, shot, span, spring, track, typedParts, typing, type Frame, type Parts } from "../parts/timeline";

export const LENGTH = 16.1;
export const NAME = "Morning check";
export const GOAL = "The site answers.";
const NAMED = typing(NAME, 1.15);
const GOALED = typing(GOAL, 2.5);

export const ASSIGNEE = { x: 358, y: 436, width: 420, height: 44 } as const;
export const MENU = { x: 568, y: 472, width: 210, height: 72 } as const;
export const POPOVER = { x: 618, y: 695, width: 160, height: 120 } as const;
export const CREATE = { x: 358, y: 1043, width: 420, height: 36 } as const;
export const DOWN = 13;
export const HOURS = ["07", "08", "09", "10", "11"] as const;
export const MINUTES = ["59", "00", "01"] as const;

const FORM = { x: 298, y: 1, w: 540 };
const BOOK = { x: 298, y: 106, w: 540 };
const TASK = { x: 298, y: 380, w: 540 };
const WHEN = { x: 298, y: 668, w: 540 };
const FOOT = { x: 298, y: 850, w: 540 };
const MADE = { x: 298, y: -10, w: 540 };
const TRIGGERS = { x: 298, y: 298, w: 540 };
const HISTORY = { x: 298, y: 330, w: 540 };
const ITEMS = {
  head: [25, 41], name: [85, 114], runbook: [128, 145], goal: [172, 189], typed: [197, 217], context: [236, 253], steps: [300, 317], one: [327, 344],
  taskh: [409, 426], assignee: [450, 466], mode: [494, 510], title: [538, 554], subs: [582, 598], project: [626, 642],
  whenh: [690, 706], trigger: [731, 747], runs: [775, 791], at: [819, 835], days: [863, 879], tz: [907, 923], next: [951, 967], advanced: [995, 1011], create: [1043, 1079],
  mhead: [17, 57], mtitle: [84, 104], msentence: [115, 135], mrunbook: [169, 286],
  mtriggers: [324, 344], mschedule: [356, 421], madd: [433, 453], mhistory: [486, 506], mfired: [510, 550],
} as const;
const headed = (top: number): boolean => top + 14.4 <= 9.5;
const faded = (top: number): Parts =>
  Object.fromEntries(Object.entries(ITEMS).map(([name, [from, to]]) => [`i.${name}`, { opacity: round(Math.min(headed(top) ? 1 : span(from - top - 14.4, 12, 21), span(top + 267.4 - to, 6, 16))) }]));
const CLICKS = { name: 0.95, goal: 2.35, assignee: 4.3, pick: 4.95, time: 6.35, hour: 7.0, create: 8.55, run: 10.25 } as const;

const film = director({
  clicks: Object.values(CLICKS),
  start: { screen: [432, 262] },
  moves: [
    { from: 0.15, to: 0.8, at: { world: [520, 113] }, bend: 0.16 },
    { from: 1.7, to: 2.2, at: { world: [470, 210] }, bend: -0.14 },
    { from: 3.6, to: 4.15, at: { world: [740, 471] }, bend: 0.14 },
    { from: 4.45, to: 4.85, at: { world: [610, 503] }, bend: -0.1 },
    { from: 5.6, to: 6.2, at: { world: [756, 840] }, bend: 0.14 },
    { from: 6.5, to: 6.9, at: { world: [662, 743] }, bend: -0.1 },
    { from: 7.9, to: 8.4, at: { world: [600, 1074] }, bend: 0.14 },
    { from: 9.5, to: 10.1, at: { world: [664, 46] }, bend: -0.14 },
    { from: 10.4, to: 11.1, at: { screen: [420, 268] }, bend: 0.12 },
  ],
  tracks: [
    ...shot(0, 0.01, FORM, FORM),
    ...shot(1.9, 2.3, FORM, BOOK),
    ...shot(3.5, 4.28, BOOK, TASK),
    ...shot(5.3, 6.2, TASK, WHEN),
    ...shot(7.55, 8.15, WHEN, FOOT),
    ...shot(8.9, 8.91, FOOT, MADE),
    ...shot(10.5, 11.3, MADE, TRIGGERS),
    ...shot(11.9, 12.4, TRIGGERS, HISTORY),
    track("form", 8.9, 8.91, 1, 0),
    track("page", 8.9, 9.25, 0, 1),
    track("menu", 4.4, 4.58, 0, 1),
    track("menu", 5.2, 5.35, 1, 0),
    track("popover", 6.42, 6.62, 0, 1),
    track("popover", 7.72, 7.82, 1, 0),
    track("wheel", 7.05, 7.35, 0, 1),
    track("fired", 12.4, 12.8, 0, 1, spring),
    track("pointer.shown", 0.12, 0.34, 0, 1),
    track("pointer.shown", 2.6, 2.85, 1, 0),
    track("pointer.shown", 3.55, 3.8, 0, 1),
    track("pointer.shown", 9.0, 9.2, 1, 0),
    track("pointer.shown", 9.45, 9.7, 0, 1),
    track("pointer.shown", 10.75, 11.0, 1, 0),
  ],
});

const { value, over } = film;

function picture(time: number): Parts {
  const top = film.viewAt(time).y - DOWN;
  const picked = time > 7.3 ? 1 : 0;
  const popover = value("popover", time);
  const menu = value("menu", time);
  const fired = value("fired", time);
  const changed = { "was": { opacity: 1 - picked }, "now": { opacity: picked } };
  return {
    ...typedParts("name", NAME, NAMED.count(time), time > CLICKS.name && time < 2.3),
    ...typedParts("goal", GOAL, GOALED.count(time), time > CLICKS.goal && time < 3.9),
    "title.same": { opacity: NAMED.count(time) === 0 ? 1 : 0 },
    "title.named": { opacity: NAMED.count(time) === 0 ? 0 : 1 },
    form: { opacity: value("form", time) },
    "name.press": { move: dip(time, CLICKS.name) },
    "goal.press": { move: dip(time, CLICKS.goal) },
    "assignee.press": { move: dip(time, CLICKS.assignee) },
    "who.none": { opacity: time < 5.0 ? 1 : 0 },
    "who.builder": { opacity: time < 5.0 ? 0 : 1 },
    ...listParts("menu", menu),
    "row.pick": { opacity: time > 4.75 && time < 5.05 ? 1 : 0 },
    "pick.press": { move: dip(time, CLICKS.pick) },
    "time.press": { move: dip(time, CLICKS.time) },
    ...listParts("popover", popover),
    "hour.press": { move: dip(time, CLICKS.hour) },
    wheel: { move: at(0, round(30 * value("wheel", time) - 30)) },
    ...faded(top),
    "head.words": { opacity: round(span(time, 0.8, 0.95)) },
    "fade.top": { move: at(0, top + 14.4), opacity: headed(top) ? 0 : 1 },
    "fade.bottom": { move: at(0, top + 249.4) },
    "was.time": changed.was,
    "now.time": changed.now,
    "was.next": changed.was,
    "now.next": changed.now,
    "create.hover": { opacity: over(time, { ...CREATE, y: CREATE.y + DOWN }, 8.2, 8.75) },
    "create.button": { move: dip(time, CLICKS.create) },
    "create.lit": { opacity: span(time, 7.3, 7.3 + GREY) },
    page: { opacity: value("page", time) },
    "run.press": { move: dip(time, CLICKS.run) },
    never: { opacity: 1 - span(fired, 0, 0.5) },
    fired: { opacity: span(fired, 0.3, 1), move: at(0, 6 * (1 - Math.min(1, fired))) },
  };
}

export const frameAt = (time: number): Frame => film.frame(time, picture(time));
export const stillFrame = (): Frame => film.still(frameAt(14));
