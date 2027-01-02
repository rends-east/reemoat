import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type TransitionEvent } from "react";
import type { IconType } from "./Button.js";
import { Icon } from "./Icon.js";
import { TAB_BOX, TAB_INK, TAB_WORD } from "./Tabs.js";
import { TAB_RING } from "./tabRing.js";
import { UnreadCount } from "./UnreadCount.js";

export interface ChoiceItem<T extends string> {
  value: T;
  label: string;
  icon: IconType;
  name?: string;
  figure?: number;
  href?: string;
  over?: boolean;
}

const REST = "1rem";

export function Choices<T extends string>({ label, items, value, onChange, bare = false }: { label: string; items: readonly ChoiceItem<T>[]; value: T; onChange: (next: T) => void; bare?: boolean }): ReactNode {
  const list = useRef<HTMLDivElement | null>(null);
  const move = (from: number, step: number): void => {
    const next = items[(from + step + items.length) % items.length];
    if (next === undefined) return;
    onChange(next.value);
    list.current?.querySelector<HTMLElement>(`[data-value="${CSS.escape(next.value)}"]`)?.focus();
  };
  return (
    <div ref={list} role="tablist" aria-label={label} className={`flex gap-x-4 ${bare ? "shrink-0 self-stretch overflow-visible!" : "min-w-0 items-center overflow-x-clip pl-2 [@media(pointer:coarse)]:pr-2"}`}>
      {items.map((item, index) => (
        <Choice key={item.value} bare={bare} item={item} chosen={item.value === value} onPress={() => onChange(item.value)} onKey={(step) => move(index, step)} />
      ))}
    </div>
  );
}

function Choice<T extends string>({ item, chosen, bare, onPress, onKey }: { item: ChoiceItem<T>; chosen: boolean; bare: boolean; onPress: () => void; onKey: (step: number) => void }): ReactNode {
  const word = useRef<HTMLSpanElement | null>(null);
  const [wide, setWide] = useState(0);
  const [was, setWas] = useState(chosen);
  const [moving, setMoving] = useState(false);
  if (was !== chosen) {
    setWas(chosen);
    setMoving(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }
  useLayoutEffect(() => {
    const span = word.current;
    if (span === null) return;
    const read = (): void => setWide(Math.ceil(span.getBoundingClientRect().width));
    read();
    const watch = new ResizeObserver(read);
    watch.observe(span);
    return () => watch.disconnect();
  }, []);
  const Tag = item.href === undefined ? "button" : "a";
  return (
    <Tag
      {...(item.href === undefined ? { type: "button" as const } : { href: item.href })}
      role="tab"
      aria-selected={chosen}
      aria-label={item.name ?? item.label}
      title={item.label}
      data-value={item.value}
      tabIndex={chosen ? 0 : -1}
      style={{ width: chosen ? `max(${REST}, ${wide}px)` : REST }}
      onTransitionEnd={(event: TransitionEvent) => {
        if (event.target === event.currentTarget && event.propertyName === "width") setMoving(false);
      }}
      onClick={(event: MouseEvent) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        if (!chosen) onPress();
      }}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key === "ArrowRight" || event.key === "ArrowDown") (event.preventDefault(), onKey(1));
        else if (event.key === "ArrowLeft" || event.key === "ArrowUp") (event.preventDefault(), onKey(-1));
      }}
      className={`tap ${TAB_RING} shrink-0 ${TAB_BOX} ${bare ? "h-full min-h-9 translate-y-px" : "h-7 [@media(pointer:coarse)]:h-9"} [@media(pointer:coarse)]:min-h-11 ${moving ? "transition-[width]! duration-260! ease-[cubic-bezier(0.2,0,0,1)]! motion-reduce:transition-none!" : ""} ${
        chosen ? "text-fg" : "text-muted hover:text-fg"
      } ${item.over === true ? "rounded-md outline-2 outline-edge-strong" : ""}`}
    >
      <span aria-hidden="true" className={`absolute top-0 ${bare ? "bottom-0" : "-bottom-0.5"} left-0 flex items-center transition-opacity motion-reduce:transition-none ${chosen ? "opacity-0 duration-90 ease-out" : "delay-30 duration-0"}`}>
        <Icon as={item.icon} size={16} />
      </span>
      <span aria-hidden="true" className={`pointer-events-none absolute top-0 ${bare ? "bottom-0" : "-bottom-0.5"} left-0 flex items-center motion-reduce:transition-none! ${
        chosen ? `-right-6 overflow-hidden mask-r-from-[calc(100%-24px)] ${moving ? "[transition:right_260ms_cubic-bezier(0.2,0,0,1),opacity_260ms_linear]" : ""}` : "right-0 opacity-0 transition-opacity duration-90 ease-[cubic-bezier(0,0,0,1)]"
      }`}>
        <span ref={word} className={`flex shrink-0 items-center gap-x-1 whitespace-nowrap ${TAB_WORD}`}>
          {item.label}
          {item.figure !== undefined && item.figure > 0 && <UnreadCount>{item.figure}</UnreadCount>}
        </span>
      </span>
      <span data-choice-line="" aria-hidden="true" className={`pointer-events-none absolute -bottom-0.5 left-0 border-b-2 ${TAB_INK} ${moving && chosen ? "transition-[width] duration-260 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none" : ""} ${chosen ? "w-full" : "w-0"}`} />
    </Tag>
  );
}
