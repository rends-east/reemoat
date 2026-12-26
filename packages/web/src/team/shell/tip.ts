/** Where a hint stands, apart from drawing it. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const TIP_GAP = 6;
const EDGE = 8;

/** Beside the rail's glyphs, else under the thing and centred on it, above where there is no room under it. */
export function tipSpot(anchor: Box, tip: { width: number; height: number }, view: { width: number; height: number }, side: "right" | "below"): { left: number; top: number } {
  const within = (at: number, length: number, room: number): number => Math.max(EDGE, Math.min(at, room - length - EDGE));
  if (side === "right") return { left: anchor.right + TIP_GAP, top: within((anchor.top + anchor.bottom - tip.height) / 2, tip.height, view.height) };
  const under = anchor.bottom + TIP_GAP;
  return {
    left: within((anchor.left + anchor.right - tip.width) / 2, tip.width, view.width),
    top: under + tip.height + EDGE <= view.height ? under : Math.max(EDGE, anchor.top - TIP_GAP - tip.height),
  };
}

/** A hint that only repeats what stands there in full tells nothing. */
export const repeats = (title: string, shown: string, cut: boolean): boolean => !cut && shown.replace(/\s+/g, " ").trim() === title.trim();
