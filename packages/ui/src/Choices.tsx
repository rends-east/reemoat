import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { IconType } from "./Button.js";
import { Icon } from "./Icon.js";
import { UnreadCount } from "./UnreadCount.js";

export interface ChoiceItem<T extends string> {
  value: T;
  label: string;
  icon: IconType;
  /** What a screen reader hears in place of `label`. */
  name?: string;
  /** What waits there, after the word of the chosen one. */
  figure?: number;
}

const REST = 28;
const SIDE = 16;

/** One of a few, side by side, each 28 high with 4 between: the chosen one opens into its name on a ground, the others are an icon alone; only a choice moves anything, and only by width. */
export function Choices<T extends string>({ label, items, value, onChange }: { label: string; items: readonly ChoiceItem<T>[]; value: T; onChange: (next: T) => void }): ReactNode {
  const list = useRef<HTMLDivElement | null>(null);
  const move = (from: number, step: number): void => {
    const next = items[(from + step + items.length) % items.length];
    if (next === undefined) return;
    onChange(next.value);
    list.current?.querySelector<HTMLElement>(`[data-value="${CSS.escape(next.value)}"]`)?.focus();
  };
  return (
    <div ref={list} role="tablist" aria-label={label} className="flex shrink-0 items-center gap-x-1">
      {items.map((item, index) => (
        <Choice key={item.value} item={item} chosen={item.value === value} onPress={() => onChange(item.value)} onKey={(step) => move(index, step)} />
      ))}
    </div>
  );
}

function Choice<T extends string>({ item, chosen, onPress, onKey }: { item: ChoiceItem<T>; chosen: boolean; onPress: () => void; onKey: (step: number) => void }): ReactNode {
  const word = useRef<HTMLSpanElement | null>(null);
  const [wide, setWide] = useState(0);
  useLayoutEffect(() => {
    const span = word.current;
    if (span === null) return;
    const read = (): void => setWide(Math.ceil(span.getBoundingClientRect().width) + SIDE);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(span);
    return () => watch.disconnect();
  }, []);
  return (
    <button
      type="button"
      role="tab"
      aria-selected={chosen}
      aria-label={item.name ?? item.label}
      title={item.label}
      data-value={item.value}
      tabIndex={chosen ? 0 : -1}
      style={{ width: chosen ? Math.max(wide, REST) : REST }}
      onClick={() => {
        if (!chosen) onPress();
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight" || event.key === "ArrowDown") (event.preventDefault(), onKey(1));
        else if (event.key === "ArrowLeft" || event.key === "ArrowUp") (event.preventDefault(), onKey(-1));
      }}
      className={`tap no-focus-ring relative h-7 shrink-0 overflow-hidden rounded-full transition-[width,background-color] duration-160 ease-out focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none [@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:-inset-x-2 [@media(pointer:coarse)]:after:-inset-y-2 [@media(pointer:coarse)]:after:content-[''] ${
        chosen ? "bg-raised text-fg" : "text-muted hover:text-fg"
      }`}
    >
      <span aria-hidden="true" className={`absolute inset-y-0 left-2 flex items-center transition-opacity duration-160 ease-out motion-reduce:transition-none ${chosen ? "opacity-0" : "opacity-100"}`}>
        <Icon as={item.icon} size={16} />
      </span>
      <span ref={word} aria-hidden="true" className={`absolute inset-y-0 left-2 flex items-center gap-x-1 text-sm font-medium whitespace-nowrap transition-opacity duration-160 ease-out motion-reduce:transition-none ${chosen ? "opacity-100" : "opacity-0"}`}>
        {item.label}
        {item.figure !== undefined && item.figure > 0 && <UnreadCount>{item.figure}</UnreadCount>}
      </span>
    </button>
  );
}
