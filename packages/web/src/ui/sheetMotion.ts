export const SHEET_MS = 260;

export const SHEET_EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

export const FLING = 0.5;

export const DISMISS_PX = 96;

export const VELOCITY_MS = 100;

export const DOMINANCE = 1.5;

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

export interface Span {
  readonly x: number;
  readonly width: number;
}
