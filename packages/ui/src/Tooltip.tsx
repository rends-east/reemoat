import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { INVERTED } from "./ActWord.js";
import { LAYER } from "./layers.js";
import { place } from "./place.js";
import { useFloat } from "./windows.js";

const DELAY_MS = 400;

export function Tooltip({ label, children }: { label: string; children: ReactNode }): ReactNode {
  const id = useId();
  const holder = useRef<HTMLSpanElement | null>(null);
  const bubble = useRef<HTMLSpanElement | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);

  const show = (): void => {
    if (window.matchMedia("(pointer: coarse)").matches) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(holder.current?.querySelector("[aria-expanded=true]") === null), DELAY_MS);
  };
  const hide = (): void => {
    window.clearTimeout(timer.current);
    setOpen(false);
    setAt(null);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const { above } = useFloat(hide);
  useLayoutEffect(() => {
    if (!open || holder.current === null || bubble.current === null) return;
    const placed = place({ anchor: holder.current.getBoundingClientRect(), size: { width: bubble.current.offsetWidth, height: bubble.current.offsetHeight }, view: { width: innerWidth, height: innerHeight } });
    setAt({ left: placed.left, top: placed.top });
  }, [open, label]);

  return (
    <span ref={holder} className="inline-flex" aria-describedby={open ? id : undefined} onPointerEnter={show} onPointerLeave={hide} onFocus={show} onBlur={hide} onPointerDown={hide} onClick={hide} onKeyDown={(event) => event.key === "Escape" && hide()}>
      {children}
      {open &&
        holder.current?.querySelector("[aria-expanded=true]") === null &&
        createPortal(
          <span ref={bubble} id={id} role="tooltip" style={at === null ? { visibility: "hidden", left: 0, top: 0 } : at} className={`pointer-events-none fixed ${above ? "z-[55]" : LAYER.menu} max-w-64 rounded-sm px-2 py-1 text-2xs shadow-md ${INVERTED}`}>
            {label}
          </span>,
          document.body,
        )}
    </span>
  );
}
