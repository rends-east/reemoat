import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { currentLayers, shortcutsEnabled } from "../../ui/overlay";
import { kept, rangeOf } from "../board/select";
import { useStable } from "./context";

export interface Selection {
  /** Null while nothing is being selected. */
  chosen: ReadonlySet<string> | null;
  /** The tasks drawn now, in the order drawn; the layout on screen says them. */
  order: MutableRefObject<() => string[]>;
  start(): void;
  done(): void;
  toggle(id: string): void;
  /** Everything between where the range began and here, on top of what was chosen then. */
  extend(id: string, from?: string): void;
  add(ids: readonly string[]): void;
}

export function useSelection(present: ReadonlySet<string>, writes: boolean): Selection {
  const [held, setHeld] = useState<ReadonlySet<string> | null>(null);
  const anchor = useRef<{ id: string; base: ReadonlySet<string> } | null>(null);
  const order = useRef<() => string[]>(() => []);
  // What is gone, unseen or filtered out leaves the selection for good.
  const chosen = writes && held !== null ? kept(held, present) : null;
  useEffect(() => {
    if (chosen !== null && chosen !== held) setHeld(chosen);
  }, [chosen, held]);
  const calls = useStable({
    start: (): void => setHeld(new Set()),
    done: (): void => {
      setHeld(null);
      anchor.current = null;
    },
    toggle: (id: string): void => {
      const next = new Set(chosen);
      if (!next.delete(id)) next.add(id);
      anchor.current = { id, base: next };
      setHeld(next);
    },
    extend: (id: string, from?: string): void => {
      anchor.current ??= { id: from ?? id, base: new Set(chosen) };
      setHeld(new Set([...anchor.current.base, ...rangeOf(order.current(), anchor.current.id, id)]));
    },
    add: (ids: readonly string[]): void => setHeld(new Set([...(chosen ?? []), ...ids])),
  });
  const selecting = chosen !== null;
  useEffect(() => {
    if (!selecting) return;
    const escape = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape" && shortcutsEnabled(currentLayers())) calls.done();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [selecting, calls]);
  return { chosen, order, ...calls };
}
