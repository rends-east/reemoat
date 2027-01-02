import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CHECKBOX_BOX } from "./Checkbox.js";

export const CELL_TD = "group/cell px-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

export function CellFace({ editable, children }: { editable: boolean; children: ReactNode }): ReactNode {
  if (!editable) return <>{children}</>;
  return <span data-cell-face="" className="flex min-h-7 min-w-0 cursor-pointer items-center rounded-sm whitespace-nowrap [@media(hover:hover)]:group-hover/cell:bg-chosen [@media(hover:hover)]:group-hover/cell:shadow-[0_0_0_0.25rem_var(--color-chosen)]">{children}</span>;
}

export function PressSign({ label, onPress, children }: { label: string; onPress: (at: HTMLElement) => void; children: ReactNode }): ReactNode {
  return (
    <button
      type="button"
      tabIndex={-1}
      data-sign=""
      aria-label={label}
      aria-haspopup="menu"
      onClick={(event) => {
        event.stopPropagation();
        onPress(event.currentTarget);
      }}
      className="tap press relative z-1 inline-flex min-h-5 max-w-full min-w-0 items-center gap-1 rounded-sm text-left [@media(hover:hover)]:hover:bg-hover [@media(hover:hover)]:hover:shadow-[0_0_0_0.25rem_var(--color-hover)]"
    >
      {children}
    </button>
  );
}

export function ChooseBox({ label, checked, choosing, outside = false, onPress }: { label: string; checked: boolean; choosing: boolean; outside?: boolean; onPress: (event: MouseEvent) => void }): ReactNode {
  return (
    <span
      data-choose=""
      onClick={(event) => {
        event.stopPropagation();
        onPress(event);
      }}
      onPointerDown={(event) => event.stopPropagation()}
      className={`absolute inset-y-0 cursor-pointer ${outside ? "-left-[0.4375rem] sm:-left-[1.1875rem]" : "left-[0.0625rem]"} z-1 flex w-3.5 items-center justify-center ${choosing || checked ? "" : "opacity-0 group-hover/row:opacity-100 has-[:focus-visible]:opacity-100 [@media(pointer:coarse)]:hidden"}`}
    >
      <input type="checkbox" tabIndex={-1} aria-label={label} checked={checked} readOnly className={`tap ${CHECKBOX_BOX} size-3!`} />
    </span>
  );
}

export function FootOver({ children }: { children: ReactNode }): ReactNode {
  const held = useRef<HTMLSpanElement | null>(null);
  const bar = useRef<HTMLDivElement | null>(null);
  const pane = useRef<HTMLElement | null>(null);
  const [box, setBox] = useState<{ left: number; width: number; bottom: number } | null>(null);
  useLayoutEffect(() => {
    let found: HTMLElement | null = held.current?.parentElement ?? null;
    while (found !== null && !/auto|scroll/.test(getComputedStyle(found).overflowY)) found = found.parentElement;
    const node = found ?? document.documentElement;
    pane.current = node;
    const read = (): void => {
      const at = node.getBoundingClientRect();
      setBox({ left: at.left, width: node.clientWidth, bottom: Math.max(0, window.innerHeight - at.bottom) });
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(node);
    window.addEventListener("resize", read);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", read);
    };
  }, []);
  const drawn = box !== null;
  useLayoutEffect(() => {
    const node = pane.current;
    const own = bar.current;
    if (node === null || own === null) return;
    const was = node.style.paddingBottom;
    const room = (): void => void (node.style.paddingBottom = `${own.offsetHeight}px`);
    room();
    const watch = new ResizeObserver(room);
    watch.observe(own);
    return () => {
      watch.disconnect();
      node.style.paddingBottom = was;
    };
  }, [drawn]);
  return (
    <>
      <span ref={held} hidden />
      {box !== null && createPortal(<div ref={bar} data-foot-over="" style={box} className="fixed z-30">{children}</div>, document.body)}
    </>
  );
}

export function SearchBand({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className="flex h-11 shrink-0">
      <div className="flex min-w-0 flex-1 items-center px-4">{children}</div>
    </div>
  );
}

export function SignRow({ children }: { children: ReactNode }): ReactNode {
  return <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">{children}</span>;
}

export function OverTitle({ title, children }: { title: string; children: ReactNode }): ReactNode {
  return (
    <div className="flex flex-col">
      <div className="relative z-1 grid pt-1 text-sm font-medium">
        <p aria-hidden="true" className="invisible line-clamp-3 wrap-anywhere [grid-area:1/1]">{title}</p>
        <div className="min-w-0 [grid-area:1/1]">{children}</div>
      </div>
    </div>
  );
}
