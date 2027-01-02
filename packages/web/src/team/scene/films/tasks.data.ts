import { newTask, seen, WHOLE } from "../newTask.data";
import { edgeParts } from "../pageEdges.data";
import { countParts } from "../parts/board";
import { at, camera, director, landing, shot, span, spring, track, type Frame, type Parts } from "../parts/timeline";
import { busyParts } from "./paper";

export const TITLE = "Fix the sign-in page";
export const TOP = 129;
export const COLUMN_X = [20, 284, 548, 812] as const;
const ROOM = 99;

const ON_DOING = seen(117, 73, 570);
const ON_REVIEW = seen(381, 73, 570);

const task = newTask(TITLE, "builder");
const FALL = task.create + 0.99;
const LANDED = FALL + 0.5;
const MOVE = LANDED + 1.035;
const AIR = 0.5;
const RESET = MOVE + 2.88;
export const LENGTH = RESET + 0.81;
const BEAT = Math.round(LENGTH * 1.6) / (LENGTH * 1.6);

const film = director({
  clicks: task.clicks,
  start: { screen: [420, 250] },
  moves: task.moves,
  tracks: [
    ...task.tracks,
    ...shot(task.create + 0.27, task.create + 0.99, WHOLE, ON_DOING),
    ...shot(MOVE, MOVE + 0.72, ON_DOING, ON_REVIEW),
    ...shot(RESET + 0.09, RESET + 0.81, ON_REVIEW, WHOLE),
    track("fall", FALL, LANDED, 0, 1, landing),
    track("room", FALL - 0.36, FALL + 0.045, 0, 1, camera),
    track("room", MOVE + 0.45, MOVE + 0.72, 1, 0, camera),
    track("move", MOVE, MOVE + AIR, 0, 1, camera),
    track("shift", MOVE, MOVE + 0.36, 0, 1, camera),
    track("working", MOVE, MOVE + 0.135, 1, 0),
    track("pink", MOVE + AIR, MOVE + AIR + 0.225, 0, 1, spring),
    track("gone", RESET, RESET + 0.225, 0, 1),
    track("shift", RESET + 0.135, RESET + 0.45, 1, 0, camera),
  ],
});

const { value, viewAt } = film;

export function frameAt(time: number): Frame {
  const gone = value("gone", time);
  const move = value("move", time);
  const pink = value("pink", time);
  const view = viewAt(time);
  const shared = task.parts(time, film);
  const clear = 1 - (shared["dim"]?.opacity ?? 0);
  const parts: Parts = {
    ...shared,
    ...edgeParts(view, clear),
    made: {
      move: at(COLUMN_X[1] + (COLUMN_X[2] - COLUMN_X[1]) * move, TOP - 8 * (1 - value("fall", time)) - 10 * Math.sin(Math.PI * move)),
      opacity: span(time, FALL, FALL + 0.18) * (1 - gone),
    },
    "made.working": { opacity: time < MOVE + 0.18 ? value("working", time) || (time < MOVE ? 1 : 0) : 0 },
    "made.pink": { opacity: Math.min(1, pink) * (1 - gone), move: `scale(${Math.round(pink * 1000) / 1000})` },
    "doing.card": { move: at(COLUMN_X[1], TOP + ROOM * value("room", time)) },
    "review.card": { move: at(COLUMN_X[2], TOP + ROOM * value("shift", time)) },
    ...countParts("doing", time, [1, 2], 1, [[FALL + 0.36, 2], [MOVE + 0.27, 1]]),
    ...countParts("review", time, [1, 2], 1, [[MOVE + 0.36, 2], [RESET + 0.27, 1]]),
    ...busyParts("busy0", time * BEAT, 1),
    ...busyParts("busy1", time * BEAT, 1),
  };
  return task.fit(film.frame(time, parts), time);
}

export const stillFrame = (): Frame => film.still(frameAt(MOVE + 2));
