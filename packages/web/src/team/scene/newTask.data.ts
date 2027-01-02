import { actParts, at, dip, flash, HEAD_ADD, round, shot, span, STAGE, GREY, TOP, track, typedParts, typing, type Director, type Frame, type Move, type Parts, type View } from "./parts/timeline";

export type Assignee = "me" | "builder";

export const WIN = { x: 100, y: 60, width: 720, height: 360 } as const;
export const MENU = { x: WIN.x + 86, y: WIN.y + 83, width: 192, height: 182 } as const;

const VALUE = { x: WIN.x + 78, y: WIN.y + 269, width: 101, height: 32 } as const;
const CREATE = { x: WIN.x + 16, y: WIN.y + 308, width: 688, height: 36 } as const;
const ROW_TOP: Record<Assignee, number> = { me: 93, builder: 154 };

export const seen = (x: number, top: number, w: number): View => ({ x, y: top - (w * 12.27) / 460, w });
export const WHOLE = seen(0, TOP, 932);
const ON_TITLE = seen(WIN.x, WIN.y - 16, 506);
const ON_CHIPS = seen(WIN.x, WIN.y + 70, 506);
const PEN = 2.1;
const RING = (32 * STAGE.width) / WHOLE.w / 52;

export function newTask(title: string, pick: Assignee | null) {
  const pen = PEN;
  const typed = typing(title, pen + 1.9, 0.8);
  const who = typed.end + 1.125;
  const row = who + 1.15;
  const pull = pick === null ? typed.end + 1.4 : row + 0.75;
  const create = pull + 1.15;
  const line = { x: MENU.x + 4, y: MENU.y + ROW_TOP[pick ?? "builder"], width: 184, height: 24 };
  const moves: Move[] = [
    { from: pen - 0.9, to: pen - 0.25, at: { world: [HEAD_ADD.x + 16, HEAD_ADD.y + 16] }, bend: 0.16 },
    { from: pen + 0.45, to: pen + 1.15, at: { world: [WIN.x + 300, WIN.y + 130] }, bend: 0.1 },
    ...(pick === null
      ? []
      : [
          { from: typed.end + 0.315, to: who - 0.2, at: { world: [VALUE.x + 55, VALUE.y + 8] as const }, bend: 0.14 },
          { from: who + 0.45, to: row - 0.2, at: { world: [line.x + 70, line.y + 3] as const }, bend: -0.16 },
        ]),
    { from: pull, to: create - 0.22, at: { world: [CREATE.x + 404, CREATE.y + 18] }, bend: -0.1 },
    { from: create + 0.36, to: create + 1.17, at: { screen: [420, 262] }, bend: -0.12 },
  ];
  const ready = pick === null ? typed.end : row + 0.38;
  const clicks = pick === null ? [pen, create] : [pen, who, row, create];
  const tracks = [
    track("sheet.open", pen + 0.1, pen + 0.35, 0, 1),
    track("sheet.gone", create + 0.225, create + 0.39, 0, 1),
    ...(pick === null ? [] : [track("chosen", row + 0.22, row + 0.38, 0, 1)]),
    ...shot(pen + 0.75, pen + 1.57, WHOLE, ON_TITLE),
    ...shot(typed.end + 0.27, typed.end + 0.9, ON_TITLE, ON_CHIPS),
    ...shot(pull, pull + 0.81, ON_CHIPS, WHOLE),
    track("pointer.shown", 1.15, 1.4, 0, 1),
    track("pointer.shown", create + 0.45, create + 0.675, 1, 0),
  ];
  const parts = (time: number, { value, over }: Director): Parts => {
    const open = value("sheet.open", time);
    const gone = value("sheet.gone", time);
    const shown = open * (1 - gone);
    const moved = at(WIN.x + WIN.width * 0.01 * gone, WIN.y + 8 * (1 - open) + WIN.height * 0.01 * gone, ` scale(${round(1 - 0.02 * gone, 10000)})`);
    const out: Parts = {
      ...actParts("pen", time, pen, over(time, HEAD_ADD, 0, pen + 0.1)),
      ...typedParts("title", title, typed.count(time), time > pen + 1.5 && time < typed.end + 0.5),
      dim: { opacity: shown },
      sheet: { move: moved, opacity: open > 0 && gone < 0.8 ? 1 : 0 },
      "sheet.body": { opacity: open * (1 - span(gone, 0, 0.6)) },
      "sheet.shade": { move: moved, opacity: shown },
      "create.hover": { opacity: over(time, CREATE, create - 0.7, create + 0.4) },
      "create.button": { move: dip(time, create) },
      "create.lit": { opacity: round(span(time, ready, ready + GREY)) },
    };
    if (pick === null) return out;
    const chosen = value("chosen", time);
    return {
      ...out,
      "who.hover": { opacity: over(time, VALUE, who - 0.5, who + 0.2) },
      "who.nobody": { opacity: 1 - span(chosen, 0, 0.5) },
      "who.chosen": { opacity: span(chosen, 0.5, 1) },
      menu: { opacity: flash(time, who + 0.05, row + 0.3) },
      [`row.${pick}`]: { opacity: Math.max(over(time, line, who + 0.3, row + 0.1), time > row && time < row + 0.3 ? 1 : 0) },
      ...(pick === "builder" && {
        "create.plain": { opacity: 1 - span(chosen, 0, 0.7) },
        "create.start": { opacity: span(chosen, 0.3, 1) },
        "off.plain": { opacity: 1 - span(chosen, 0, 0.7) },
        "off.start": { opacity: span(chosen, 0.3, 1) },
      }),
    };
  };
  const fit = (frame: Frame, time: number): Frame => {
    if (time < pen || time >= (clicks[1] ?? create)) return frame;
    return { ...frame, ring: { ...frame.ring, size: (RING * (0.04 + 0.96 * frame.ring.size) - 0.04) / 0.96 } };
  };
  return { pen, create, typed, clicks, moves, tracks, parts, fit };
}
