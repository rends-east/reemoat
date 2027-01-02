import { useCallback, useRef, type RefObject } from "react";

export const PRESS_MS = 400;

export const MOUSE_SLOP = 4;

export const PRESS_SLOP = 8;

export interface TouchOps {
  start: (event: TouchEvent) => void;
  move: (event: TouchEvent) => void;
  stop: (event: TouchEvent) => void;
}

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

