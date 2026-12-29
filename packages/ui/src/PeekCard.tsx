import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button, type IconType } from "./Button.js";
import { IconButton } from "./IconButton.js";
import { place } from "./place.js";

const REST_MS = 450;
const AWAY_MS = 160;

export interface Peek<T> {
  shown: { id: T; anchor: HTMLElement } | null;
  close: () => void;
  /** For the row that has a card. */
  over: (id: T) => { onPointerDown: (event: ReactPointerEvent) => void; onPointerMove: (event: ReactPointerEvent) => void; onPointerLeave: (event: ReactPointerEvent) => void };
  /** For the card itself, so that the pointer may go over to it. */
  stay: { onPointerEnter: () => void; onPointerLeave: () => void };
}

/** Which row's card is up: after the mouse rests on it, never for a finger, a drag or the keyboard. */
export function usePeek<T>(): Peek<T> {
  const [shown, setShown] = useState<{ id: T; anchor: HTMLElement } | null>(null);
  const rest = useRef<number | undefined>(undefined);
  const away = useRef<number | undefined>(undefined);
  // Where a press landed: a rectangle and not an id, since a quick act may put the next row under the pointer.
  const held = useRef<DOMRect | null>(null);
  const holds = (event: ReactPointerEvent): boolean => {
    const box = held.current;
    return box !== null && event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
  };
  const close = useCallback((): void => {
    window.clearTimeout(rest.current);
    window.clearTimeout(away.current);
    setShown(null);
  }, []);
  useEffect(() => close, [close]);
  const leave = (): void => {
    window.clearTimeout(rest.current);
    window.clearTimeout(away.current);
    away.current = window.setTimeout(close, AWAY_MS);
  };
  return {
    shown,
    close,
    over: (id) => ({
      onPointerDown: (event) => {
        held.current = (event.currentTarget as HTMLElement).getBoundingClientRect();
        close();
      },
      onPointerMove: (event) => {
        if (event.pointerType !== "mouse" || event.buttons !== 0 || window.innerWidth < 640 || holds(event)) return;
        held.current = null;
        const anchor = event.currentTarget as HTMLElement;
        window.clearTimeout(away.current);
        window.clearTimeout(rest.current);
        if (shown?.id === id) return;
        // A menu that is open already has the pointer's business.
        rest.current = window.setTimeout(() => document.querySelector('[role="menu"], [role="dialog"]:not([data-peek])') === null && setShown({ id, anchor }), REST_MS);
      },
      onPointerLeave: (event) => {
        if (!holds(event)) held.current = null;
        leave();
      },
    }),
    stay: { onPointerEnter: () => window.clearTimeout(away.current), onPointerLeave: leave },
  };
}

export interface PeekAct {
  icon: IconType;
  label: string;
  onPress: () => void;
}

/** A row's card at its side, never over the rows: who, what and when, the title, what it is, two lines of the words, then the acts. */
export function PeekCard({
  peek,
  label,
  face,
  who,
  when,
  title,
  mark,
  line,
  excerpt,
  open,
  acts,
}: {
  peek: Pick<Peek<unknown>, "shown" | "close" | "stay">;
  label: string;
  face?: ReactNode;
  who: ReactNode;
  when: string;
  title: ReactNode;
  mark?: ReactNode;
  line?: ReactNode;
  excerpt?: string;
  open: { label: string; onPress: () => void };
  acts: readonly PeekAct[];
}): ReactNode {
  const card = useRef<HTMLDivElement | null>(null);
  const [spot, setSpot] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  const anchor = peek.shown?.anchor ?? null;
  const { close } = peek;

  useLayoutEffect(() => {
    const panel = card.current;
    if (panel === null || anchor === null) return;
    const where = place({ anchor: anchor.getBoundingClientRect(), size: { width: panel.offsetWidth, height: panel.scrollHeight }, view: { width: window.innerWidth, height: window.innerHeight }, mode: "beside", gap: 12 });
    setSpot((was) => (was !== null && was.left === where.left && was.top === where.top ? was : { left: where.left, top: where.top, maxHeight: where.maxHeight }));
  }, [anchor, title, excerpt, acts.length]);

  useEffect(() => {
    if (anchor === null) return;
    const outside = (event: Event): void => {
      if (!(event.target instanceof Node) || card.current?.contains(event.target) !== true) close();
    };
    const key = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
      }
      if (event.key !== "Tab" && !event.metaKey && !event.ctrlKey) close();
    };
    const gone = window.setInterval(() => anchor.isConnected || close(), 250);
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("scroll", outside, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("resize", close);
    return () => {
      window.clearInterval(gone);
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("scroll", outside, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", close);
    };
  }, [anchor, close]);

  if (anchor === null) return null;
  return createPortal(
    <div
      ref={card}
      data-peek=""
      role="dialog"
      aria-label={label}
      style={spot ?? { left: 0, top: 0, visibility: "hidden" }}
      className="fixed z-[55] flex w-72 flex-col gap-y-4 overflow-y-auto rounded-sheet bg-surface p-bar-4 shadow-lg contrast-more:border contrast-more:border-edge-strong"
      {...peek.stay}
    >
      <div className="flex min-w-0 flex-col gap-y-2">
        <div className="flex min-w-0 items-center gap-x-2 text-xs text-muted">
          {face !== undefined && <span className="flex shrink-0">{face}</span>}
          <span className="min-w-0 flex-1 truncate">{who}</span>
          <span className="shrink-0 text-faint tabular-nums">{when}</span>
        </div>
        <p className="line-clamp-3 text-sm font-semibold break-words text-fg">{title}</p>
        {line !== undefined && (
          <div className="flex min-w-0 items-center gap-x-2 text-xs text-muted">
            {mark}
            <span className="min-w-0 truncate">{line}</span>
          </div>
        )}
        {excerpt !== undefined && excerpt !== "" && <p className="line-clamp-2 text-xs break-words text-muted">{excerpt}</p>}
      </div>
      <div className="flex items-center gap-x-2">
        <Button kind="secondary" size="sm" onClick={() => (close(), open.onPress())}>{open.label}</Button>
        <span className="flex-1" />
        {acts.map((act) => (
          <IconButton key={act.label} icon={act.icon} label={act.label} size="sm" onClick={() => (close(), act.onPress())} />
        ))}
      </div>
    </div>,
    document.body,
  );
}
