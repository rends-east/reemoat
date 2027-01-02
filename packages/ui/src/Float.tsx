import { useEffect, useRef, type ReactNode } from "react";
import { standAtFoot } from "./footLift.js";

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
    return box === null || at !== "bottom" || over ? undefined : standAtFoot(box);
  }, [at, over]);
  return <div ref={own} data-float="" className={`${over ? "absolute left-0 right-[var(--bar,0px)]" : "sticky"} z-20 ${GROUND[ground]} ${AT[at]}`}>{children}</div>;
}
