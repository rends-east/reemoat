import type { ReactNode } from "react";

export function Toggles<T extends string>({ label, items, on, onToggle }: { label: string; items: readonly { value: T; label: string; name?: string }[]; on: readonly T[]; onToggle: (value: T) => void }): ReactNode {
  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-wrap justify-end gap-1">
      {items.map((item) => {
        const chosen = on.includes(item.value);
        return (
          <button
            key={item.value}
            type="button"
            aria-pressed={chosen}
            aria-label={item.name ?? item.label}
            title={item.name}
            onClick={() => onToggle(item.value)}
            className={`tap press relative inline-flex size-7 shrink-0 [@media(pointer:coarse)]:size-9 items-center justify-center rounded-full text-2xs font-medium ${chosen ? "bg-brand text-on-brand" : "text-muted [@media(hover:hover)]:hover:bg-fill"}`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
