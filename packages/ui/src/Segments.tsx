import type { KeyboardEvent, ReactNode } from "react";

export function Segments<T extends string>({ label, items, value, onChange }: { label: string; items: readonly { value: T; label: string }[]; value: T; onChange: (next: T) => void }): ReactNode {
  const move = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    event.stopPropagation();
    const at = items.findIndex((one) => one.value === value);
    const next = items[(at + (event.key === "ArrowRight" ? 1 : -1) + items.length) % items.length]!;
    const box = event.currentTarget;
    onChange(next.value);
    box.querySelector<HTMLElement>(`[data-value="${CSS.escape(next.value)}"]`)?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={move} className="flex gap-0.5 rounded-capsule bg-fill p-0.5">
      {items.map((one) => (
        <button
          key={one.value}
          type="button"
          role="radio"
          data-value={one.value}
          aria-checked={one.value === value}
          tabIndex={one.value === value ? 0 : -1}
          onClick={() => onChange(one.value)}
          className={`tap press flex h-6 min-w-0 flex-1 items-center justify-center rounded-capsule px-2 text-2xs whitespace-nowrap [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:text-xs ${one.value === value ? "bg-surface text-fg shadow-sm contrast-more:border contrast-more:border-edge-strong" : "text-muted hover:text-fg"}`}
        >
          {one.label}
        </button>
      ))}
    </div>
  );
}
