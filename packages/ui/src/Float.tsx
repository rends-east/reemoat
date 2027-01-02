import { useEffect, useRef, type ReactNode } from "react";

const GROUND = { page: "[--float-ground:var(--color-page)]", surface: "[--float-ground:var(--color-surface)]", ink: "[--float-ground:var(--color-ink)]" } as const;

const AT = {
  bottom:
    "bottom-[calc(max(1rem,env(safe-area-inset-bottom))-var(--pane-pad,0px))] before:absolute before:inset-x-0 before:-top-4 before:-bottom-[max(1rem,env(safe-area-inset-bottom))] before:-z-10 before:pointer-events-none before:bg-[linear-gradient(to_bottom,transparent,var(--float-ground)_1rem)] before:content-['']",
  top: "top-4 before:absolute before:inset-x-0 before:-top-4 before:-bottom-4 before:-z-10 before:pointer-events-none before:bg-[linear-gradient(to_top,transparent,var(--float-ground)_1rem)] before:content-['']",
} as const;

export function Float({ at = "bottom", ground = "page", over = false, children }: { at?: keyof typeof AT; ground?: keyof typeof GROUND; over?: boolean; children: ReactNode }): ReactNode {
  const own = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const box = own.current;
    if (box === null || at !== "bottom" || over) return undefined;
    const root = document.documentElement.style;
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
  return <div ref={own} data-float="" className={`${over ? "absolute left-0 right-[var(--bar,0px)]" : "sticky"} z-20 ${GROUND[ground]} ${AT[at]}`}>{children}</div>;
}
