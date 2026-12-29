import type { ReactNode } from "react";
import { tapPad } from "./tapGrow.js";

/** A few that are each on or off, all shown in one line: what is on has the chosen ground. */
export function Toggles<T extends string>({ label, items, on, onToggle }: { label: string; items: readonly { value: T; label: string; name?: string }[]; on: readonly T[]; onToggle: (value: T) => void }): ReactNode {
  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-wrap justify-between gap-1">
      {items.map((item) => {
        const chosen = on.includes(item.value);
        return (
          <button
            key={item.value}
            type="button"
            aria-pressed={chosen}
            aria-label={item.name ?? item.label}
            onClick={() => onToggle(item.value)}
            className={`tap press relative ${tapPad(32)} inline-flex h-8 min-w-9 flex-1 items-center justify-center rounded-capsule px-1 text-2xs font-medium ${chosen ? "bg-brand text-on-brand" : "bg-fill text-muted [@media(hover:hover)]:hover:bg-fill-press"}`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
