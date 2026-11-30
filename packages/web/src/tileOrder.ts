// Where a carried picture tile lands in the composer; no DOM, so webcheck imports it.

export interface Point {
  x: number;
  y: number;
}

/** The slot whose corner is nearest the carried tile's, so on wrapped rows it lands where it is held; a tie goes to the earlier slot. */
export function nearestSlot(slots: readonly Point[], at: Point): number {
  let best = -1;
  let distance = Infinity;
  for (let i = 0; i < slots.length; i += 1) {
    const slot = slots[i]!;
    const d = (slot.x - at.x) ** 2 + (slot.y - at.y) ** 2;
    if (d < distance) {
      best = i;
      distance = d;
    }
  }
  return best;
}

/** Which slot tile `index` stands in while `from` is carried to `to`: the rest close up as `moveRow` would leave them. */
export function heldAt(index: number, from: number, to: number): number {
  if (index === from) return to;
  if (from < to && index > from && index <= to) return index - 1;
  if (to < from && index >= to && index < from) return index + 1;
  return index;
}
