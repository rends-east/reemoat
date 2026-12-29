import { flushSync } from "react-dom";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties, type DragEvent, type MouseEvent, type PointerEvent } from "react";

/** A mouse or pen starts a drag after this many pixels, so that a press still opens. */
export const DRAG_AFTER_PX = 4;
/** A finger starts one after this long, so that a scroll still scrolls. */
export const HOLD_MS = 300;
const FINGER_SLOP_PX = 8;
const REACH_PX = 24;
/** Within this much of the scroller's top or bottom edge, carrying scrolls it. */
export const EDGE_PX = 32;
const SCROLL_MAX_PX = 14;

/** How far to scroll on this frame: negative near the top, positive near the bottom, faster the nearer the edge, none in the middle. */
export function scrollStep(y: number, top: number, bottom: number): number {
  if (y < top + EDGE_PX) return -Math.round(SCROLL_MAX_PX * Math.min(1, (top + EDGE_PX - y) / EDGE_PX));
  if (y > bottom - EDGE_PX) return Math.round(SCROLL_MAX_PX * Math.min(1, (y - (bottom - EDGE_PX)) / EDGE_PX));
  return 0;
}

/** The slot of a carried row: its place at the start moved by the pointer and by what the scroller has moved since. */
export function carriedSlot(centres: readonly number[], from: number, moved: number, scrolled: number): number {
  return slotAt(centres, from, (centres[from] ?? 0) + moved + scrolled);
}

let carryingNow = false;
const carryingListeners = new Set<() => void>();
const setCarrying = (next: boolean): void => {
  if (carryingNow === next) return;
  carryingNow = next;
  for (const one of carryingListeners) one();
};

/** True while any row is carried, so that what stands under a row (its tasks) can fold for the time of the drag. */
export function useCarrying(): boolean {
  return useSyncExternalStore(
    (listener) => (carryingListeners.add(listener), () => void carryingListeners.delete(listener)),
    () => carryingNow,
    () => false,
  );
}

export interface ReorderOptions {
  /** The ids in the order they stand now. */
  ids: readonly string[];
  enabled: boolean;
  /** Called once, on letting go, with the new order. */
  onMove(next: string[]): void;
  /** Let go on an element that wears `data-drop="<target>"`; `accepts` says which. */
  onDropOn?(id: string, target: string): void;
  accepts?(id: string, target: string): boolean;
  /** The pressed thing is a grip of its own: a finger drags it at once. */
  grip?: boolean;
  /** What stands under the rows folds for the time of the drag, so that only the rows themselves are carried. */
  folds?: boolean;
}

interface Carried {
  id: string;
  from: number;
  to: number;
  dy: number;
  /** Rows move by this much to make room. */
  step: number;
  over: string | null;
}

export interface Pressable {
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onClickCapture: (event: MouseEvent<HTMLElement>) => void;
  onContextMenu: (event: MouseEvent<HTMLElement>) => void;
  onDragStart: (event: DragEvent<HTMLElement>) => void;
  style: CSSProperties;
  "data-dragging"?: "";
}

/** Where `y` falls among the others' centres: the index the carried one would take. */
export function slotAt(centres: readonly number[], from: number, centre: number): number {
  let to = 0;
  centres.forEach((one, index) => {
    if (index !== from && one < centre) to += 1;
  });
  return to;
}

/** How far the item at `index` moves to make room for one going from `from` to `to`. */
export function shiftOf(index: number, from: number, to: number, step: number): number {
  if (index === from) return 0;
  if (from < index && index <= to) return -step;
  if (to <= index && index < from) return step;
  return 0;
}

