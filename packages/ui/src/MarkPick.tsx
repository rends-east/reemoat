import { useRef, type ReactNode } from "react";
import { tapPad } from "./tapGrow.js";

export interface MarkItem<T extends string> {
  value: T;
  /** For a reader of the screen and as a tooltip. */
  name: string;
  /** A drawing of 20, or a short word for the one that has none of its own. */
  mark: ReactNode;
}

/** One of a few drawn marks, each 36 (44 to press under a finger), the chosen one on a ground: a radio group the arrow keys walk. */
export function MarkPick<T extends string>({ label, items, value, onChange }: { label: string; items: readonly MarkItem<T>[]; value: T; onChange: (next: T) => void }): ReactNode {
  const group = useRef<HTMLDivElement | null>(null);
  const move = (from: number, step: number): void => {
    const to = (from + step + items.length) % items.length;
    const next = items[to];
    if (next === undefined) return;
    onChange(next.value);
    group.current?.querySelectorAll<HTMLElement>('[role="radio"]')[to]?.focus();
  };
  return (
    <div ref={group} role="radiogroup" aria-label={label} className="flex flex-wrap items-center">
      {items.map((one, at) => {
        const chosen = one.value === value;
        return (
          <button
            key={one.value}
            type="button"
            role="radio"
            aria-checked={chosen}
            aria-label={one.name}
            title={one.name}
            tabIndex={chosen ? 0 : -1}
            onClick={() => onChange(one.value)}
            onKeyDown={(event) => {
              const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
              if (step === 0) return;
              event.preventDefault();
              move(at, step);
            }}
            className={`tap press relative flex h-9 min-w-9 shrink-0 items-center justify-center rounded-md px-2 text-xs font-medium ${tapPad(36)} ${chosen ? "bg-raised text-fg ring-1 ring-edge-strong ring-inset" : "text-muted [@media(hover:hover)]:hover:bg-fill"}`}
          >
            {one.mark}
          </button>
        );
      })}
    </div>
  );
}
