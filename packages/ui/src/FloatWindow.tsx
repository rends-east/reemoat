import { useRef, type PointerEvent, type ReactNode, type Ref } from "react";
import { ControlLine } from "./controlSize.js";

export const WINDOW_MIN = { width: 320, height: 360 } as const;

/** A window over the page, standing by its lower right corner; its size is pulled by the upper left one. It lies under menus and dialogs. */
export function FloatWindow({
  label,
  width,
  height,
  wide = false,
  onResize,
  onEscape,
  head,
  ref,
  children,
}: {
  label: string;
  width: number;
  height: number;
  /** Over most of the page, whatever size was pulled. */
  wide?: boolean;
  onResize: (width: number, height: number) => void;
  /** Escape with the focus inside and nothing else having taken it. */
  onEscape: (box: HTMLElement) => void;
  head: ReactNode;
  ref?: Ref<HTMLDivElement>;
  children: ReactNode;
}): ReactNode {
  const from = useRef<{ x: number; y: number; width: number; height: number } | null>(null);
  const size = (w: number, h: number): void => onResize(Math.max(WINDOW_MIN.width, Math.round(w)), Math.max(WINDOW_MIN.height, Math.round(h)));
  const grab = (event: PointerEvent<HTMLDivElement>): void => {
    const box = event.currentTarget.parentElement!.getBoundingClientRect();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    from.current = { x: event.clientX, y: event.clientY, width: box.width, height: box.height };
  };
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={label}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.stopPropagation();
        onEscape(event.currentTarget);
      }}
      style={{ width: wide ? "min(720px, calc(100vw - 32px))" : `min(${width}px, calc(100vw - 32px))`, height: wide ? "calc(100dvh - 60px)" : `min(${height}px, calc(100dvh - 60px))` }}
      className="animate-rise fixed right-4 bottom-11 z-30 flex min-h-0 flex-col"
    >
      {!wide && (
        <div
          role="separator"
          aria-label="Window size"
          tabIndex={0}
          onPointerDown={grab}
          onPointerMove={(event) => {
            const at = from.current;
            if (at !== null) size(at.width + at.x - event.clientX, at.height + at.y - event.clientY);
          }}
          onPointerUp={() => (from.current = null)}
          onKeyDown={(event) => {
            const step = { ArrowLeft: [16, 0], ArrowRight: [-16, 0], ArrowUp: [0, 16], ArrowDown: [0, -16] }[event.key];
            if (step === undefined) return;
            event.preventDefault();
            size(width + step[0]!, height + step[1]!);
          }}
          className="absolute -top-1 -left-1 z-10 size-5 cursor-nwse-resize touch-none rounded-full focus-visible:bg-edge-strong"
        />
      )}
      {/* Clipped inside, so that the corner to pull by is not clipped with it. */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-sheet border border-edge bg-page shadow-2xl contrast-more:border-edge-strong">
        <ControlLine size="sm">
          <div className="flex h-12 shrink-0 items-center gap-x-1 border-b border-edge px-2">{head}</div>
        </ControlLine>
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      </div>
    </div>
  );
}
