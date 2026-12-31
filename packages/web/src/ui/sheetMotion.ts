export const SHEET_MS = 260;

export const SHEET_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

export const FLING = 0.5;

export const DISMISS_PX = 96;

export const VELOCITY_MS = 100;

export const DOMINANCE = 1.5;

export const EDGE_DEAD_ZONE = 24;

export function dismissAt(extent: number): number {
  return Math.min(DISMISS_PX, extent / 3);
}

export function sheetRelease(travel: number, velocity: number, extent: number): "dismiss" | "stay" {
  if (travel <= 0 || velocity <= -FLING) return "stay";
  if (velocity >= FLING) return "dismiss";
  return travel >= dismissAt(extent) ? "dismiss" : "stay";
}

export interface Sample {
  readonly t: number;
  readonly at: number;
}

export function releaseVelocity(samples: readonly Sample[], now: number): number {
  const last = samples.at(-1);
  if (last === undefined) return 0;
  const recent = [...samples.filter((one) => now - one.t <= VELOCITY_MS), { t: now, at: last.at }];
  const first = recent[0];
  if (first === undefined || now <= first.t) return 0;
  return (last.at - first.at) / (now - first.t);
}

export interface ScrollerEdge {
  readonly atStart: boolean;
  readonly atEnd: boolean;
}

export function claimDrag(along: number, across: number, scroller: ScrollerEdge | null, cancelable: boolean): boolean {
  if (!cancelable) return false;
  if (Math.abs(along) <= Math.abs(across) * DOMINANCE) return false;
  if (scroller === null) return true;
  return along > 0 ? scroller.atStart : scroller.atEnd;
}

export function detentAfter(height: number, velocity: number, rest: number, full: number): "rest" | "full" {
  if (velocity <= -FLING) return "full";
  if (velocity >= FLING) return "rest";
  return height > (rest + full) / 2 ? "full" : "rest";
}

export function pageOffset(dx: number, width: number, hasPrevious: boolean, hasNext: boolean): number {
  return Math.min(Math.max(dx, hasNext ? -width : 0), hasPrevious ? width : 0);
}

export function pageTurn(offset: number, velocity: number, width: number): -1 | 0 | 1 {
  if (offset === 0) return 0;
  const side = offset < 0 ? 1 : -1;
  return sheetRelease(Math.abs(offset), -side * velocity, width) === "dismiss" ? side : 0;
}

export interface Span {
  readonly x: number;
  readonly width: number;
}

export function pillBetween(from: Span, to: Span, progress: number): Span {
  const p = Math.min(1, Math.max(0, progress));
  return { x: from.x + (to.x - from.x) * p, width: from.width + (to.width - from.width) * p };
}

export function clipSpan(span: Span, lo: number, hi: number): Span {
  const x = Math.max(span.x, lo);
  return { x, width: Math.max(0, Math.min(span.x + span.width, hi) - x) };
}

export function pillPieces(span: Span, height: number, base: number): { left: number; middle: number; right: number; scale: number } {
  return {
    left: span.x,
    middle: span.x + height / 2,
    right: span.x + span.width - height,
    scale: Math.max(0, span.width - height) / base,
  };
}

export function scrollToShow(scroll: number, view: number, max: number, span: Span): number {
  const wanted = span.x < scroll ? span.x : span.x + span.width > scroll + view ? span.x + span.width - view : scroll;
  return Math.min(Math.max(0, wanted), Math.max(0, max));
}

const CURVE = SHEET_EASE.slice(SHEET_EASE.indexOf("(") + 1, -1)
  .split(",")
  .map(Number);

export function easeAt(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const [x1 = 0, y1 = 0, x2 = 1, y2 = 1] = CURVE;
  const along = (a: number, b: number, u: number): number => 3 * (1 - u) * (1 - u) * u * a + 3 * (1 - u) * u * u * b + u * u * u;
  let lo = 0;
  let hi = 1;
  let u = t;
  for (let step = 0; step < 32; step += 1) {
    if (along(x1, x2, u) < t) lo = u;
    else hi = u;
    u = (lo + hi) / 2;
  }
  return along(y1, y2, u);
}

export type ListGesture = "page" | "drawer" | "pull" | "none";

export function listGesture(
  dx: number,
  dy: number,
  where: {
    readonly cancelable: boolean;
    readonly firstPage: boolean;
    readonly atTop: boolean;
    readonly refreshing: boolean;
    readonly turning: boolean;
  },
): ListGesture {
  if (!where.cancelable) return "none";
  if (where.turning) return Math.abs(dx) > Math.abs(dy) * DOMINANCE ? "page" : "none";
  if (Math.abs(dx) > Math.abs(dy) * DOMINANCE) return where.firstPage && dx > 0 ? "drawer" : "page";
  return !where.refreshing && claimDrag(dy, dx, { atStart: where.atTop, atEnd: false }, true) ? "pull" : "none";
}

export const PULL_HOLD_PX = 56;

export function pullOffset(dy: number): number {
  if (dy <= 0) return 0;
  const limit = PULL_HOLD_PX * 2;
  return (limit * dy) / (limit + dy);
}

export function pullRefreshes(offset: number): boolean {
  return offset >= PULL_HOLD_PX;
}

export function backClaim(dx: number, dy: number, where: { readonly cancelable: boolean; readonly scrollsBack: boolean }): boolean {
  if (!where.cancelable || where.scrollsBack || dx <= 0) return false;
  return Math.abs(dx) > Math.abs(dy) * DOMINANCE;
}

export const BACK_UNDER_SHIFT = 0.22;
export const BACK_UNDER_OPACITY = 0.55;

export function underAt(offset: number, width: number): { shift: number; opacity: number } {
  const p = width <= 0 ? 1 : Math.min(1, Math.max(0, offset / width));
  return { shift: -BACK_UNDER_SHIFT * width * (1 - p), opacity: BACK_UNDER_OPACITY + (1 - BACK_UNDER_OPACITY) * p };
}

export function pageX(offset: number, ref: number, index: number, width: number): number {
  return offset + (index - ref) * width;
}

export function offsetFrom(drawn: number, index: number, ref: number, width: number): number {
  return drawn - (index - ref) * width;
}

export function stripAt(offset: number, ref: number, width: number): number {
  return width <= 0 ? ref : ref - offset / width;
}

export function nextPage(at: number, from: number, count: number): number {
  const to = at > from ? Math.floor(at) + 1 : Math.ceil(at) - 1;
  return Math.min(count - 1, Math.max(0, to));
}

export function legProgress(at: number, from: number, to: number): number {
  if (to === from) return 1;
  return Math.min(1, Math.max(0, (at - from) / (to - from)));
}

export function pagesFor(target: number, turn: -1 | 0 | 1, base: number, count: number): number[] {
  if (turn === 0) return [];
  return [target - 1, target, target + 1].filter((index) => index >= 0 && index < count && index !== base);
}
