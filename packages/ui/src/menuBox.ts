import type { ReactNode } from "react";
import { LAYER } from "./layers.js";

export const MENU_BOX = `${LAYER.menu} menu-scroll overscroll-contain rounded-lg border border-edge bg-surface p-1 shadow-lg`;

export const MENU_MAX_PX = 288;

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
export const MENU_HEADING = "px-2 py-1 text-2xs font-semibold tracking-wider text-faint uppercase";

export const GROUP_ROW = "flex min-h-11 w-full items-center gap-2 px-4 py-2 text-left first:rounded-t-lg last:rounded-b-lg";

export interface DropdownItem<T> {
  value: T;
  label: string;
  description?: string | null;
  group?: string | null;
  line?: boolean;
  disabled?: boolean;
  adornment?: ReactNode;
  end?: ReactNode;
  figure?: string;
}
