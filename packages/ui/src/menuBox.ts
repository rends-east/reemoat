import type { ReactNode } from "react";
import { LAYER } from "./layers.js";

/** A popover's box with no height of its own, for a caller that states one; everything else takes MENU_PANEL's cap. */
export const MENU_BOX = `${LAYER.menu} overflow-y-auto overscroll-contain rounded-lg border border-edge bg-surface p-1 shadow-lg`;

export const MENU_PANEL = `${MENU_BOX} max-h-72`;

/** Must match MENU_PANEL's 18rem height cap. */
export const MENU_MAX_PX = 288;

/** Bounded by the nearest scrolling ancestor, not the viewport, because an overflowing panel grows that scroller. */
export function menuPlacement(trigger: Element | null, needed: number = MENU_MAX_PX): "up" | "down" {
  if (trigger === null) return "down";
  const rect = trigger.getBoundingClientRect();
  let floor = window.innerHeight;
  for (let node = trigger.parentElement; node !== null; node = node.parentElement) {
    if (node === document.body || node === document.documentElement) break;
    const overflow = window.getComputedStyle(node).overflowY;
    // overlay is WebKit's and scrolls exactly like auto.
    if (overflow === "auto" || overflow === "scroll" || overflow === "overlay") {
      floor = Math.min(floor, node.getBoundingClientRect().bottom);
      break;
    }
  }
  return floor - rect.bottom < needed ? "up" : "down";
}
/** A menu opened at a point: down and right of it, pushed back inside the window rather than flipped (Q3.759). */
export function menuSpot(
  at: { x: number; y: number },
  size: { width: number; height: number },
  view: { width: number; height: number },
  margin: number = 8,
): { left: number; top: number } {
  const clamp = (from: number, length: number, room: number): number =>
    Math.max(margin, Math.min(from, room - length - margin));
  return { left: clamp(at.x, size.width, view.width), top: clamp(at.y, size.height, view.height) };
}
/** The caps idiom (uppercase, tracking-wider, font-semibold) belongs to these constants; webcheck's census lists every hand-written copy (Q5.115). */
export const MENU_HEADING = "px-2 py-1 text-2xs font-semibold tracking-wider text-faint uppercase";

/**
 * A row inside a Group's edge-strong box (`kit/List.tsx`): no border of its own, so its glyph is what owes 3:1. The corner
 * rows round their own fill because the box may not clip a menu or dropdown opened from a row.
 */
export const GROUP_ROW = "flex min-h-11 w-full items-center gap-2 px-4 py-2 text-left first:rounded-t-lg last:rounded-b-lg";

export interface DropdownItem<T> {
  value: T;
  label: string;
  /** On a disabled item this is the refusal, so it stays at full strength. */
  description?: string | null;
  group?: string | null;
  /** Unusable but still listed; a disabled item owes a description saying why. */
  disabled?: boolean;
  adornment?: ReactNode;
}
