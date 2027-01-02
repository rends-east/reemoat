import { useEffect } from "react";

export interface RowPoint {
  x: number;
  y: number;
}

const ROW = "[data-panel-row], tr, [class~='group/row'], [class~='group/side'], [data-menu-row]";
const TYPED = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";

let pointed: RowPoint | null = null;
let listening = false;
let overText = false;

export function takeRowPoint(): RowPoint | null {
  const at = pointed;
  pointed = null;
  return at;
}

function dotsOf(from: EventTarget | null): HTMLElement | null {
  if (!(from instanceof Element) || from.closest(TYPED) !== null) return null;
  return from.closest(ROW)?.querySelector<HTMLElement>("[data-dots]") ?? null;
}

function press(dots: HTMLElement, at: RowPoint | null): void {
  pointed = at;
  dots.click();
  pointed = null;
}

function onDown(event: MouseEvent): void {
  const chosen = window.getSelection();
  overText = event.target instanceof Node && chosen !== null && !chosen.isCollapsed && chosen.containsNode(event.target, true);
}

function onContext(event: MouseEvent): void {
  if (event.defaultPrevented || event.shiftKey || window.matchMedia("(pointer: coarse)").matches) return;
  const dots = overText ? null : dotsOf(event.target);
  if (dots === null) return;
  event.preventDefault();
  window.getSelection()?.removeAllRanges();
  press(dots, { x: event.clientX, y: event.clientY });
}

function onKey(event: KeyboardEvent): void {
  if (event.defaultPrevented || !(event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))) return;
  const dots = dotsOf(event.target);
  if (dots === null) return;
  event.preventDefault();
  dots.focus();
  press(dots, null);
}

export function useRowMenus(): void {
  useEffect(() => {
    if (listening || typeof window.addEventListener !== "function") return;
    listening = true;
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("contextmenu", onContext);
    window.addEventListener("keydown", onKey);
  }, []);
}
