import { appear, pop } from "../team/kit";
import { GREY, fade, at, director, dip, move, press, round, shot, soft, span, relay, turn, typing, HEAD_ADD, listParts, type Frame, type Parts } from "../parts/timeline";

export const LENGTH = 14.9;
export const NAME = "Studio";
export const LINES = ["node          v24", "machine       Studio", "service       running"] as const;
const TYPED = typing(NAME, 3.45);

const WHOLE = { x: 0, y: -30, w: 920 };
const PLUS = { x: 380, y: -6, w: 540 };
const FORM = { x: 298, y: 88, w: 540 };
const NEAR = { x: 250, y: 101, w: 600 };

const CLICKS = { add: 2.3, command: 4.8, copy: 6.3 } as const;
const SWAP = CLICKS.command + 0.25;
const CLOSE = 7.4;
const LINE_AT = [8.9, 9.3, 9.7] as const;
const ONLINE = 10.2;
const LEAVE = 13.8;

const film = director({
  clicks: Object.values(CLICKS),
  start: { screen: [432, 262] },
  moves: [
    { from: 1.2, to: 2.0, at: { world: [888, 47] }, bend: 0.16 },
    { from: 4.05, to: 4.55, at: { world: [568, 289] }, bend: -0.16 },
    { from: 5.35, to: 6.0, at: { world: [363, 254] }, bend: 0.2 },
    { from: 6.75, to: 7.35, at: { screen: [420, 268] }, bend: -0.16 },
  ],
  tracks: [
    ...shot(0, 0.1, WHOLE, WHOLE),
    ...shot(1.25, 1.95, WHOLE, PLUS),
    ...shot(2.55, 3.25, PLUS, FORM),
    ...shot(7.45, 8.15, FORM, NEAR),
    ...shot(LEAVE + 0.15, LEAVE + 0.85, NEAR, WHOLE),
    ...fade("dialog", CLICKS.add + 0.25, CLOSE, 0.22),
    ...fade("toast", CLICKS.copy + 0.1, CLOSE - 0.1, 0.2),
    ...fade("pointer.shown", 1.2, 7.1, 0.25),
  ],
});

const { value, over } = film;

function picture(time: number): Parts {
  const dialog = value("dialog", time);
  const typed = time > 3.4 && time < SWAP ? TYPED.count(time) : 0;
  const rise = soft(span(time, 7.7, 8.25));
  const down = soft(span(time, LEAVE, LEAVE + 0.35));
  const online = soft(span(time, ONLINE, ONLINE + 0.25)) * (1 - down);
  const ripple = span(time, ONLINE, ONLINE + 0.75);
  const near = span(time, 1.25, 1.65) * (1 - span(time, LEAVE + 0.4, LEAVE + 0.75));
  const made = span(time, SWAP, SWAP + 0.25) * (1 - down);
  const over2 = span(time, 7.55, 7.75) * (1 - span(time, LEAVE + 0.3, LEAVE + 0.6));
  const parts: Parts = {
    "machine.hint": { opacity: typed === 0 ? 1 : 0 },
    "plus.hover": { opacity: over(time, HEAD_ADD, 1.9, 2.5) },
    "plus.press": { move: dip(time, CLICKS.add) },
    "plus.down": { opacity: press(time, CLICKS.add) },
    scrim: { opacity: dialog },
    dialog: { opacity: dialog > 0 ? 1 : 0, move: at(0, 10 * (1 - dialog), ` scale(${round(0.96 + 0.04 * dialog, 10000)})`) },
    "dialog.words": { opacity: dialog },
    "dialog.setup": { opacity: dialog },
    first: { opacity: time < SWAP ? 1 : 0 },
    second: { opacity: time >= SWAP ? 1 : 0 },
    "get.hover": { opacity: over(time, { x: 384, y: 271, width: 368, height: 36 }, 4.3, 4.95) },
    "get.button": { move: dip(time, CLICKS.command) },
    "get.lit": { opacity: span(time, TYPED.end, TYPED.end + GREY) },
    "copy.hover": { opacity: over(time, { x: 334, y: 241, width: 76, height: 26 }, 5.8, 6.9) },
    "copy.press": { move: dip(time, CLICKS.copy) },
    spinner: { move: turn(time) },
    ...listParts("toast", value("toast", time)),
    left: { opacity: 1 - near },
    "left.head": { opacity: 1 - near },
    "left.empty": { opacity: 1 - near },
    "left.others": { opacity: 1 - near },
    "left.mira": { opacity: 1 - near },
    heads: { opacity: 1 - span(time, 7.45, 7.75) * (1 - span(time, LEAVE + 0.4, LEAVE + 0.75)) },
    terminal: { opacity: span(time, 7.7, 7.95) * (1 - down), move: at(0, 60 * (1 - rise) + 30 * down) },
    "term.command": { clip: `inset(0px ${round(100 * (1 - span(time, 8.35, 8.65)))}% 0px 0px)` },
    "term.caret": { opacity: time > 8.25 && time < LINE_AT[0] ? 1 : 0 },
    "empty.words": { opacity: 1 - made },
    yours: { opacity: made },
    row: { opacity: made, move: at(0, 10 * (1 - made)) },
    list: { opacity: time < CLOSE ? 1 - span(time, 2.4, 2.6) : span(time, CLOSE + 0.16, CLOSE + 0.36) },
    others: { opacity: 1 - over2, move: at(0, round(44 * made)) },
    "row.waiting": { opacity: relay(online).out },
    "row.online": { opacity: relay(online).in, move: at(0, 5 * (1 - online)) },
    "dot.off": { opacity: 1 - online },
    "dot.on": { opacity: online },
    "row.glow": { opacity: 0.9 * soft(span(time, ONLINE, ONLINE + 0.15)) * (1 - span(time, ONLINE + 0.6, ONLINE + 1.1)) },
    "dot.ripple": { opacity: ripple > 0 && ripple < 1 ? 0.7 * (1 - ripple) : 0, move: `scale(${round(1 + 2.6 * move(ripple), 1000)})` },
    "row.claude": pop(time, ONLINE + 0.3, LEAVE),
    "row.codex": pop(time, ONLINE + 0.46, LEAVE),
  };
  for (let count = 0; count <= NAME.length; count += 1) {
    parts[`machine.word${count}`] = { opacity: count === typed ? 1 : 0 };
    parts[`machine.bar${count}`] = { opacity: time > 3.35 && time < 4.4 ? 1 : 0 };
  }
  LINES.forEach((_, index) => (parts[`term.line${index}`] = appear(time, LINE_AT[index]!, LEAVE, 5)));
  return parts;
}

export const frameAt = (time: number): Frame => film.frame(time, picture(time));
export const stillFrame = (): Frame => film.still(frameAt(12), { "dot.ripple": { opacity: 0 } });
