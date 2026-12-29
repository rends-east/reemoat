import { useEffect, useRef, type ReactNode } from "react";

const GROUND = { page: "[--float-ground:var(--color-page)]", surface: "[--float-ground:var(--color-surface)]", ink: "[--float-ground:var(--color-ink)]" } as const;

// Whole class names, since Tailwind reads the source. The fade is the shape's `::before`: 16 of the ground fading in above it and the ground below it down to the pane's edge, in no room and under no pointer.
const AT = {
  bottom:
    "bottom-[calc(max(1rem,env(safe-area-inset-bottom))-var(--pane-pad,0px))] before:absolute before:inset-x-0 before:-top-4 before:-bottom-[max(1rem,env(safe-area-inset-bottom))] before:-z-10 before:pointer-events-none before:bg-[linear-gradient(to_bottom,transparent,var(--float-ground)_1rem)] before:content-['']",
  top: "top-4 before:absolute before:inset-x-0 before:-top-4 before:-bottom-4 before:-z-10 before:pointer-events-none before:bg-[linear-gradient(to_top,transparent,var(--float-ground)_1rem)] before:content-['']",
} as const;

/** A shape that stays while the rest scrolls floats: 16 (or the safe area) to its edge and 16 of fade above it, no line, no room taken. `over` lays it on a scroller in the same `relative` holder; `--pane-pad` is the scroller's own bottom padding. */
export function Float({ at = "bottom", ground = "page", over = false, children }: { at?: keyof typeof AT; ground?: keyof typeof GROUND; over?: boolean; children: ReactNode }): ReactNode {
  const own = useRef<HTMLDivElement | null>(null);
  // A toast stands above a floating foot: the root variable is its height plus the 16 above it.
  useEffect(() => {
    const box = own.current;
    if (box === null || at !== "bottom" || over) return undefined;
    const root = document.documentElement.style;
    // In a framed pane the foot stands higher than its own height off the window's bottom, so that is measured.
    const lift = (): void => {
      const { top, bottom } = box.getBoundingClientRect();
      const near = window.innerHeight - bottom < 64;
      root.setProperty("--float-lift", `${near ? window.innerHeight - top : box.offsetHeight + 16}px`);
    };
    lift();
    const watch = new ResizeObserver(lift);
    watch.observe(box);
    return () => {
      watch.disconnect();
      root.removeProperty("--float-lift");
    };
  }, [at, over]);
  return <div ref={own} className={`${over ? "absolute left-0 right-[var(--bar,0px)]" : "sticky"} z-20 ${GROUND[ground]} ${AT[at]}`}>{children}</div>;
}
