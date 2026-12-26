import { useCallback, useRef, type RefObject } from "react";

/** How long a finger must stay still before the row arms: past a tap, under the platform's 500ms long press. */
export const PRESS_MS = 400;

export const MOUSE_SLOP = 4;

/** How far a finger may move before the hold yields to the scroller: below the ~10px where engines commit a pan. */
export const PRESS_SLOP = 8;

export interface TouchOps {
  start: (event: TouchEvent) => void;
  move: (event: TouchEvent) => void;
  stop: (event: TouchEvent) => void;
}

/**
 * Listeners go on in the ref callback, before the first touchstart, non-passive and on the scroller, since React's are passive.
 * Stable trampolines let them come off the node they went on while the ops change every render.
 */
export function useTouchGesture<T extends HTMLElement>(ops: TouchOps, held?: RefObject<T | null>): (node: T | null) => void {
  const latest = useRef(ops);
  latest.current = ops;
  const relay = useRef({
    start: (event: TouchEvent): void => latest.current.start(event),
    move: (event: TouchEvent): void => latest.current.move(event),
    stop: (event: TouchEvent): void => latest.current.stop(event),
  });
  const own = useRef<T | null>(null);
  const kept = useRef<RefObject<T | null>>(held ?? own);
  kept.current = held ?? own;
  const scrollerRef = useCallback((node: T | null): void => {
    const going = relay.current;
    const previous = kept.current.current;
    if (previous !== null) {
      previous.removeEventListener("touchstart", going.start);
      previous.removeEventListener("touchmove", going.move);
      previous.removeEventListener("touchend", going.stop);
      previous.removeEventListener("touchcancel", going.stop);
    }
    kept.current.current = node;
    if (node === null) return;
    node.addEventListener("touchstart", going.start, { passive: false });
    node.addEventListener("touchmove", going.move, { passive: false });
    node.addEventListener("touchend", going.stop);
    node.addEventListener("touchcancel", going.stop);
  }, []);
  return scrollerRef;
}

