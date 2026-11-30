// Drag to reorder the composer's pictures: a finger arms on a hold, a mouse on travel, as machineDrag; the tiles wrap, so a slot is a point.
// The pointer is captured at arm, never at the press, or the click that opens the viewer is retargeted (Q3.576).

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { moveRow } from "../agentStrip";
import { heldAt, nearestSlot, type Point } from "../tileOrder";
import { HAPTIC_MS, MOUSE_SLOP, PRESS_MS, PRESS_SLOP, useTouchGesture } from "./rowDrag";

export const TILE_SHORTCUTS = "Alt+ArrowLeft Alt+ArrowRight Alt+Home Alt+End";

/** Marks what a press on a tile must leave to itself: its Remove button. */
const TILE_KEEP = "data-tile-keep";

export interface Tile {
  id: string;
  name: string;
}

interface Move {
  from: number;
  to: number;
  slots: readonly Point[];
}

export interface TileDrag {
  listRef: (node: HTMLElement | null) => void;
  dragging: string | null;
  sliding: boolean;
  /** How far a tile not being carried stands from its own slot, or null where it has not moved. */
  shiftFor: (index: number) => Point | null;
  /** What the last keyboard move did; the caller draws it in an sr-only live region. */
  announcement: string;
  bind: (id: string, index: number) => {
    "data-tile": string;
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => void;
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => void;
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => void;
    onPointerCancel: (event: React.PointerEvent<HTMLElement>) => void;
    onLostPointerCapture: (event: React.PointerEvent<HTMLElement>) => void;
    onContextMenu: (event: React.MouseEvent<HTMLElement>) => void;
    onClickCapture: (event: React.MouseEvent<HTMLElement>) => void;
    onDragStart: (event: React.DragEvent<HTMLElement>) => void;
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
  };
}

const kept = (target: EventTarget | null): boolean => target instanceof Element && target.closest(`[${TILE_KEEP}]`) !== null;

