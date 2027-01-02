import { newTask, WHOLE, type Assignee } from "../newTask.data";
import { edgeParts } from "../pageEdges.data";
import { countParts } from "../parts/board";
import { at, director, landing, shot, span, track, type Frame, type Parts } from "../parts/timeline";
import { busyParts } from "./paper";

export type Tab = "assigned" | "created" | "involved" | "any";

export const TITLE = "Fix the sign-in page";
export const TOP = 189;
export const COLUMN_X = [20, 284, 548, 812] as const;

export interface Story {
  tab: Tab;
  pick: Assignee | null;
  column: 0 | 1;
  held: { who: Assignee | "ada"; working: boolean };
}

export const STORIES: Record<Tab, Story> = {
  assigned: { tab: "assigned", pick: "me", column: 0, held: { who: "me", working: false } },
  created: { tab: "created", pick: null, column: 0, held: { who: "ada", working: true } },
  involved: { tab: "involved", pick: "builder", column: 1, held: { who: "ada", working: false } },
  any: { tab: "any", pick: "me", column: 0, held: { who: "builder", working: true } },
};

const ON_CARD = { x: -4, y: 66, w: 560 };

export function mineTimes(story: Story): { length: number; frameAt(time: number): Frame; stillFrame(): Frame } {
  const task = newTask(TITLE, story.pick);
  const fall = task.create + 0.95;
  const landed = fall + 0.5;
  const reset = landed + 2.7;
  const length = reset + 0.81;
  const beat = Math.round(length * 1.6) / (length * 1.6);
  const held = story.column === 0 ? 1 : 0;
  const film = director({
    clicks: task.clicks,
    start: { screen: [420, 250] },
    moves: task.moves,
    tracks: [
      ...task.tracks,
      ...shot(task.create + 0.27, task.create + 0.99, WHOLE, ON_CARD),
      ...shot(reset + 0.135, reset + 0.81, ON_CARD, WHOLE),
      track("fall", fall, landed, 0, 1, landing),
      track("gone", reset, reset + 0.225, 0, 1),
    ],
  });
  const { value, viewAt } = film;
  const frameAt = (time: number): Frame => {
    const counts = (column: number): Parts => {
      const name = column === 0 ? "todo" : "doing";
      return countParts(name, time, [0, 1], held === column ? 1 : 0, story.column === column ? [[fall + 0.36, 1], [reset + 0.27, 0]] : []);
    };
    const shared = task.parts(time, film);
    const parts: Parts = {
      ...shared,
      ...edgeParts(viewAt(time), 1 - (shared["dim"]?.opacity ?? 0)),
      held: { move: at(COLUMN_X[held], TOP) },
      made: { move: at(COLUMN_X[story.column], TOP - 8 * (1 - value("fall", time))), opacity: span(time, fall, fall + 0.18) * (1 - value("gone", time)) },
      ...counts(0),
      ...counts(1),
      ...busyParts("busy0", time * beat, 1),
      ...busyParts("busy1", time * beat, 1),
    };
    return task.fit(film.frame(time, parts), time);
  };
  return { length, frameAt, stillFrame: () => film.still(frameAt(landed + 1)) };
}
