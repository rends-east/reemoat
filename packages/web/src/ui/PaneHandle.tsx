import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { PaneWidth } from "./paneWidth";

export function PaneHandle({
  pane,
  label,
  sign,
  className,
  style,
}: {
  pane: PaneWidth;
  label: string;
  sign: 1 | -1;
  className: string;
  style?: React.CSSProperties;
}): ReactNode {
  const [dragging, setDragging] = useState(false);
  const announced = useSyncExternalStore(pane.subscribe, pane.width);
  const latest = useRef(pane.clamp(Number.NaN));

  const apply = (px: number): void => {
    document.documentElement.style.setProperty(pane.prop, `${String(px)}px`);
  };
  const resolve = (): number =>
    pane.clamp(Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue(pane.prop)));
  const cached = useRef<number | null>(null);
  const declared = (): number => (cached.current ??= resolve());
  useEffect(() => {
    cached.current = null;
  }, [announced]);
  useEffect(() => {
    const forget = (): void => {
      cached.current = null;
    };
    window.addEventListener("resize", forget);
    return () => void window.removeEventListener("resize", forget);
  }, []);

  const from = useRef<{ id: number; x: number; width: number } | null>(null);
  const owns = (event: React.PointerEvent<HTMLDivElement>): boolean => from.current?.id === event.pointerId;
  const moved = useRef(false);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    if (from.current !== null) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    cached.current = null;
    const start = pane.width() ?? declared();
    from.current = { id: event.pointerId, x: event.clientX, width: start };
    latest.current = start;
    moved.current = false;
    setDragging(true);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    const origin = from.current;
    if (origin === null || origin.id !== event.pointerId) return;
    moved.current = true;
    latest.current = pane.clamp(origin.width + sign * (event.clientX - origin.x));
    apply(latest.current);
  };

  const finish = (commit: boolean): void => {
    if (from.current === null) return;
    from.current = null;
    setDragging(false);
    if (commit && moved.current) pane.setWidth(latest.current);
    const settled = pane.width();
    if (settled === null) document.documentElement.style.removeProperty(pane.prop);
    else apply(settled);
  };

  useEffect(
    () => () => {
      if (from.current === null) return;
      const settled = pane.width();
      if (settled === null) document.documentElement.style.removeProperty(pane.prop);
      else document.documentElement.style.setProperty(pane.prop, `${String(settled)}px`);
    },
    [pane],
  );

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (owns(event)) finish(true);
  };
  const onPointerCancel = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (owns(event)) finish(false);
  };
  const onLostPointerCapture = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (owns(event)) finish(false);
  };

  const step = (by: number): void => {
    pane.setWidth((pane.width() ?? declared()) + by);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const by = event.shiftKey ? 48 : 16;
    if (event.key === "ArrowLeft") step(-by * sign);
    else if (event.key === "ArrowRight") step(by * sign);
    else if (event.key === "Home") pane.reset();
    else return;
    event.preventDefault();
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={announced ?? declared()}
      aria-valuemin={pane.min}
      aria-valuemax={pane.max}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onLostPointerCapture}
      onDoubleClick={() => pane.reset()}
      onKeyDown={onKeyDown}
      className={`group cursor-col-resize touch-none ${className}`}
      style={style}
    >
      <div
        aria-hidden="true"
        className={`absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 transition-colors ${
          dragging ? "bg-edge-strong" : "bg-transparent group-hover:bg-edge-strong/60"
        }`}
      />
    </div>
  );
}
