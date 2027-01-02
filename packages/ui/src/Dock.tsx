import { useRef, useState, type ComponentType, type KeyboardEvent, type ReactNode } from "react";
import { DARK_EDGE } from "./layers.js";

export interface DockItem {
  key: string;
  label: string;
  sign?: string;
  icon: ComponentType<{ size?: number | string; className?: string }>;
  on?: boolean;
  expanded?: boolean;
  onPress: (anchor: HTMLButtonElement) => void;
}

export function Docked({ slot, children }: { slot: (node: HTMLElement | null) => void; children: ReactNode }): ReactNode {
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      {children}
      <div ref={slot} className="pointer-events-none absolute right-[var(--bar,0px)] bottom-6 left-0 z-20 flex justify-center px-2 [@media(pointer:coarse)]:[:has(>div_:is(textarea,input,[contenteditable=true]):focus)>&]:bottom-4" />
    </div>
  );
}

export function Dock({ label, items, hidden = false, onLeave, ref }: { label: string; items: readonly DockItem[]; hidden?: boolean; onLeave: () => void; ref?: (node: HTMLDivElement | null) => void }): ReactNode {
  const [at, setAt] = useState(0);
  const own = useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (event: KeyboardEvent): void => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : step !== 0 ? (at + step + items.length) % items.length : null;
    if (next === null && event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    if (next === null) return onLeave();
    setAt(next);
    own.current[next]?.focus();
  };
  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label={label}
      data-tips="soon"
      onKeyDown={onKeyDown}
      onMouseDown={(event) => event.preventDefault()}
      className={`no-scrollbar pointer-events-auto flex max-w-full gap-1 overflow-x-auto overscroll-x-contain rounded-capsule bg-surface p-1 shadow-lg contrast-more:border contrast-more:border-edge-strong ${DARK_EDGE} ${hidden ? "invisible" : ""}`}
    >
      {items.map((item, index) => (
        <button
          key={item.key}
          ref={(node) => void (own.current[index] = node)}
          type="button"
          tabIndex={index === at ? 0 : -1}
          aria-label={item.label}
          title={item.label}
          data-tip-sign={item.sign}
          aria-pressed={item.expanded === undefined ? item.on === true : undefined}
          aria-haspopup={item.expanded === undefined ? undefined : "menu"}
          aria-expanded={item.expanded}
          data-on={item.on === true ? "" : undefined}
          onFocus={() => setAt(index)}
          onClick={(event) => item.onPress(event.currentTarget)}
          className="tap press relative inline-flex size-9 shrink-0 items-center justify-center rounded-full text-fg hover:bg-hover focus-visible:bg-hover aria-expanded:bg-chosen data-on:bg-chosen [@media(pointer:coarse)]:size-11"
        >
          <item.icon size={18} />
        </button>
      ))}
    </div>
  );
}
