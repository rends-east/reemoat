import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { FOOT_SLACK_PX, gapBelow } from "./follow";
import { SHEET_MS } from "./sheetMotion";

// A conversation opens on the rows a screen shows and the earlier ones are drawn above them afterwards, while nobody is
// moving it: drawn whole at once, a long one kept the press waiting most of a second on a phone (Q3.772).

/** Drawn by the press itself, then doubled until the screen is full. */
export const FIRST_ROWS = 8;

/** What the first drawing fills, in screens: a little over one, so the first scroll has somewhere to go. */
const FILL = 1.25;

/** With less than this above the reader, in screens, the next rows are drawn at once rather than when it is quiet. */
const NEAR = 1.5;

/** How far above the reader a phone draws ahead, in screens; past it they come as the reader does. A computer draws them all. */
const AHEAD = 8;

/** A batch is sized to take about this long to draw. */
const BATCH_MS = 8;
const BATCH_MAX = 60;

/** Nothing is drawn above a reader who moved this recently. */
const STILL_MS = 200;

/** The rest waits for the slide the conversation arrives with. */
const START_MS = SHEET_MS + 140;
const EVERY_MS = 40;

export interface RowView {
  /** The conversation: another one starts from its own foot. */
  readonly key: string;
  /** Called in the commit that drew rows above what was drawn, before it is painted. */
  readonly onGrewAbove: () => void;
}

interface Row {
  readonly seq: number;
}

/** The first row to draw, where the window starts at seq `from`: the row that holds it, since an earlier page can extend the run it was in. */
export function firstDrawn(rows: readonly Row[], from: number): number {
  const past = rows.findIndex((row) => row.seq > from);
  return past === -1 ? Math.max(0, rows.length - 1) : Math.max(0, past - 1);
}

/** The next batch, from how long the last one took: never more than twice it, so one cheap row does not promise a cheap screen. */
export function nextBatch(last: number, tookMs: number): number {
  const wanted = tookMs <= 0 ? last * 2 : Math.round((last * BATCH_MS) / tookMs);
  return Math.min(BATCH_MAX, last * 2, Math.max(2, wanted));
}

const TOUCHES = ["touchstart", "touchend", "touchcancel"] as const;

/** The index of the first row to draw, and the ref the column owes. A caller with no view draws them all. */
export function useRowWindow(rows: readonly Row[], view: RowView | null): { start: number; ref: RefObject<HTMLDivElement | null> } {
  const ref = useRef<HTMLDivElement | null>(null);
  const [held, setHeld] = useState<{ readonly key: string; readonly from: number } | null>(null);
  const drawn = useRef<{ key: string; from: number; to: number } | null>(null);
  const key = view?.key ?? null;
  // Nothing drawn before is left when a conversation is read again from further on, and that is an opening too.
  const gone = drawn.current !== null && drawn.current.key === key && (rows[0]?.seq ?? 0) > drawn.current.to;
  let from = held !== null && held.key === key && !gone ? held.from : null;
  if (key !== null && from === null && rows.length > 0) {
    from = rows[Math.max(0, rows.length - FIRST_ROWS)]?.seq ?? 0;
    if (held?.key !== key || held.from !== from) setHeld({ key, from });
  }
  const start = from === null ? 0 : firstDrawn(rows, from);

  const latest = useRef({ rows, start, key });
  latest.current = { rows, start, key };
  const batch = useRef(FIRST_ROWS);
  const grow = useCallback((count: number): void => {
    const now = latest.current;
    const next = now.rows[Math.max(0, now.start - count)];
    if (now.key !== null && now.start > 0 && next !== undefined) setHeld({ key: now.key, from: next.seq });
  }, []);

  // Before paint: the reader's place kept over whatever was added above it, and more rows until the screen is full.
  useLayoutEffect(() => {
    if (view === null || from === null) return;
    const was = drawn.current;
    drawn.current = { key: view.key, from, to: rows.at(-1)?.seq ?? from };
    if (was !== null && was.key === view.key && from < was.from) view.onGrewAbove();
    if (was?.key !== view.key) batch.current = FIRST_ROWS;
    const box = scrollerOf(ref.current);
    if (box === null || start === 0 || box.scrollHeight >= box.clientHeight * FILL) return;
    batch.current = Math.min(BATCH_MAX, batch.current * 2);
    grow(batch.current);
  });

  const more = start > 0;
  useEffect(() => {
    const box = scrollerOf(ref.current);
    if (key === null || !more || box === null) return;
    const ahead = window.matchMedia("(pointer: coarse)").matches ? AHEAD : Infinity;
    let movedAt = -Infinity;
    let touching = false;
    let timer = 0;
    const draw = (count: number): void => {
      const from = performance.now();
      flushSync(() => grow(count));
      batch.current = nextBatch(count, performance.now() - from);
    };
    const step = (): void => {
      if (box.scrollTop > box.clientHeight * ahead) return;
      // Not under a sheet either, nor in a conversation on its way out.
      const quiet = !touching && performance.now() - movedAt >= STILL_MS && document.visibilityState === "visible" && box.closest("[inert]") === null;
      if (quiet) draw(batch.current);
      again(quiet ? EVERY_MS : STILL_MS);
    };
    const again = (ms: number): void => {
      window.clearTimeout(timer);
      timer = window.setTimeout(step, ms);
    };
    const onScroll = (): void => {
      // On the foot it was put there, not scrolled.
      if (gapBelow(box) < FOOT_SLACK_PX) return;
      movedAt = performance.now();
      if (box.scrollTop < box.clientHeight * NEAR) draw(Math.max(batch.current, FIRST_ROWS));
      again(STILL_MS);
    };
    const onTouch = (event: TouchEvent): void => {
      touching = event.touches.length > 0;
    };
    box.addEventListener("scroll", onScroll, { passive: true });
    for (const kind of TOUCHES) box.addEventListener(kind, onTouch, { passive: true });
    again(START_MS);
    return () => {
      window.clearTimeout(timer);
      box.removeEventListener("scroll", onScroll);
      for (const kind of TOUCHES) box.removeEventListener(kind, onTouch);
    };
  }, [key, more, grow]);

  return { start, ref };
}

function scrollerOf(node: HTMLElement | null): HTMLElement | null {
  return node?.closest<HTMLElement>("[data-transcript]") ?? null;
}
