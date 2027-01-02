import { newTask, WHOLE } from "../newTask.data";
import { edgeParts } from "../pageEdges.data";
import { CARD, countParts } from "../parts/board";
import { at, camera, director, landing, shot, span, track, type Frame, type Parts } from "../parts/timeline";
import { busyParts } from "./paper";

export const TITLE = "Fix the sign-in page";
export const TOP = 129;
export const COLUMN_X = [20, 284, 548, 812] as const;
const ROOM = CARD.height + 8;

const ON_CARD = { x: 260, y: 58, w: 594 };
const task = newTask(TITLE, "builder");
const FALL = task.create + 0.95;
const LANDED = FALL + 0.5;
const RESET = LANDED + 2.7;
export const LENGTH = RESET + 0.81;
const BEAT = Math.round(LENGTH * 1.6) / (LENGTH * 1.6);

const film = director({
  clicks: task.clicks,
  start: { screen: [420, 250] },
  moves: task.moves,
  tracks: [
    ...task.tracks,
    ...shot(task.create + 0.27, task.create + 0.99, WHOLE, ON_CARD),
    ...shot(RESET + 0.135, RESET + 0.81, ON_CARD, WHOLE),
    track("room", FALL - 0.09, FALL + 0.315, 0, 1, camera),
    track("fall", FALL, LANDED, 0, 1, landing),
    track("gone", RESET, RESET + 0.225, 0, 1),
    track("room", RESET + 0.09, RESET + 0.45, 1, 0),
  ],
});

const { value, viewAt } = film;

export function frameAt(time: number): Frame {
  const room = value("room", time);
  const gone = value("gone", time);
  const drop = (name: string, from: number) => ({ move: at(COLUMN_X[1], TOP - 8 * (1 - value(name, time))), opacity: span(time, from, from + 0.18) * (1 - gone) });
  const shared = task.parts(time, film);
  const parts: Parts = {
    ...shared,
    ...edgeParts(viewAt(time), 1 - (shared["dim"]?.opacity ?? 0)),
    held: { move: at(COLUMN_X[1], TOP + ROOM * room) },
    made: drop("fall", FALL),
    ...countParts("doing", time, [1, 2], 1, [[FALL + 0.36, 2], [RESET + 0.27, 1]]),
    ...busyParts("busy0", time * BEAT, 1),
    ...busyParts("busy1", time * BEAT, 1),
  };
  return task.fit(film.frame(time, parts), time);
}

export const stillFrame = (): Frame => film.still(frameAt(LANDED + 1));