/** Dragging rows by pointer: mouse, finger (after a hold) and pen; the others make room; Escape or a let-go outside changes nothing. */
export function useReorder(options: ReorderOptions): { dragging: string | null; over: string | null; item: (id: string) => Record<string, unknown>; press: (id: string) => Pressable } {
  const group = useId();
  const [carried, setCarried] = useState<Carried | null>(null);
  const latest = useRef(options);
  latest.current = options;
  const live = useRef<{ stop: () => void } | null>(null);
  const suppress = useRef(false);
  const active = useRef(false);

  useEffect(() => {
    const block = (event: TouchEvent): void => {
      if (active.current && event.cancelable) event.preventDefault();
    };
    window.addEventListener("touchmove", block, { passive: false });
    return () => {
      window.removeEventListener("touchmove", block);
      live.current?.stop();
    };
  }, []);

  const begin = (id: string, event: PointerEvent<HTMLElement>): void => {
    live.current?.stop();
    const { pointerId, pointerType, clientX, clientY } = event;
    const finger = pointerType === "touch";
    const cells = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(`[data-drag-group="${CSS.escape(group)}"]`)];
    let state: "pending" | "carrying" = "pending";
    let rects: DOMRect[] = [];
    let from = -1;
    let step = 0;
    let box: DOMRect | null = null;
    let over: HTMLElement | null = null;
    let scroller: HTMLElement | null = null;
    let scroll0 = 0;
    let maxTop = 0;
    let anchorY = clientY;
    let last = { x: clientX, y: clientY };
    let frame = 0;
    const scrolled = (): number => (scroller === null ? 0 : scroller.scrollTop - scroll0);
    let timer: ReturnType<typeof setTimeout> | undefined;

    const clear = (): void => {
      over?.removeAttribute("data-over");
      over = null;
    };
    const start = (): void => {
      state = "carrying";
      active.current = true;
      const before0 = cells().find((one) => one.dataset["dragItem"] === id);
      const grab = clientY - (before0?.getBoundingClientRect().top ?? clientY);
      if (latest.current.folds === true) flushSync(() => setCarrying(true));
      const found = cells();
      rects = found.map((one) => one.getBoundingClientRect());
      from = found.findIndex((one) => one.dataset["dragItem"] === id);
      if (from < 0) return stop();
      const mine = rects[from]!;
      anchorY = mine.top + grab;
      const next = rects[from + 1];
      const before = rects[from - 1];
      step = next !== undefined ? next.top - mine.top : before !== undefined ? mine.top - before.top : mine.height;
      box = new DOMRect(
        Math.min(...rects.map((one) => one.left)),
        Math.min(...rects.map((one) => one.top)) - REACH_PX,
        Math.max(...rects.map((one) => one.width)),
        Math.max(...rects.map((one) => one.bottom)) - Math.min(...rects.map((one) => one.top)) + 2 * REACH_PX,
      );
      scroller = found[from]!.parentElement;
      while (scroller !== null && !(/(auto|scroll)/.test(getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight)) scroller = scroller.parentElement;
      scroll0 = scroller?.scrollTop ?? 0;
      maxTop = scroller === null ? 0 : scroller.scrollHeight - scroller.clientHeight;
      scroller?.addEventListener("scroll", again);
      frame = requestAnimationFrame(tick);
      setCarried({ id, from, to: from, dy: 0, step, over: null });
    };
    const tick = (): void => {
      if (state !== "carrying") return;
      if (scroller !== null) {
        const edge = scroller.getBoundingClientRect();
        const by = scrollStep(last.y, edge.top, edge.bottom);
        const marks = latest.current.onDropOn === undefined ? [] : [...document.querySelectorAll<HTMLElement>("[data-drop]")].map((one) => one.getBoundingClientRect());
        const moved = scrolled();
        const low = Math.max(...rects.map((one) => one.bottom - moved), ...marks.map((one) => one.bottom));
        const high = Math.min(...rects.map((one) => one.top - moved), ...marks.map((one) => one.top));
        if (by > 0 && low > edge.bottom) scroller.scrollTop = Math.min(maxTop, scroller.scrollTop + Math.min(by, Math.ceil(low - edge.bottom)));
        else if (by < 0 && high < edge.top) scroller.scrollTop = Math.max(0, scroller.scrollTop + Math.max(by, Math.floor(high - edge.top)));
      }
      frame = requestAnimationFrame(tick);
    };
    const again = (): void => update(last.x, last.y);
    const target = (x: number, y: number): HTMLElement | null => {
      for (const one of document.elementsFromPoint(x, y)) {
        const hit = one.closest<HTMLElement>("[data-drop]");
        if (hit !== null && latest.current.onDropOn !== undefined && (latest.current.accepts?.(id, hit.dataset["drop"] ?? "") ?? true)) return hit;
      }
      return null;
    };
    const move = (e: globalThis.PointerEvent): void => {
      if (e.pointerId !== pointerId) return;
      last = { x: e.clientX, y: e.clientY };
      if (state === "pending") {
        const far = Math.hypot(e.clientX - clientX, e.clientY - clientY);
        if (finger) {
          if (far > FINGER_SLOP_PX && !latest.current.grip) stop();
          else if (far > FINGER_SLOP_PX) start();
        } else if (far >= DRAG_AFTER_PX) start();
        if (state === "pending") return;
      }
      update(e.clientX, e.clientY);
    };
    const update = (x: number, y: number): void => {
      if (state !== "carrying") return;
      const dy = y - anchorY + scrolled();
      const hit = target(x, y);
      if (hit !== over) {
        clear();
        over = hit;
        over?.setAttribute("data-over", "");
      }
      const to = hit !== null ? from : carriedSlot(rects.map((one) => one.top + one.height / 2), from, dy, 0);
      setCarried({ id, from, to, dy, step, over: hit?.dataset["drop"] ?? null });
    };
    const finish = (e: globalThis.PointerEvent): void => {
      if (e.pointerId !== pointerId) return;
      if (state === "carrying") {
        suppress.current = true;
        window.setTimeout(() => (suppress.current = false), 150);
        const hit = target(e.clientX, e.clientY);
        const y = e.clientY + scrolled();
        const edge = scroller?.getBoundingClientRect();
        const inside = box !== null && e.clientX >= box.left && e.clientX <= box.right && ((y >= box.top && y <= box.bottom) || (edge !== undefined && e.clientY >= edge.top && e.clientY <= window.innerHeight));
        const to = carriedSlot(rects.map((one) => one.top + one.height / 2), from, e.clientY - anchorY, scrolled());
        if (hit !== null) latest.current.onDropOn?.(id, hit.dataset["drop"] ?? "");
        else if (inside && to !== from) {
          const next = [...latest.current.ids];
          next.splice(to, 0, ...next.splice(from, 1));
          latest.current.onMove(next);
        }
      }
      stop();
    };
    const cancel = (e: globalThis.PointerEvent): void => {
      if (e.pointerId === pointerId) stop();
    };
    const key = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || state !== "carrying") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      suppress.current = true;
      window.setTimeout(() => (suppress.current = false), 150);
      stop();
    };
    const stop = (): void => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      scroller?.removeEventListener("scroll", again);
      setCarrying(false);
      clear();
      active.current = false;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      live.current = null;
      setCarried(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
    live.current = { stop };
    if (finger) timer = setTimeout(start, latest.current.grip ? 0 : HOLD_MS);
  };

  const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  return {
    dragging: carried?.id ?? null,
    over: carried?.over ?? null,
    item: (id) => {
      const base = { "data-drag-group": group, "data-drag-item": id };
      if (carried === null) return base;
      if (carried.id === id) return { ...base, style: { transform: `translateY(${carried.dy}px)`, position: "relative", zIndex: 30, pointerEvents: "none", transition: "none" } satisfies CSSProperties };
      const by = shiftOf(options.ids.indexOf(id), carried.from, carried.to, carried.step);
      return { ...base, style: { transform: by === 0 ? "none" : `translateY(${by}px)`, transition: reduced ? "none" : "transform 120ms ease-out" } satisfies CSSProperties };
    },
    press: (id) => ({
      onPointerDown: (event) => {
        if (!options.enabled || (event.pointerType === "mouse" && event.button !== 0)) return;
        if (!options.grip && (event.target as Element).closest("[data-open]") === null) return;
        begin(id, event);
      },
      onClickCapture: (event) => {
        if (!suppress.current) return;
        event.preventDefault();
        event.stopPropagation();
      },
      onContextMenu: (event) => {
        if (active.current || live.current !== null) event.preventDefault();
      },
      onDragStart: (event) => {
        if (options.enabled) event.preventDefault();
      },
      style: options.enabled ? { WebkitTouchCallout: "none", userSelect: "none", touchAction: options.grip ? "none" : "pan-y" } : {},
      ...(carried?.id === id && { "data-dragging": "" as const }),
    }),
  };
}