export function useTileDrag(tiles: readonly Tile[], onReorder: (ids: string[]) => void): TileDrag {
  const [move, setMove] = useState<Move | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const list = useRef<HTMLElement | null>(null);
  const live = useRef<{
    id: string;
    node: HTMLElement;
    pointerId: number;
    start: Point;
    grab: Point;
    byMove: boolean;
    armed: boolean;
    slots: Point[];
    from: number;
    to: number;
  } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const last = useRef<Point>({ x: 0, y: 0 });
  /** Set when a drag armed, so the `click` the pointer leaves behind does not open the viewer. */
  const suppress = useRef(false);
  /** A keyboard move can take the focused tile out of the document for a moment; this puts focus back. */
  const refocus = useRef<HTMLElement | null>(null);
  const latest = useRef(tiles);
  latest.current = tiles;
  const reorder = useRef(onReorder);
  reorder.current = onReorder;

  const clearTimer = (): void => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };

  /** Each tile's corner against the list's, read before anything is moved. */
  const measure = (): Point[] | null => {
    const box = list.current;
    if (box === null) return null;
    const frame = box.getBoundingClientRect();
    const slots: Point[] = [];
    for (const tile of latest.current) {
      const node = box.querySelector<HTMLElement>(`[data-tile="${CSS.escape(tile.id)}"]`);
      if (node === null) return null;
      const at = node.getBoundingClientRect();
      slots.push({ x: at.left - frame.left, y: at.top - frame.top });
    }
    return slots;
  };

  const place = (at: Point): void => {
    const going = live.current;
    const box = list.current;
    if (going === null || !going.armed || box === null) return;
    const frame = box.getBoundingClientRect();
    const corner = { x: at.x - going.grab.x - frame.left, y: at.y - going.grab.y - frame.top };
    const home = going.slots[going.from]!;
    going.node.style.transform = `translate(${String(corner.x - home.x)}px, ${String(corner.y - home.y)}px)`;
    const to = nearestSlot(going.slots, corner);
    if (to < 0 || to === going.to) return;
    going.to = to;
    setMove({ from: going.from, to, slots: going.slots });
  };

  const arm = (): void => {
    const going = live.current;
    if (going === null || going.armed) return;
    clearTimer();
    const slots = measure();
    const from = latest.current.findIndex((tile) => tile.id === going.id);
    if (slots === null || from < 0) {
      live.current = null;
      return;
    }
    going.armed = true;
    going.slots = slots;
    going.from = from;
    going.to = from;
    suppress.current = true;
    if (going.byMove) {
      try {
        going.node.setPointerCapture(going.pointerId);
      } catch {
        // A pointer that has already gone. The drag ends on the next event.
      }
    }
    going.node.style.touchAction = "none";
    going.node.style.willChange = "transform";
    setMove({ from, to: from, slots });
    place(last.current);
    if (!going.byMove) navigator.vibrate?.(HAPTIC_MS);
  };

  const end = useCallback((): void => {
    clearTimer();
    const going = live.current;
    live.current = null;
    setMove(null);
    if (going === null) return;
    going.node.style.transform = "";
    going.node.style.touchAction = "";
    going.node.style.willChange = "";
    going.node.style.webkitUserSelect = "";
    going.node.style.userSelect = "";
    going.node.style.removeProperty("-webkit-touch-callout");
    if (going.byMove) {
      try {
        going.node.releasePointerCapture(going.pointerId);
      } catch {
        // Already released, or a pointer that has gone.
      }
    }
    if (!going.armed || going.to === going.from) return;
    // A tile added or removed since arm leaves the slots stale; the drop is abandoned rather than guessed.
    const settled = latest.current;
    if (settled.length !== going.slots.length || settled[going.from]?.id !== going.id) return;
    reorder.current(moveRow(settled, going.from, going.to).map((tile) => tile.id));
  }, []);

  useEffect(() => end, [end]);

  // A tile that failed or was removed under a held drag gets no further events, so end it here or the next click stays eaten.
  useEffect(() => {
    const going = live.current;
    if (going === null) return;
    const held = tiles.some((tile) => tile.id === going.id);
    if (!held || (going.armed && tiles.length !== going.slots.length)) end();
  }, [tiles, end]);

  useLayoutEffect(() => {
    const node = refocus.current;
    refocus.current = null;
    if (node !== null && node.isConnected && document.activeElement !== node) node.focus({ preventScroll: true });
  });

  const begin = (id: string, node: HTMLElement, at: Point, byMove: boolean, pointerId: number): void => {
    suppress.current = false;
    const box = node.getBoundingClientRect();
    live.current = {
      id,
      node,
      pointerId,
      start: at,
      grab: { x: at.x - box.left, y: at.y - box.top },
      byMove,
      armed: false,
      slots: [],
      from: -1,
      to: -1,
    };
    last.current = at;
  };

  const onTouchStart = (event: TouchEvent): void => {
    if (event.touches.length !== 1) {
      if (live.current !== null) end();
      return;
    }
    const finger = event.touches.item(0);
    const from = event.target instanceof Element ? event.target : null;
    if (finger === null || from === null || kept(from)) return;
    const node = from.closest<HTMLElement>("[data-tile]");
    if (node === null) return;
    const id = node.dataset["tile"] ?? "";
    if (!latest.current.some((tile) => tile.id === id)) return;
    // Set at touchstart: iOS decides on its long-press callout there.
    node.style.webkitUserSelect = "none";
    node.style.userSelect = "none";
    node.style.setProperty("-webkit-touch-callout", "none");
    begin(id, node, { x: finger.clientX, y: finger.clientY }, false, -1);
    clearTimer();
    timer.current = setTimeout(arm, PRESS_MS);
  };

  const onTouchMove = (event: TouchEvent): void => {
    const going = live.current;
    const finger = event.touches.item(0);
    if (going === null || finger === null || going.byMove) return;
    const at = { x: finger.clientX, y: finger.clientY };
    last.current = at;
    if (going.armed) {
      // Only while armed: before that the touch is the page's to scroll.
      if (event.cancelable) event.preventDefault();
      place(at);
      return;
    }
    if (Math.hypot(at.x - going.start.x, at.y - going.start.y) > PRESS_SLOP) end();
  };

  const listRef = useTouchGesture<HTMLElement>({ start: onTouchStart, move: onTouchMove, stop: () => end() }, list);

  const shiftFor = (index: number): Point | null => {
    if (move === null || index === move.from) return null;
    const stands = heldAt(index, move.from, move.to);
    if (stands === index) return null;
    const own = move.slots[index];
    const there = move.slots[stands];
    if (own === undefined || there === undefined) return null;
    return { x: there.x - own.x, y: there.y - own.y };
  };

  /** Alt with the arrows moves the focused tile, as a machine's entry moves (machineDrag). */
  const onKey = (index: number, event: React.KeyboardEvent<HTMLElement>): void => {
    if (!event.altKey) return;
    const count = latest.current.length;
    let to = index;
    if (event.key === "ArrowLeft") to = index - 1;
    else if (event.key === "ArrowRight") to = index + 1;
    else if (event.key === "Home") to = 0;
    else if (event.key === "End") to = count - 1;
    else return;
    event.preventDefault();
    to = Math.min(Math.max(to, 0), count - 1);
    if (to === index) return;
    refocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    reorder.current(moveRow(latest.current, index, to).map((tile) => tile.id));
    const name = latest.current[index]?.name ?? "";
    setAnnouncement(`${name} moved to position ${String(to + 1)} of ${String(count)}.`);
  };

  const bind = (id: string, index: number): ReturnType<TileDrag["bind"]> => ({
    "data-tile": id,
    onPointerDown: (event) => {
      if (event.pointerType !== "mouse" || event.button !== 0 || kept(event.target)) return;
      begin(id, event.currentTarget, { x: event.clientX, y: event.clientY }, true, event.pointerId);
    },
    onPointerMove: (event) => {
      const going = live.current;
      if (event.pointerType !== "mouse" || going === null || !going.byMove) return;
      const at = { x: event.clientX, y: event.clientY };
      last.current = at;
      if (going.armed) {
        place(at);
        return;
      }
      if (Math.hypot(at.x - going.start.x, at.y - going.start.y) > MOUSE_SLOP) arm();
    },
    onPointerUp: (event) => {
      if (event.pointerType === "mouse") end();
    },
    onPointerCancel: (event) => {
      if (event.pointerType === "mouse") end();
    },
    onLostPointerCapture: (event) => {
      if (event.pointerType === "mouse") end();
    },
    // Android's long press is ~500ms against this hold's 400, so the two race.
    onContextMenu: (event) => {
      if (live.current !== null) event.preventDefault();
    },
    // The drop must not also open the picture it dropped.
    onClickCapture: (event) => {
      if (!suppress.current) return;
      suppress.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
    // A native drag of the picture would land on the composer's own file drop and attach it twice.
    onDragStart: (event) => event.preventDefault(),
    onKeyDown: (event) => onKey(index, event),
  });

  return {
    listRef,
    dragging: move === null ? null : (latest.current[move.from]?.id ?? null),
    sliding: move !== null,
    shiftFor,
    announcement,
    bind,
  };
}
