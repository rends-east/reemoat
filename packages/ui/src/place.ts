export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Placed {
  left: number;
  top: number;
  maxHeight: number;
  side: "down" | "up" | "right" | "left";
}

export const MARGIN = 8;
export const GAP = 4;

/** Where a panel of its natural size goes: under the anchor, flipped up where that has more room, always inside the window. */
export function place(input: {
  anchor: Rect | { x: number; y: number };
  size: { width: number; height: number };
  view: { width: number; height: number };
  align?: "left" | "right";
  mode?: "below" | "beside";
  margin?: number;
  gap?: number;
  /** Holds an open panel to the side it took. */
  side?: Placed["side"] | undefined;
}): Placed {
  const { size, view, align = "left", mode = "below", margin = MARGIN } = input;
  // A DOMRect has x and y too, so a point is told by having no left.
  const point = !("left" in input.anchor);
  const rect: Rect = "left" in input.anchor
    ? input.anchor
    : { left: input.anchor.x, right: input.anchor.x, top: input.anchor.y, bottom: input.anchor.y };
  const gap = input.gap ?? (point ? 0 : GAP);
  const clamp = (from: number, length: number, room: number): number => Math.max(margin, Math.min(from, room - length - margin));

  if (mode === "beside") {
    const maxHeight = Math.max(view.height - 2 * margin, 0);
    const height = Math.min(size.height, maxHeight);
    const rightLeft = rect.right + gap;
    const fitsRight = input.side === undefined ? rightLeft + size.width <= view.width - margin : input.side === "right";
    const side = fitsRight ? "right" : "left";
    const left = clamp(fitsRight ? rightLeft : rect.left - gap - size.width, size.width, view.width);
    return { left, top: clamp(rect.top - 7, height, view.height), maxHeight, side };
  }

  const roomDown = view.height - rect.bottom - gap - margin;
  const roomUp = rect.top - gap - margin;
  const whole = view.height - 2 * margin;
  const beside = input.side === undefined ? size.height > roomDown && size.height > roomUp && size.height <= whole : input.side === "right" || input.side === "left";
  if (beside) {
    // Neither side holds it whole and the window does: beside the anchor, pushed up or down until it is whole.
    const rightLeft = rect.right + gap;
    const leftLeft = rect.left - gap - size.width;
    const fitsRight = rightLeft + size.width <= view.width - margin;
    const fitsLeft = leftLeft >= margin;
    const right = input.side !== undefined ? input.side === "right" : align === "right" ? !fitsLeft && fitsRight : fitsRight || !fitsLeft;
    return {
      left: clamp(right ? rightLeft : leftLeft, size.width, view.width),
      top: clamp(rect.top, size.height, view.height),
      maxHeight: whole,
      side: right ? "right" : "left",
    };
  }
  const down = input.side === undefined ? size.height <= roomDown || roomDown >= roomUp : input.side === "down";
  const room = Math.max(down ? roomDown : roomUp, 0);
  const height = Math.min(size.height, room);
  const edge = align === "right" ? rect.right - size.width : rect.left;
  return {
    left: clamp(edge, size.width, view.width),
    top: clamp(down ? rect.bottom + gap : rect.top - gap - height, height, view.height),
    maxHeight: room,
    side: down ? "down" : "up",
  };
}

export interface Point {
  x: number;
  y: number;
}

/** Whether the pointer is on its way into a flyout: inside the triangle from where it was to the flyout's near edge. */
export function inTriangle(p: Point, a: Point, b: Point, c: Point): boolean {
  const side = (u: Point, v: Point, w: Point): number => (u.x - w.x) * (v.y - w.y) - (v.x - w.x) * (u.y - w.y);
  const d1 = side(p, a, b);
  const d2 = side(p, b, c);
  const d3 = side(p, c, a);
  const negative = d1 < 0 || d2 < 0 || d3 < 0;
  const positive = d1 > 0 || d2 > 0 || d3 > 0;
  return !(negative && positive);
}

/** Whether a press that closes a layer is kept from what lies below: under a finger or pen on a sheet, or on a dialog's grey ground. */
export function swallowsPress(press: { pointerType: string; sheet: boolean; onGround: boolean }): boolean {
  return press.onGround || (press.sheet && press.pointerType !== "mouse");
}
