import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { EASE, ENTER_MS, LEAVE_MS } from "./slide";

export type Sheet = "in" | "out" | null;

export interface SheetState {
  motion: Sheet;
  mounted: boolean;
  sheet: RefObject<HTMLDivElement | null>;
  lead(element: HTMLElement | null): (() => void) | undefined;
  pressed(): void;
}

const still = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function useSheet(open: boolean, able: boolean): SheetState {
  const [was, setWas] = useState<{ open: boolean; able: boolean; motion: Sheet }>({ open, able, motion: null });
  const sheet = useRef<HTMLDivElement | null>(null);
  const leads = useRef(new Set<HTMLElement>());
  const runs = useRef<Animation[]>([]);
  const within = useRef(false);
  const starting = useRef(0);
  const button = useRef(false);
  if (was.open !== open || was.able !== able) {
    within.current = sheet.current?.contains(document.activeElement) === true;
    setWas({ open, able, motion: able && was.able && was.open !== open && !still() ? (open ? "in" : "out") : null });
  }
  const motion = was.motion;
  const lead = useCallback((element: HTMLElement | null) => {
    if (element === null) return undefined;
    leads.current.add(element);
    return () => void leads.current.delete(element);
  }, []);
  const pressed = useCallback(() => void (button.current = true), []);

  const shown = useRef({ open, able });
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = { open, able };
    const asked = button.current;
    button.current = false;
    if (!able || !before.able || before.open === open) return;
    const to = !open && (within.current || asked) ? [...leads.current][0]?.querySelector("button") : open && asked ? sheet.current?.querySelector<HTMLElement>('[aria-label="Hide side panel"]') : null;
    to?.focus({ preventScroll: true });
  }, [open, able]);

  useLayoutEffect(() => {
    const element = sheet.current;
    const old = runs.current;
    runs.current = [];
    cancelAnimationFrame(starting.current);
    if (motion === null || element === null) {
      for (const one of old) one.cancel();
      return;
    }
    const width = element.getBoundingClientRect().width;
    const at = old.length > 0 ? -parseFloat(getComputedStyle(element).marginLeft) / width : motion === "in" ? 1 : 0;
    for (const one of old) one.cancel();
    const to = motion === "in" ? 0 : 1;
    const time: KeyframeAnimationOptions = { duration: (motion === "in" ? ENTER_MS : LEAVE_MS) * Math.max(0.5, Math.abs(to - at)), easing: EASE, fill: "both" };
    const main = element.animate([{ marginLeft: `${-at * width}px` }, { marginLeft: `${-to * width}px` }], time);
    const beside = [...leads.current].map((one) => {
      const full = one.firstElementChild?.getBoundingClientRect().width ?? 0;
      const gap = parseFloat(getComputedStyle(one.parentElement!).columnGap) || 0;
      const frame = (away: number): Keyframe => ({ width: `${away * full}px`, marginRight: `${(away - 1) * gap}px` });
      return one.animate([frame(at), frame(to)], time);
    });
    const made = [main, ...beside];
    runs.current = made;
    for (const one of made) one.pause();
    starting.current = requestAnimationFrame(() => {
      starting.current = requestAnimationFrame(() => {
        for (const one of made) one.play();
      });
    });
    main.onfinish = () => setWas((now) => ({ ...now, motion: null }));
  }, [motion]);

  return { motion, mounted: able && (open || motion === "out"), sheet, lead, pressed };
}
