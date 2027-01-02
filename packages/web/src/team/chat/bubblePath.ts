export interface Point { x: number; y: number }

export interface Leg { time: number; from: Point; out: Point; to: Point; in: Point }

export interface Moved { at: Point; speed: Point; leg: number }

export const lengthOf = (legs: readonly Leg[]): number => legs.reduce((sum, one) => sum + one.time, 0);

export function along(legs: readonly Leg[], seconds: number): Moved {
  let left = Math.max(0, Math.min(seconds, lengthOf(legs)));
  let leg = 0;
  while (leg < legs.length - 1 && left > legs[leg]!.time) {
    left -= legs[leg]!.time;
    leg += 1;
  }
  const { time, from, out, to, in: arriving } = legs[leg]!;
  const u = Math.min(1, left / time);
  const place = (p0: number, v0: number, p1: number, v1: number): number =>
    (2 * u ** 3 - 3 * u ** 2 + 1) * p0 + (u ** 3 - 2 * u ** 2 + u) * time * v0 + (-2 * u ** 3 + 3 * u ** 2) * p1 + (u ** 3 - u ** 2) * time * v1;
  const rate = (p0: number, v0: number, p1: number, v1: number): number =>
    ((6 * u ** 2 - 6 * u) * p0 + (-6 * u ** 2 + 6 * u) * p1) / time + (3 * u ** 2 - 4 * u + 1) * v0 + (3 * u ** 2 - 2 * u) * v1;
  return {
    at: { x: place(from.x, out.x, to.x, arriving.x), y: place(from.y, out.y, to.y, arriving.y) },
    speed: { x: rate(from.x, out.x, to.x, arriving.x), y: rate(from.y, out.y, to.y, arriving.y) },
    leg,
  };
}
