import { createElement, type ReactNode } from "react";
import { at, round, span, type Part, type Parts } from "../parts/timeline";

export const rise = (p: number, dy = 6): Part => ({ opacity: Math.min(1, p), move: at(0, dy * (1 - p)) });
export const pop = (p: number, from = 0.9): Part => ({ opacity: Math.min(1, p), move: `scale(${round(from + (1 - from) * p, 10000)})` });
export const wipe = (p: number): Part => ({ opacity: p > 0 ? 1 : 0, clip: `inset(0px ${round(100 * (1 - Math.min(1, p)))}% 0px 0px round 4px)` });
export const swap = (name: string, p: number, dy = 6): Parts => ({
  [`${name}.before`]: { opacity: 1 - span(p, 0, 0.5), move: at(0, -dy * p) },
  [`${name}.after`]: { opacity: span(p, 0.5, 1), move: at(0, dy * (1 - p)) },
});

const BEAT = [0, 0.17, 0.34];
export function busyParts(name: string, time: number, shown: number): Parts {
  const parts: Parts = { [name]: { opacity: shown } };
  BEAT.forEach((late, index) => (parts[`${name}.${index}`] = { move: `scaleY(${round(0.72 + 0.28 * Math.sin((time - late) * 2 * Math.PI * 1.6), 1000)})` }));
  return parts;
}

export const Busy = ({ name, x, y }: { name: string; x: number; y: number }): ReactNode =>
  createElement(
    "svg",
    { className: "sc-busy sc-p", "data-n": name, style: { left: x, top: y }, width: 12, height: 14, viewBox: "0 0 170 192" },
    [0, 1, 2].map((index) => createElement("rect", { key: index, "data-n": `${name}.${index}`, x: 60 * index, y: index === 1 ? 0 : 36, width: 50, height: index === 1 ? 192 : 120, rx: 16 })),
  );
