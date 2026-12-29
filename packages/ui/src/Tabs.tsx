import { useRef, type ReactNode } from "react";
import { Dot } from "./Dot.js";

export interface TabItem<T extends string> {
  value: T;
  label: string;
  count?: number;
  /** Something changed under this tab since it was last shown. */
  dot?: boolean;
}

/** What the page shows one of: a line of names, the chosen one underlined. The panel it controls is the holder's, and says `aria-labelledby` of the tab's id. */
export function Tabs<T extends string>({
  label,
  items,
  value,
  onChange,
  idOf,
}: {
  label: string;
  items: readonly TabItem<T>[];
  value: T;
  onChange: (next: T) => void;
  idOf?: (value: T) => string;
}): ReactNode {
  const list = useRef<HTMLDivElement | null>(null);
  const move = (from: number, step: number): void => {
    const next = items[(from + step + items.length) % items.length];
    if (next === undefined) return;
    onChange(next.value);
    list.current?.querySelector<HTMLElement>(`[data-value="${CSS.escape(next.value)}"]`)?.focus();
  };
  return (
    <div ref={list} role="tablist" aria-label={label} className="flex min-w-0 gap-1 overflow-x-auto border-b border-edge">
      {items.map((item, index) => {
        const chosen = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            id={idOf?.(item.value)}
            aria-selected={chosen}
            data-value={item.value}
            tabIndex={chosen ? 0 : -1}
            onClick={() => onChange(item.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight") (event.preventDefault(), move(index, 1));
              else if (event.key === "ArrowLeft") (event.preventDefault(), move(index, -1));
            }}
            className="tap no-focus-ring -mb-px inline-flex h-9 shrink-0 items-center gap-1 border-b-2 border-transparent px-4 text-sm font-medium text-muted hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus aria-selected:border-brand aria-selected:text-fg [@media(pointer:coarse)]:h-11"
          >
            {item.label}
            {item.count !== undefined && <span className="text-xs text-faint tabular-nums">{item.count}</span>}
            {item.dot === true && (
              <span className="flex items-center">
                <span className="sr-only">changed</span>
                <Dot />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
