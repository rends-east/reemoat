import { useEffect, useLayoutEffect, useRef, useState } from "react";

export const REVEAL_LAG_MS = 250;

export const REVEAL_TICK_MS = 48;
const REVEAL_TICK_MAX_MS = 300;
const COST_SHARE = 3;

const REVEAL_MIN_CHARS = 3;
const WORD_CHARS = 24;

const BARE_MARKS = /^[ \t]*[-=*_#`~|:>+]+[ \t]*$/;

export function revealTo(text: string, shown: number, elapsed: number): number {
  const waiting = text.length - shown;
  const share = 1 - Math.exp(-elapsed / REVEAL_LAG_MS);
  let cut = shown + Math.max(REVEAL_MIN_CHARS, Math.ceil(waiting * share));
  if (cut >= text.length) {
    cut = text.length;
  } else {
    const space = text.slice(cut, cut + WORD_CHARS).search(/\s/);
    if (space >= 0) cut += space;
    else if (text.length - cut <= WORD_CHARS) cut = text.length;
    else if (/[\uD800-\uDBFF]/.test(text[cut - 1] ?? "")) cut += 1;
  }
  const line = text.lastIndexOf("\n", cut - 1);
  return BARE_MARKS.test(text.slice(line + 1, cut)) ? Math.max(shown, line) : cut;
}

export function revealWait(cost: number): number {
  return Math.min(REVEAL_TICK_MAX_MS, Math.max(REVEAL_TICK_MS, cost * COST_SHARE));
}

export function useArriving(text: string, finished: boolean): string {
  const [shown, setShown] = useState(text);
  const latest = useRef(text);
  latest.current = text;
  const timer = useRef<number | null>(null);
  const asked = useRef<number | null>(null);
  const cost = useRef(0);
  const whole = finished || !text.startsWith(shown);

  useEffect(() => {
    if (shown === text) return;
    if (whole) {
      setShown(text);
      return;
    }
    if (timer.current !== null) return;
    const began = performance.now();
    timer.current = window.setTimeout(() => {
      timer.current = null;
      asked.current = performance.now();
      const to = latest.current;
      setShown((was) =>
        document.visibilityState === "hidden" || !to.startsWith(was) ? to : to.slice(0, revealTo(to, was.length, performance.now() - began)),
      );
    }, revealWait(cost.current));
  }, [text, shown, whole]);

  useLayoutEffect(() => {
    if (asked.current !== null) cost.current = performance.now() - asked.current;
    asked.current = null;
  }, [shown]);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
    },
    [],
  );

  return whole ? text : shown;
}
