import { useEffect, useRef, type RefObject } from "react";

const feet = new Set<HTMLElement>();

function lift(): void {
  let highest = 0;
  for (const box of feet) {
    const { top, bottom } = box.getBoundingClientRect();
    const near = window.innerHeight - bottom < 64;
    highest = Math.max(highest, near ? window.innerHeight - top : box.offsetHeight + 16);
  }
  const root = document.documentElement.style;
  if (feet.size === 0) root.removeProperty("--float-lift");
  else root.setProperty("--float-lift", `${highest}px`);
}

export function standAtFoot(box: HTMLElement): () => void {
  feet.add(box);
  lift();
  const watch = new ResizeObserver(lift);
  watch.observe(box);
  window.addEventListener("resize", lift);
  return () => {
    watch.disconnect();
    window.removeEventListener("resize", lift);
    feet.delete(box);
    lift();
  };
}

export function useFootLift<T extends HTMLElement>(): RefObject<T | null> {
  const own = useRef<T | null>(null);
  useEffect(() => (own.current === null ? undefined : standAtFoot(own.current)), []);
  return own;
}
