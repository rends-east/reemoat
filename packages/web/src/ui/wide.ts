import { useSyncExternalStore } from "react";

// Which of the two layouts is mounted. What each looks like stays the stylesheet's; this only keeps a phone from drawing the
// desktop's rail behind `display: none`, and the desktop from drawing the phone's list (Q3.770).

const WIDE = "(min-width: 64rem)";

export function isWide(): boolean {
  return window.matchMedia(WIDE).matches;
}

function subscribe(listener: () => void): () => void {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

export function useWide(): boolean {
  return useSyncExternalStore(subscribe, isWide);
}
