import { actParts, at, director, dip, shot, span, spring, track, typedParts, typing, SEEN, listParts, type Frame, type Parts } from "../parts/timeline";
import { busyParts, pop, rise } from "./paper";

export const LENGTH = 16.5;
const STILL = 14;

export const DX = 124;
export const QUESTION = "What is due this week?";
const TYPED = typing(QUESTION, 5.65);

export const PILLS = ["What is waiting for my review?", "Summarise what changed this week", "Which task should come next?"] as const;
export const NEW = { x: 192, y: 46 } as const;
export const MENU = { x: 133, y: 79, width: 288, height: 148 } as const;
export const AGENT = { x: MENU.x + 8, y: MENU.y + 81, width: MENU.width - 16, height: 30 } as const;
export const BOX = { x: 200 + DX, y: 340, width: 520, height: 84 } as const;
export const SEND = { x: BOX.x + 476, y: BOX.y + 42, width: 32, height: 32 } as const;

const WIDE = { x: 0, y: -4.6, w: 1000 };
const NEAR = { x: 0, y: 8.7, w: 500 };
const LOW = { x: 304, y: 175, w: 560 };
const HIGH = { x: 249, y: 6, w: 600 };

const CLICKS = { add: 2.5, agent: 3.95, box: 5.45, send: 8.4 } as const;
const BACK = 15.55;

const film = director({
  clicks: Object.values(CLICKS),
  start: { screen: [430, 262] },
  moves: [
    { from: 1.45, to: 2.3, at: { world: [NEW.x, NEW.y] }, bend: 0.12 },
    { from: 2.95, to: 3.75, at: { world: [230, AGENT.y + 15] }, bend: -0.16 },
    { from: 4.5, to: 5.3, at: { world: [BOX.x + 300, BOX.y + 24] }, bend: 0.1 },
    { from: 7.6, to: 8.25, at: { world: [SEND.x + 16, SEND.y + 16] }, bend: -0.14 },
    { from: 8.8, to: 9.4, at: { screen: [430, 262] }, bend: -0.1 },
  ],
  tracks: [
    ...shot(1.3, 2.0, WIDE, NEAR),
    ...shot(4.3, 5.2, NEAR, LOW),
    ...shot(8.75, 9.5, LOW, HIGH),
    ...shot(12.2, 13.05, HIGH, NEAR),
    ...shot(BACK, BACK + 0.9, NEAR, WIDE),

    track("menu", CLICKS.add + SEEN, CLICKS.add + SEEN + 0.18, 0, 1),
    track("menu", 4.15, 4.33, 1, 0),
    track("opened", 4.2, 4.5, 0, 1),
    track("hello.head", 4.35, 4.65, 1, 0),
    track("sent", 8.5, 8.75, 0, 1),
    track("bubble", 8.55, 9.3, 0, 1, spring),
    track("listed", 8.6, 8.9, 0, 1),
    track("working", 9.2, 9.4, 0, 1),
    track("working", 10.3, 10.44, 1, 0),
    track("line0", 10.42, 10.72, 0, 1),
    track("line1", 10.75, 11.05, 0, 1),
    track("line2", 11.05, 11.35, 0, 1),
    track("worked", 11.35, 11.65, 0, 1),
    track("said", 11.35, 11.65, 0, 1),
    track("talk.gone", 12.2, 12.5, 0, 1),
    track("back", BACK, BACK + 0.4, 0, 1),

    track("pointer.shown", 1.3, 1.55, 0, 1),
    track("pointer.shown", 8.9, 9.15, 1, 0),
  ],
});

const { value, over } = film;

export function frameAt(time: number): Frame {
  const kept = 1 - value("back", time);
  const talk = kept * (1 - value("talk.gone", time));
  const menu = value("menu", time);
  const opened = value("opened", time);
  const sent = value("sent", time);
  const listed = value("listed", time);
  const bubble = value("bubble", time);
  const typed = time < CLICKS.send + 0.08 ? TYPED.count(time) : 0;
  const line = (who: string) => {
    const part = rise(value(who, time), 8);
    return { ...part, opacity: part.opacity! * talk };
  };
  const parts: Parts = {
    ...typedParts("ask", QUESTION, typed, time > CLICKS.box && time < CLICKS.send),
    ...actParts("new", time, CLICKS.add, over(time, { x: NEW.x - 16, y: NEW.y - 16, width: 32, height: 32 }, 2.0, 2.75)),
    ...listParts("menu", menu),
    "row.agent": { opacity: time > 3.5 && time < 4.2 ? 1 : 0 },
    "agent.press": { move: dip(time, CLICKS.agent) },
    opened: { opacity: opened * kept },
    "head.edge": { opacity: opened * kept },
    hello: { opacity: opened * (1 - sent) * kept },
    "hello.head": { opacity: value("hello.head", time) },
    composer: { opacity: opened * talk },
    "send.button": { move: dip(time, CLICKS.send) },
    "send.ready": { opacity: typed > 0 ? 1 : 0 },
    bubble: { opacity: span(bubble, 0, 0.35) * talk, move: at(-110 * (1 - Math.min(1, bubble)), 260 * (1 - bubble)) },
    "head.title": { opacity: listed * kept },
    none: { opacity: 1 - listed * kept },
    empty: { opacity: 1 - opened * kept },
    chat: { ...pop(listed, 0.94), opacity: listed * kept },
    "chat.working": { opacity: 1 - value("said", time) },
    "chat.said": { opacity: value("said", time) },
    working: { opacity: value("working", time), move: at(0, 6 * (1 - span(time, 9.2, 9.45))) },
    ...busyParts("busy", time, value("working", time)),
    line0: line("line0"),
    line1: line("line1"),
    line2: line("line2"),
    worked: line("worked"),
  };
  return film.frame(time, parts);
}

export const stillFrame = (): Frame => film.still(frameAt(STILL));
