import { useEffect, useRef, type ReactNode } from "react";
import type { IconType } from "./Button.js";
import { useControlSize, type ControlSize } from "./controlSize.js";
import { Icon } from "./Icon.js";
import { tapPad } from "./tapGrow.js";

export interface SegmentItem<T extends string> {
  value: T;
  label: string;
  icon?: IconType;
  count?: number;
  disabled?: boolean;
}

// The track is 36 or 32 and its items 32 or 28, for the 2px of ground round them; the finger hits 44 by the items' own pads.
const ITEM_H = { sm: "h-7", md: "h-8" } as const;

/** One of a few, side by side (`fill`: sharing the holder's width equally), all shown, on a raised ground with the chosen one lifted off it: a radio group the arrow keys walk. */
export function Segments<T extends string>({
  label,
  items,
  value,
  onChange,
  size,
  fill = false,
}: {
  label: string;
  items: readonly SegmentItem<T>[];
  value: T;
  onChange: (next: T) => void;
  size?: ControlSize;
  fill?: boolean;
}): ReactNode {
  const height = useControlSize(size);
  const group = useRef<HTMLDivElement | null>(null);
  // A track that does not fit scrolls in one line, and the chosen item is brought into view.
  useEffect(() => {
    const box = group.current;
    const item = box?.querySelector<HTMLElement>("[aria-checked=true]");
    if (box === null || box === undefined || item === null || item === undefined || box.scrollWidth <= box.clientWidth) return;
    box.scrollLeft = item.offsetLeft - (box.clientWidth - item.offsetWidth) / 2;
  }, [value]);
  const move = (from: number, step: number): void => {
    for (let i = 1; i <= items.length; i++) {
      const next = items[(from + step * i + items.length * i) % items.length];
      if (next === undefined || next.disabled === true) continue;
      onChange(next.value);
      group.current?.querySelector<HTMLElement>(`[data-value="${CSS.escape(next.value)}"]`)?.focus();
      return;
    }
  };
  return (
    <div ref={group} role="radiogroup" aria-label={label} className={`max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [@media(pointer:coarse)]:-my-1 [@media(pointer:coarse)]:py-1 ${fill ? "w-full" : "w-fit"}`}>
      <div className="flex w-full min-w-fit flex-nowrap gap-0.5 rounded-capsule bg-fill p-0.5">
      {items.map((item, index) => {
        const chosen = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="radio"
            aria-checked={chosen}
            data-value={item.value}
            tabIndex={chosen ? 0 : -1}
            disabled={item.disabled}
            onClick={() => onChange(item.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight" || event.key === "ArrowDown") (event.preventDefault(), move(index, 1));
              else if (event.key === "ArrowLeft" || event.key === "ArrowUp") (event.preventDefault(), move(index, -1));
            }}
            className={`tap relative ${tapPad(32)} inline-flex items-center justify-center gap-1 rounded-capsule text-xs ${fill ? "min-w-fit flex-1 px-1" : "shrink-0 px-3"} font-medium disabled:opacity-40 ${ITEM_H[height]} ${chosen ? "bg-thumb text-fg shadow-sm" : "text-muted hover:text-fg"}`}
          >
            {item.icon !== undefined && <Icon as={item.icon} size={14} />}
            <span className="truncate">{item.label}</span>
            {item.count !== undefined && <span className="text-faint tabular-nums">{item.count}</span>}
          </button>
        );
      })}
      </div>
    </div>
  );
}
