import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { currentLayers, shortcutsEnabled } from "../../ui/overlay";
import { useTouchGesture } from "../../ui/touch";

const SLOP_PX = 5;
const HOLD_MS = 350;
const HOLD_SLOP_PX = 10;
const EDGE_PX = 56;

export interface Carried {
  id: string;
  width: number;
  from: string;
  over: string | null;
  index: number;
  among: string | null;
}

export function useCardDrag(scroller: RefObject<HTMLDivElement | null>, onDrop: (id: string, to: string, index: number, from: string, among: boolean) => void) {
  const [carried, setCarried] = useState<Carried | null>(null);
  const ghost = useRef<HTMLDivElement | null>(null);
  const at = useRef({ x: 0, y: 0 });
  const end = useRef<(() => void) | null>(null);
  const dragged = useRef(false);
  const drop = useRef(onDrop);
  drop.current = onDrop;

  useEffect(() => () => end.current?.(), []);

  const lifted = useRef(false);
  const scrollerRef = useTouchGesture<HTMLDivElement>(
    {
      start: () => {},
      move: (event) => {
        if (lifted.current && event.cancelable) event.preventDefault();
      },
      stop: () => {},
    },
    scroller,
  );

  const place = (): void => {
    if (ghost.current !== null) ghost.current.style.transform = `translate(${at.current.x}px, ${at.current.y}px)`;
  };
  useEffect(place);

  const start = (event: ReactPointerEvent<HTMLElement>, id: string, from: string, among: string | null = null): void => {
    if (event.button !== 0 || end.current !== null) return;
    const touch = event.pointerType !== "mouse";
    const card = event.currentTarget.getBoundingClientRect();
    const origin = { x: event.clientX, y: event.clientY };
    const grip = { x: origin.x - card.left, y: origin.y - card.top };
    let live: Carried | null = null;
    let pointer = origin;
    let frame = 0;
    dragged.current = false;

    const columnAt = (): string | null => document.elementFromPoint(pointer.x, pointer.y)?.closest<HTMLElement>("[data-column]")?.dataset["column"] ?? null;
    const above = (items: readonly Element[]): number =>
      items.filter((one) => {
        const box = one.getBoundingClientRect();
        return pointer.y > box.top + box.height / 2;
      }).length;
    const indexIn = (column: string): number => {
      const inside = `[data-column="${CSS.escape(column)}"]`;
      if (among !== null && column === from) {
        const all = [...document.querySelectorAll(`${inside} [data-kid-of="${CSS.escape(among)}"] [data-card]`)];
        const items = all.filter((one) => one.closest("[data-kid-of]")?.getAttribute("data-kid-of") === among);
        const family = items[0]?.closest("[data-root]")?.getBoundingClientRect();
        if (family === undefined || pointer.y < family.top || pointer.y > family.bottom) return -1;
        return above(items.filter((one) => one.getAttribute("data-card") !== id));
      }
      return above([...document.querySelectorAll(`${inside} [data-root]`)].filter((one) => one.getAttribute("data-family") !== id).map((one) => one.querySelector("[data-card]")!));
    };
    const follow = (): void => {
      at.current = { x: pointer.x - grip.x, y: pointer.y - grip.y };
      place();
      const over = columnAt();
      const index = over === null ? 0 : indexIn(over);
      if (live !== null && (over !== live.over || index !== live.index)) {
        live = { ...live, over, index };
        setCarried(live);
      }
    };
    const scroll = (): void => {
      const box = scroller.current;
      if (box !== null) {
        const rect = box.getBoundingClientRect();
        const step = pointer.x < rect.left + EDGE_PX ? -12 : pointer.x > rect.right - EDGE_PX ? 12 : 0;
        const down = pointer.y < rect.top + EDGE_PX ? -12 : pointer.y > rect.bottom - EDGE_PX ? 12 : 0;
        const before = box.scrollLeft + box.scrollTop;
        box.scrollLeft += step;
        box.scrollTop += down;
        if (box.scrollLeft + box.scrollTop !== before) follow();
      }
      frame = window.requestAnimationFrame(scroll);
    };
    const lift = (): void => {
      dragged.current = true;
      lifted.current = true;
      live = { id, width: card.width, from, over: from, index: indexIn(from), among };
      at.current = { x: pointer.x - grip.x, y: pointer.y - grip.y };
      setCarried(live);
      frame = window.requestAnimationFrame(scroll);
    };
    const timer = touch ? window.setTimeout(lift, HOLD_MS) : 0;

    const move = (next: PointerEvent): void => {
      pointer = { x: next.clientX, y: next.clientY };
      if (live !== null) return follow();
      const far = Math.hypot(pointer.x - origin.x, pointer.y - origin.y);
      if (touch) {
        if (far > HOLD_SLOP_PX) stop();
      } else if (far > SLOP_PX) {
        lift();
        follow();
      }
    };
    const menu = (next: Event): void => next.preventDefault();
    const up = (next: PointerEvent): void => {
      pointer = { x: next.clientX, y: next.clientY };
      if (live !== null) follow();
      if (live !== null && live.over !== null) drop.current(live.id, live.over, live.index, live.from, live.among !== null);
      stop();
    };
    const escape = (next: KeyboardEvent): void => {
      if (next.key === "Escape" && shortcutsEnabled(currentLayers())) stop();
    };
    function stop(): void {
      window.clearTimeout(timer);
      window.cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("contextmenu", menu);
      window.removeEventListener("keydown", escape);
      live = null;
      lifted.current = false;
      end.current = null;
      setCarried(null);
    }
    end.current = stop;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", stop);
    if (touch) window.addEventListener("contextmenu", menu);
    window.addEventListener("keydown", escape);
  };

  const swallowed = (): boolean => {
    const was = dragged.current;
    dragged.current = false;
    return was;
  };

  return { carried, ghost, start, swallowed, scrollerRef };
}
