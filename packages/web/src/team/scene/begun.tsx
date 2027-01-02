import type { ReactNode } from "react";
import { camera, move, press, raised, round, span, type Frame, type View } from "./parts/timeline";
import type { Film } from "./Scene";

const OFF = { x: 486, y: 262 };
const CLICK = 2.5;
const GONE = 2.75;
const LEAD = 3;
const PAGE: View = { x: 0, y: -32, w: 920 };
const NEAR = { y: -3.5, w: 510 };

const seen = (frame: Frame): View => {
  const [scale = 0.5, x = 0, y = 0] = (frame.parts["world"]?.move ?? "").match(/-?[\d.]+/g)?.map(Number) ?? [];
  return { x: -x, y: -y, w: 460 / scale };
};
const between = (a: View, b: View, p: number): View => ({ x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, w: a.w + (b.w - a.w) * p });

export function begun(film: Film, { page, sign, skip, width = NEAR.w, team = false }: { team?: boolean; width?: number; page: () => ReactNode; sign: readonly [number, number]; skip: number }): Film {
  const length = film.length - skip + LEAD;
  const near: View = { ...NEAR, w: width, x: 920 - width };
  const frameAt = (time: number): Frame => {
    const opening = time < LEAD;
    const closing = time > length - 0.95;
    const inner = film.frameAt(time > length - 0.8 || opening ? 0 : Math.min(film.length, time - LEAD + skip));
    const last = closing ? seen(film.frameAt(Math.min(film.length, length - 0.95 - LEAD + skip))) : null;
    const intro = opening ? 1 - span(time, GONE + 0.125, LEAD) : span(time, length - 0.95, length - 0.83);
    const words = opening ? 1 - span(time, GONE, GONE + 0.125) : span(time, length - 0.82, length - 0.7);
    const view = raised(
      last !== null
        ? between(last, PAGE, camera(span(time, length - 0.92, length - 0.02)))
        : time < GONE
          ? between(PAGE, near, camera(span(time, 1.3, 2)))
          : between(near, seen(inner), camera(span(time, GONE, GONE + 0.95))),
    );
    const scale = 460 / view.w;
    const parts = {
      ...inner.parts,
      ...(team && { "team.side": { opacity: round(1 - span(view.x, 0, 110)) } }),
      world: { move: `scale(${round(scale, 100000)}) translate(${round(-view.x)}px, ${round(-view.y)}px)` },
      intro: { opacity: round(intro) },
      "intro.words": { opacity: round(words) },
      "intro.left": { opacity: round(opening ? 1 - span(time, 1.35, 1.75) : 1) },
      "intro.sign": { move: `scale(${round(1 - 0.06 * press(time, CLICK), 10000)})` },
    };
    if (closing) return { ...inner, parts, pointer: { ...inner.pointer, opacity: 0 }, ring: { ...inner.ring, opacity: 0 } };
    if (!opening) return { ...inner, parts };
    const to = { x: (sign[0] - view.x) * scale, y: (sign[1] - view.y) * scale };
    const p = move(span(time, 1.5, 2.3));
    const tip = { x: OFF.x + (to.x - OFF.x) * p, y: OFF.y + (to.y - OFF.y) * p };
    const since = (time - CLICK) / 0.22;
    return {
      parts,
      pointer: { x: tip.x, y: tip.y, opacity: span(time, 1.35, 1.6) * (1 - span(time, GONE, GONE + 0.2)), scale: 1 - 0.14 * press(time, CLICK) },
      ring: { x: tip.x, y: tip.y, opacity: since > 0 && since < 1 ? 0.5 * (1 - since) : 0, size: Math.min(1, Math.max(0, since)) },
    };
  };
  const World = (): ReactNode => (
    <>
      <film.World />
      <div className={team ? "sc-intro-ground sc-intro-team" : "sc-intro-ground"} data-n="intro" />
      <div className="sc-intro" data-n="intro.words">
        {page()}
      </div>
    </>
  );
  const stillFrame = (): Frame => {
    const still = film.stillFrame();
    return { ...still, parts: { ...still.parts, intro: { opacity: 0 }, "intro.words": { opacity: 0 } } };
  };
  return { length, ...(film.tall !== undefined && { tall: film.tall }), frameAt, stillFrame, World };
}
