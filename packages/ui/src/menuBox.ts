import type { ReactNode } from "react";
import { LAYER } from "./layers.js";

/** The box of a list a field keeps beside itself, with no height of its own. */
export const MENU_BOX = `${LAYER.menu} menu-scroll overscroll-contain rounded-lg border border-edge bg-surface p-1 shadow-lg`;

/** The tallest a list stands: 18rem. */
export const MENU_MAX_PX = 288;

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
  /** A hairline above it: another family of choices starts here. */
  line?: boolean;
  /** Unusable but still listed; a disabled item owes a description saying why. */
  disabled?: boolean;
  adornment?: ReactNode;
  /** A small mark after the words. */
  end?: ReactNode;
}
