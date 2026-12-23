import { Fragment, useCallback, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { screenMove } from "../router";
import { currentLayers } from "./overlay";
import { BACK_UNDER_OPACITY, BACK_UNDER_SHIFT, SHEET_EASE, SHEET_MS, underAt } from "./sheetMotion";
import { isWide } from "./wide";

// Below lg one screen slides over another as Telegram's do: both are in the document and only their layers move, so the slide
// starts on the press's own frame and nothing drawn meanwhile can hold it up (Q3.770).

/** A screen over the list. `key` is the screen's, not what is open in it: another conversation is the same screen. */
export interface Over {
  readonly key: string;
  readonly node: ReactElement;
}

interface Standing {
  readonly key: string | null;
  /** The screen being left, as it last stood: under the one arriving on a push, over it on a pop. */
  readonly ghost: Over | null;
  readonly move: "push" | "pop" | null;
}

/** Null where the screens simply change places: at lg, under reduced motion, after a finger, and under a menu or a sheet. */
function slides(): "push" | "pop" | null {
  const move = screenMove();
  if (move === null || isWide() || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  return currentLayers().some((layer) => layer.kind !== "ask") ? null : move;
}

function shiftOf(node: HTMLElement): number {
  return new DOMMatrixReadOnly(getComputedStyle(node).transform).m41;
}

/** Moves both layers and answers the way to stop them; `from` is where the upper one already stands. */
function run(upper: HTMLElement, lower: HTMLElement, move: "push" | "pop", from: number, done: () => void): () => void {
  const width = upper.offsetWidth;
  const at = underAt(from, width);
  const away = { transform: "translate3d(100%, 0, 0)" };
  const home = { transform: "translate3d(0, 0, 0)" };
  const behind = { transform: `translate3d(${String(-BACK_UNDER_SHIFT * 100)}%, 0, 0)`, opacity: BACK_UNDER_OPACITY };
  const front = { transform: "translate3d(0, 0, 0)", opacity: 1 };
  const timing = { duration: SHEET_MS, easing: SHEET_EASE, fill: "both" } as const;
  const start = { transform: `translate3d(${String(from)}px, 0, 0)` };
  const startUnder = { transform: `translate3d(${String(at.shift)}px, 0, 0)`, opacity: at.opacity };
  const over = upper.animate([start, move === "push" ? home : away], timing);
  const under = lower.animate([startUnder, move === "push" ? behind : front], timing);
  over.onfinish = done;
  return () => {
    over.onfinish = null;
    over.cancel();
    under.cancel();
  };
}

export function ScreenStack({
  over,
  list,
  beside,
}: {
  over: Over | null;
  /** `seen` while the list is on screen; `moving` while it slides, when it is a picture and nothing in it is drawn again. */
  list: (at: { covered: boolean; seen: boolean; moving: boolean; ref: (node: HTMLElement | null) => void }) => ReactNode;
  /** What stands where nothing is over the list. */
  beside: ReactNode;
}): ReactNode {
  const key = over?.key ?? null;
  const [now, setNow] = useState<Standing>({ key, ghost: null, move: null });
  const last = useRef<Over | null>(over);
  // Derived during render, never in an effect, which would paint a frame of the new screen standing still.
  if (now.key !== key) {
    const move = slides();
    const ghost = move === null ? null : last.current;
    setNow({ key, ghost, move: move === null || (move === "pop" && ghost === null) ? null : move });
  }
  useLayoutEffect(() => {
    last.current = over;
  });

  const nodes = useRef(new Map<string, HTMLElement>());
  const listNode = useRef<HTMLElement | null>(null);
  const holdList = useCallback((node: HTMLElement | null): void => {
    listNode.current = node;
  }, []);
  // Where a slide cut short left its upper screen, for the one that turns it round.
  const cut = useRef<{ node: HTMLElement; shift: number } | null>(null);
  useLayoutEffect(() => {
    const { move, ghost } = now;
    if (move === null) return;
    const top = move === "push" ? now.key : ghost?.key;
    const bottom = move === "push" ? ghost?.key : now.key;
    const upper = top == null ? null : (nodes.current.get(top) ?? null);
    const lower = bottom == null ? listNode.current : (nodes.current.get(bottom) ?? null);
    let landed = false;
    const settle = (): void => setNow((one) => (one === now ? { key: now.key, ghost: null, move: null } : one));
    if (upper === null || lower === null) {
      settle();
      return;
    }
    const turned = cut.current;
    cut.current = null;
    const from = turned?.node === upper ? turned.shift : move === "push" ? upper.offsetWidth : 0;
    const stop = run(upper, lower, move, from, () => {
      landed = true;
      settle();
    });
    return () => {
      // Read only where it is needed: it lays the page out.
      if (!landed) cut.current = { node: upper, shift: shiftOf(upper) };
      stop();
    };
  }, [now]);

  const ghost = now.ghost !== null && now.ghost.key !== key ? now.ghost : null;
  const moving = now.move !== null;
  const screen = (one: Over, left: boolean): ReactNode => (
    <div
      key={one.key}
      data-screen=""
      aria-hidden={left || undefined}
      ref={(node) => {
        if (node === null) return;
        nodes.current.set(one.key, node);
        return () => void nodes.current.delete(one.key);
      }}
      // The scroller of a screen that brings none of its own, clear of the one it slides over.
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain bg-surface max-lg:absolute max-lg:inset-0"
    >
      {one.node}
      {/* Takes the presses of a screen on its way out. Not `inert`, which restyles all of it in the frame the slide starts on. */}
      {left && <div aria-hidden="true" className="absolute inset-0 z-50" />}
    </div>
  );
  // In the order they are painted, which is also the order they keep: a node moved in the document forgets where it was scrolled.
  const stack = now.move === "pop" ? [over, ghost] : [ghost, over];
  return (
    <>
      <Fragment key="list">
        {list({ covered: over !== null, seen: over === null || (moving && ghost === null), moving, ref: holdList })}
      </Fragment>
      {stack.map((one) => (one === null ? null : screen(one, one !== over)))}
      {over === null && beside}
    </>
  );
}
