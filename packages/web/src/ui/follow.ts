import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";

// Whether the conversation stays at its foot is decided by what the reader did, never by where layout happened to leave the box (Q3.648).

/** Inside the column's own 48px foot, so a reader counted as there has only blank space hidden. */
export const FOOT_SLACK_PX = 48;

/** `scrollTop` is fractional where `scrollHeight` and `clientHeight` are rounded. */
export const FOOT_EXACT_PX = 2;

export interface Extent {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

export function gapBelow(box: Extent): number {
  return box.scrollHeight - box.scrollTop - box.clientHeight;
}

/** A move up this far is the reader's; anything under it is an offset settling onto a device pixel. */
export const LEAVE_PX = 1;

/** After the reader's last move up, being on the foot rejoins nothing: a slow finger is still there when the next word lands (Q3.763). */
export const LEAVE_HOLD_MS = 300;

/**
 * Against where the box was last left. Growth landing after a pin is a gap with no move, which is nobody leaving; only a move up
 * leaves, asked before the foot is: a slow finger's first pixels are still on it, and pinned they never add up (Q3.763). Not a move
 * the clamp explains, which a shorter page makes and a taller box, however much streamed in after it (Q3.664).
 */
export function followsAfterScroll(
  atBottom: boolean,
  now: Extent,
  lastTop: number,
  lastClientHeight = now.clientHeight,
  lastScrollHeight = now.scrollHeight,
  leaving = false,
): boolean {
  const gap = gapBelow(now);
  const moved = now.scrollTop - lastTop;
  const taller = now.clientHeight - lastClientHeight;
  const clamped = Math.max(0, taller, taller + lastScrollHeight - now.scrollHeight);
  if (-moved - clamped >= LEAVE_PX) return false;
  if (gap <= FOOT_EXACT_PX && (!leaving || moved > 0)) return true;
  if (moved > 0 && gap < FOOT_SLACK_PX) return true;
  return atBottom;
}

/** Part of a pixel up with nothing new to follow: left where it is and not remembered, so the next one adds to it (Q3.763). */
export function creeping(now: Extent, lastTop: number, lastClientHeight: number, lastScrollHeight: number): boolean {
  return now.scrollTop < lastTop && now.clientHeight === lastClientHeight && now.scrollHeight === lastScrollHeight;
}

/** The spring's stiffness, as a rate per second: a line arriving at rest is caught up with in about a third of a second. */
const GLIDE_RATE = 12;
/** Stiffer by one for each this many pixels behind, so a fast answer is not left further and further below. */
const GLIDE_STIFFEN_PX = 16;
/** A frame that came late is not made up for in one stride. */
const GLIDE_FRAME_MAX_MS = 34;

export interface Glide {
  /** Kept here, since WebKit rounds the offset it is given and a slow glide would never leave its pixel. */
  top: number;
  speed: number;
}

/** One frame of a critically damped spring towards the foot: it starts and stops softly, never passes it, and never goes back up (Q3.766). */
export function glideFrame(from: Glide, foot: number, ms: number): Glide {
  const dt = Math.max(0, Math.min(ms, GLIDE_FRAME_MAX_MS)) / 1000;
  const behind = foot - from.top;
  if (behind <= 0.5) return { top: foot, speed: 0 };
  const rate = GLIDE_RATE + behind / GLIDE_STIFFEN_PX;
  const decay = Math.exp(-rate * dt);
  const pull = (rate * behind - from.speed) * dt;
  const left = (behind + pull) * decay;
  const speed = (from.speed + rate * pull) * decay;
  return left <= 0.5 ? { top: foot, speed: 0 } : { top: Math.max(from.top, foot - left), speed: Math.max(0, speed) };
}

/** Growth at the foot is glided to, as is whatever a glide under way is still short of; a screenful or more is a page landing. */
export function glides(under: boolean, box: Extent, lastHeight: number, lastClientHeight: number): boolean {
  const gap = gapBelow(box);
  if (gap >= box.clientHeight) return false;
  return under || (gap > FOOT_EXACT_PX && box.scrollHeight >= lastHeight && box.clientHeight === lastClientHeight);
}

/** A finger that has said nothing for this long holds nothing: one lifted off a row that has gone is never reported. */
const TOUCH_HOLD_MS = 3_000;
const TOUCHES = ["touchstart", "touchmove", "touchend", "touchcancel"] as const;

/** After a conversation opens, what lands is its own log and not the answer. */
const OPENING_MS = 800;
/** The last of an answer lands with the event that ends its turn. */
const LIVE_TAIL_MS = 600;

/** How long after the window's last resize the offset is written again, past the end of a full-screen transition. */
export const RESIZE_SETTLE_MS = 250;

/**
 * Writes the offset WebKit already holds, as a change it cannot drop. A resize clamps it in layout, and the pin that follows writes
 * that same value, a no-op WebKit never sends on — so a scrolling layer the resize left at the old offset stayed there (Q3.664).
 */
export function resync(box: HTMLElement): void {
  if (box.scrollHeight - box.clientHeight < 1) return;
  const top = box.scrollTop;
  box.scrollTop = top >= 1 ? top - 1 : top + 1;
  box.scrollTop = top;
}

/** Taken at the wheel, since a pin landing before its scroll event would take the move back; a finger is left to that event. */
export function wheelLeavesFoot(deltaY: number, ctrlKey: boolean): boolean {
  return deltaY < 0 && !ctrlKey;
}

/** An element between the target and the box that is scrolled off its own top takes the gesture first. */
function innerTakesIt(target: EventTarget | null, box: HTMLElement): boolean {
  for (let at = target instanceof Element ? target : null; at !== null && at !== box; at = at.parentElement) {
    if (at.scrollTop > 0) return true;
  }
  return false;
}

/** What a reader away from the foot is reading: the row, and where it stood in the conversation. */
interface Anchor {
  readonly node: Element;
  readonly at: number;
}

function placeIn(box: HTMLElement, node: Element): number {
  return node.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
}

/** The first row that begins on screen, else the one covering it: what grows above it, or in a row half scrolled off, moves nothing read. */
function anchorIn(box: HTMLElement): Anchor | null {
  const rows = box.querySelector("[data-rows]")?.children;
  if (rows === undefined || rows.length === 0) return null;
  const edge = box.getBoundingClientRect().top;
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid]!.getBoundingClientRect().top < edge) lo = mid + 1;
    else hi = mid;
  }
  const next = rows[lo];
  const node = next !== undefined && next.getBoundingClientRect().top < edge + box.clientHeight ? next : rows[Math.max(0, lo - 1)]!;
  return { node, at: placeIn(box, node) };
}

