import { useRef, type ReactNode } from "react";
import { Check } from "lucide-react";
import { tapPad } from "./tapGrow.js";

export interface Swatch<T extends string> {
  value: T;
  /** The colour's name, for a reader of the screen and as a tooltip. */
  name: string;
  /** A CSS colour, usually a `var(--color-…)`. */
  color: string;
}

/** One row of round swatches of 24, 8 apart (44 to press under a finger); the chosen one has a check. A radio group the arrow keys walk. */
export function Swatches<T extends string>({ label, items, value, onChange }: { label: string; items: readonly Swatch<T>[]; value: T; onChange: (next: T) => void }): ReactNode {
  const group = useRef<HTMLDivElement | null>(null);
  const move = (from: number, step: number): void => {
    const next = items[(from + step + items.length) % items.length];
    if (next === undefined) return;
    onChange(next.value);
    group.current?.querySelectorAll<HTMLElement>('[role="radio"]')[(from + step + items.length) % items.length]?.focus();
  };
  return (
    <div ref={group} role="radiogroup" aria-label={label} className="flex flex-wrap items-center gap-2">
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
            style={{ backgroundColor: one.color }}
            className={`tap press relative flex size-6 shrink-0 items-center justify-center rounded-full text-on-brand ${tapPad(24, true)}`}
          >
            {chosen && <Check size={14} strokeWidth={3} aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}
