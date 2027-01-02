import { edgeParts } from "../pageEdges.data";
import { countParts } from "../parts/board";
import { bezier } from "../player";
import { at, director, dip, landing, listParts, round, rowBox, shot, span, spring, track, type Frame, type Parts } from "../parts/timeline";
import { busyParts } from "./paper";

export const TOP = 129;
export const COLUMN_X = [20, 284, 548, 812] as const;
export const BUTTON = { x: 294, y: 140, width: 332, height: 36 } as const;
export const MENU = { x: 284, y: 184, width: 352 } as const;

const WIDE = { x: 0, y: -34, w: 932 };
const ON_LIST = { x: 198, y: 75.5, w: 524 };
const ON_BOARD = { x: 260, y: 58, w: 594 };
const CLICKS = { follow: 2.3, row: 4.1 } as const;
const BOARD = 4.6;
const FALL = 5.15;
const LANDED = 5.7;
const LIFT = 7.4;
const AIR = 0.55;
const AT_REVIEW = LIFT + AIR;
const RESET = AT_REVIEW + 2.8;
export const LENGTH = RESET + 0.9;

const flight = bezier(0.4, 0, 0.2, 1);
const line = rowBox(MENU, 1);

const film = director({
  clicks: Object.values(CLICKS),
  start: { screen: [420, 250] },
  moves: [
    { from: 1.2, to: 2.0, at: { world: [BUTTON.x + 200, BUTTON.y + 20] }, bend: 0.14 },
    { from: 3.05, to: 3.75, at: { world: [line.x + 180, line.y + 14] }, bend: -0.14 },
    { from: 4.5, to: 5.4, at: { screen: [420, 262] }, bend: -0.12 },
  ],
  tracks: [
    ...shot(1.2, 2.0, WIDE, ON_LIST),
    ...shot(CLICKS.row + 0.35, CLICKS.row + 1.05, ON_LIST, ON_BOARD),
    ...shot(RESET + 0.15, RESET + 0.85, ON_BOARD, WIDE),
    track("menu", CLICKS.follow + 0.05, CLICKS.follow + 0.23, 0, 1),
    track("menu", CLICKS.row + 0.25, CLICKS.row + 0.43, 1, 0),
    track("button", CLICKS.row + 0.25, CLICKS.row + 0.45, 1, 0),
    track("button", RESET + 0.35, RESET + 0.65, 0, 1),
    track("board", BOARD, BOARD + 0.3, 0, 1),
    track("board", RESET, RESET + 0.3, 1, 0),
    track("fall", FALL, LANDED, 0, 1, landing),
    track("working", LIFT - 0.3, LIFT - 0.1, 1, 0),
    track("fly", LIFT, AT_REVIEW, 0, 1, flight),
    track("pink", AT_REVIEW, AT_REVIEW + 0.25, 0, 1, spring),
    track("pointer.shown", 1.15, 1.4, 0, 1),
    track("pointer.shown", 4.6, 4.85, 1, 0),
  ],
});

const { value, over, viewAt } = film;

export function frameAt(time: number): Frame {
  const fly = value("fly", time);
  const up = Math.sin(Math.PI * fly);
  const board = value("board", time);
  const pink = value("pink", time);
  const working = time < LIFT - 0.3 ? 1 : value("working", time);
  const parts: Parts = {
    follow: { opacity: time < CLICKS.row + 0.25 ? 1 : value("button", time), move: dip(time, CLICKS.follow) },
    ...edgeParts(viewAt(time), 1),
    nothing: { opacity: time < CLICKS.row + 0.25 ? 1 : value("button", time) },
    "follow.hover": { opacity: over(time, BUTTON, 1.4, 3.0) },
    ...listParts("menu", value("menu", time)),
    "row.task1": { opacity: Math.max(over(time, line, 3.2, CLICKS.row), time > CLICKS.row && time < CLICKS.row + 0.25 ? 1 : 0) },
    "press.task1": { move: dip(time, CLICKS.row) },
    board: { opacity: board },
    card: { move: at(COLUMN_X[1] + (COLUMN_X[2] - COLUMN_X[1]) * fly, TOP - 8 * (1 - value("fall", time)) - 10 * up, ` rotate(${round(2 * up)}deg)`), opacity: span(time, FALL, FALL + 0.2) * board },
    "card.working": { opacity: working },
    pink: { opacity: Math.min(1, pink), move: `scale(${round(pink, 1000)})` },
    ...countParts("doing", time, [0, 1], 0, [[FALL + 0.4, 1], [AT_REVIEW, 0]]),
    ...countParts("review", time, [0, 1], 0, [[AT_REVIEW, 1], [RESET + 0.4, 0]]),
    ...busyParts("busy", time, working),
  };
  return film.frame(time, parts);
}

export const stillFrame = (): Frame => film.still(frameAt(LANDED + 1));