export interface Follow {
  boxRef: RefObject<HTMLDivElement | null>;
  contentRef: RefObject<HTMLDivElement | null>;
  atBottom: boolean;
  scrolledDown: boolean;
  /** Stable: it rides a context past the memoised rows. A tap resized a row, so the next resize is measured rather than followed (Q3.26). */
  remeasure: () => void;
  /** Stable. Called before paint by whoever drew earlier rows above the ones there were, so what is being read stays where it is (Q3.772). */
  grewAbove: () => void;
}

/**
 * `sent` is a counter: every message this tab sends puts the conversation back on its foot, wherever the reader was. `live` is an
 * agent at work: only its words are glided to, and everything else lands where it belongs at once.
 */
export function useFollow(key: string, firstSeq: number, sent: number, live: boolean): Follow {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const atBottomRef = useRef(true);
  const [atBottom, setAtBottom] = useState(true);
  const [scrolledDown, setScrolledDown] = useState(false);
  const lastTop = useRef(0);
  const lastHeight = useRef(0);
  const lastClient = useRef(0);
  const seen = useRef({ key, sent, firstSeq });
  const tapped = useRef(false);
  const leftAt = useRef(-Infinity);
  const leaveTimer = useRef(0);
  const settleRef = useRef<(box: HTMLElement) => void>(() => {});
  const anchor = useRef<Anchor | null>(null);
  const glide = useRef<(Glide & { frame: number; at: number }) | null>(null);
  const touchedUntil = useRef(-Infinity);
  const liveUntil = useRef(-Infinity);
  const openedAt = useRef(-Infinity);

  const decide = useCallback((next: boolean): void => {
    atBottomRef.current = next;
  }, []);

  // Looked at once more when the hold runs out: a tremor that ended on the foot is following again before anything new lands.
  const leave = useCallback((box: HTMLElement): void => {
    leftAt.current = performance.now();
    window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => settleRef.current(box), LEAVE_HOLD_MS);
  }, []);

  const stopGlide = useCallback((): void => {
    if (glide.current !== null) cancelAnimationFrame(glide.current.frame);
    glide.current = null;
  }, []);

  const mayGlide = useCallback((): boolean => {
    const now = performance.now();
    return (
      now < liveUntil.current &&
      now - openedAt.current > OPENING_MS &&
      document.visibilityState === "visible" &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }, []);

  /** Only ever called with the reader held at the foot. */
  const toFoot = useCallback(
    (box: HTMLElement, at: "once" | "gliding"): void => {
      const foot = box.scrollHeight - box.clientHeight;
      if (at === "once" || !glides(glide.current !== null, box, lastHeight.current, lastClient.current) || !mayGlide()) {
        stopGlide();
        box.scrollTop = box.scrollHeight;
        return;
      }
      if (glide.current !== null) return;
      const step = (now: number): void => {
        const going = glide.current;
        if (going === null) return;
        // A reader's move can be ahead of its scroll event here too, and ends this through the same judgement.
        settleRef.current(box);
        if (glide.current !== going) return;
        // Further down than it was put is the reader helping it along; part of a pixel is only rounding.
        const from = box.scrollTop > going.top + 1 ? { ...going, top: box.scrollTop } : going;
        const next = glideFrame(from, box.scrollHeight - box.clientHeight, now - going.at);
        box.scrollTop = next.top;
        lastTop.current = box.scrollTop;
        glide.current = next.top >= box.scrollHeight - box.clientHeight ? null : { ...next, at: now, frame: requestAnimationFrame(step) };
      };
      glide.current = { top: Math.min(box.scrollTop, foot), speed: 0, at: performance.now(), frame: requestAnimationFrame(step) };
    },
    [mayGlide, stopGlide],
  );

  /**
   * Puts back what is being read after anything above it changed height: earlier rows drawn, a picture arriving, a run folding.
   * By the row and never by the page's height, which the answer being written at the foot changes too (Q3.772). False: nothing held it.
   */
  const keep = useCallback((box: HTMLElement): boolean => {
    const held = anchor.current;
    if (atBottomRef.current || held === null || !held.node.isConnected) return false;
    const moved = placeIn(box, held.node) - held.at;
    if (Math.abs(moved) < 0.5) return true;
    const from = box.scrollTop;
    box.scrollTop = from + moved;
    // Not the reader's move, so the judgement that follows is not shown it.
    lastTop.current += box.scrollTop - from;
    anchor.current = { node: held.node, at: held.at + moved };
    return true;
  }, []);

  // Judged first, since a reader's move can land before its scroll event; then back to the foot if held there, and remember where it was left.
  const settle = useCallback(
    (box: HTMLElement, at: "once" | "gliding" = "gliding"): void => {
      keep(box);
      const leaving = performance.now() - leftAt.current < LEAVE_HOLD_MS;
      const follows = followsAfterScroll(atBottomRef.current, box, lastTop.current, lastClient.current, lastHeight.current, leaving);
      if (!follows && box.scrollTop < lastTop.current) leave(box);
      decide(follows);
      // The button is for a foot out of sight, so a hair above it draws none.
      setAtBottom(follows || gapBelow(box) <= FOOT_EXACT_PX);
      if (atBottomRef.current && creeping(box, lastTop.current, lastClient.current, lastHeight.current)) return;
      // Nothing moves under a finger, and what it has moved so far goes on adding up against where the box was left (Q3.766).
      if (atBottomRef.current && performance.now() < touchedUntil.current && at === "gliding") {
        stopGlide();
        return;
      }
      if (atBottomRef.current) toFoot(box, at);
      else stopGlide();
      if (box.clientHeight !== lastClient.current) resync(box);
      lastTop.current = box.scrollTop;
      lastHeight.current = box.scrollHeight;
      lastClient.current = box.clientHeight;
      anchor.current = atBottomRef.current ? null : anchorIn(box);
    },
    [decide, keep, leave, stopGlide, toFoot],
  );
  settleRef.current = settle;

  // Every commit, before paint: the echo, its row, the working line and the ask card's padding all land here.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (box === null) return;
    const was = seen.current;
    seen.current = { key, sent, firstSeq };
    if (live) liveUntil.current = Infinity;
    else if (liveUntil.current === Infinity) liveUntil.current = performance.now() + LIVE_TAIL_MS;
    if (openedAt.current === -Infinity || key !== was.key) openedAt.current = performance.now();
    const grewAbove = firstSeq < was.firstSeq;
    const moved = key !== was.key || sent !== was.sent;
    if (moved) {
      // Outranks a move not reported yet: a send lands at the foot wherever the reader was.
      lastTop.current = box.scrollTop;
      decide(true);
    } else if (!keep(box) && grewAbove && !atBottomRef.current) {
      // Nothing anchors this for us: WebKit has no scroll anchoring and Chrome's is switched off on the box.
      box.scrollTop += box.scrollHeight - lastHeight.current;
    }
    settle(box, moved || grewAbove ? "once" : "gliding");
  });

  // Content an observer sees and no commit of this component does: a settled markdown run, a re-hugged bubble, the composer, a width.
  useLayoutEffect(() => {
    const box = boxRef.current;
    const content = contentRef.current;
    if (box === null || content === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      keep(box);
      if (tapped.current) {
        tapped.current = false;
        // What a glide had still to cover is not what the tap opened.
        const behind = atBottomRef.current ? lastHeight.current - lastTop.current - lastClient.current : 0;
        decide(gapBelow(box) - Math.max(0, behind) < FOOT_SLACK_PX);
      }
      settle(box);
    });
    observer.observe(box);
    observer.observe(content);
    return () => observer.disconnect();
  }, [decide, keep, settle]);

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (box === null) return;
    const onScroll = (): void => {
      settle(box);
      setScrolledDown(box.scrollTop > 0);
    };
    const onWheel = (event: WheelEvent): void => {
      if (wheelLeavesFoot(event.deltaY, event.ctrlKey) && box.scrollTop > 0 && !innerTakesIt(event.target, box)) {
        leave(box);
        decide(false);
      }
    };
    const onTouch = (event: TouchEvent): void => {
      const held = event.touches.length > 0;
      touchedUntil.current = held ? performance.now() + TOUCH_HOLD_MS : -Infinity;
      if (!held) settle(box);
    };
    // Once more after the window stops changing size, since the layer a transition leaves behind is only caught up afterwards.
    let settling = 0;
    const onResize = (): void => {
      window.clearTimeout(settling);
      settling = window.setTimeout(() => {
        settle(box);
        resync(box);
      }, RESIZE_SETTLE_MS);
    };
    box.addEventListener("scroll", onScroll, { passive: true });
    box.addEventListener("wheel", onWheel, { passive: true });
    for (const kind of TOUCHES) box.addEventListener(kind, onTouch, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      box.removeEventListener("scroll", onScroll);
      box.removeEventListener("wheel", onWheel);
      for (const kind of TOUCHES) box.removeEventListener(kind, onTouch);
      window.removeEventListener("resize", onResize);
      stopGlide();
      window.clearTimeout(settling);
      window.clearTimeout(leaveTimer.current);
    };
  }, [decide, leave, settle, stopGlide]);

  const remeasure = useCallback((): void => {
    tapped.current = true;
    // Cleared two frames on, so a tap that resized nothing cannot turn the next unrelated growth into a measurement.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        tapped.current = false;
      }),
    );
  }, []);

  const grewAbove = useCallback((): void => {
    const box = boxRef.current;
    if (box === null) return;
    if (!keep(box) && !atBottomRef.current) box.scrollTop += box.scrollHeight - lastHeight.current;
    settle(box, "once");
  }, [keep, settle]);

  return { boxRef, contentRef, atBottom, scrolledDown, remeasure, grewAbove };
}
