import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Icon } from "../bits";
import { addDays, addMonths, dayLabel, monthGrid, monthTitle, nextWeek, parseDay, weekEnd, weekStart } from "./days";

const HEAD = ["M", "T", "W", "T", "F", "S", "S"] as const;
const NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

const STEP = "tap press inline-flex min-h-9 min-w-9 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-fg [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11";
const SHORT = "tap press inline-flex min-h-9 items-center rounded-md px-2.5 text-xs font-medium text-muted hover:bg-raised hover:text-fg [@media(pointer:coarse)]:min-h-11";

/** A month from Monday. Arrows move a day or a week, PageUp and PageDown a month, Home and End the ends of the week. */
export function Calendar({
  value,
  onPick,
  today,
  marks,
}: {
  value: string | null;
  onPick: (day: string | null) => void;
  today: string;
  marks?: ReadonlySet<string>;
}): ReactNode {
  const start = value !== null && parseDay(value) !== null ? value : today;
  const [cursor, setCursor] = useState(start);
  const grid = useRef<HTMLDivElement | null>(null);
  const moved = useRef(false);

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    grid.current?.querySelector<HTMLElement>("[data-cursor='true']")?.focus({ preventScroll: true });
  }, [cursor]);

  const go = (next: string): void => {
    moved.current = grid.current?.contains(document.activeElement) === true;
    setCursor(next);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const next =
      event.key === "ArrowLeft" ? addDays(cursor, -1)
      : event.key === "ArrowRight" ? addDays(cursor, 1)
      : event.key === "ArrowUp" ? addDays(cursor, -7)
      : event.key === "ArrowDown" ? addDays(cursor, 7)
      : event.key === "PageUp" ? addMonths(cursor, -1)
      : event.key === "PageDown" ? addMonths(cursor, 1)
      : event.key === "Home" ? weekStart(cursor)
      : event.key === "End" ? weekEnd(cursor)
      : null;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    go(next);
  };

  const days = monthGrid(cursor);
  const month = parseDay(cursor)?.month;
  return (
    <div className="w-full" data-custom>
      <div className="flex items-center justify-between pb-1">
        <button type="button" className={STEP} aria-label="Previous month" onClick={() => go(addMonths(cursor, -1))}>
          <Icon as={ChevronLeft} size={16} />
        </button>
        <p className="text-sm font-semibold text-fg" aria-live="polite">
          {monthTitle(cursor)}
        </p>
        <button type="button" className={STEP} aria-label="Next month" onClick={() => go(addMonths(cursor, 1))}>
          <Icon as={ChevronRight} size={16} />
        </button>
      </div>
      <div ref={grid} role="grid" aria-label={monthTitle(cursor)} onKeyDown={onKeyDown}>
        <div role="row" className="grid grid-cols-7">
          {HEAD.map((letter, at) => (
            <span key={at} role="columnheader" aria-label={NAMES[at]} className="py-1 text-center text-2xs font-semibold text-faint">
              {letter}
            </span>
          ))}
        </div>
        {Array.from({ length: 6 }, (_, row) => (
          <div key={row} role="row" className="grid grid-cols-7">
            {days.slice(row * 7, row * 7 + 7).map((day) => {
              const chosen = day === value;
              const here = day === today;
              const other = parseDay(day)?.month !== month;
              const marked = marks?.has(day) === true;
              return (
                <span key={day} role="gridcell" aria-selected={chosen} className="flex justify-center">
                  <button
                    type="button"
                    tabIndex={day === cursor ? 0 : -1}
                    data-cursor={day === cursor}
                    aria-label={dayLabel(day)}
                    aria-current={here ? "date" : undefined}
                    onClick={() => onPick(day)}
                    className={`tap press relative inline-flex min-h-9 min-w-9 items-center justify-center rounded-md border text-sm tabular-nums [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-9 ${
                      chosen
                        ? "border-brand bg-brand font-medium text-on-brand"
                        : `${here ? "border-edge-strong" : "border-transparent"} ${other ? "text-faint" : "text-fg"} hover:bg-raised`
                    }`}
                  >
                    {parseDay(day)?.date}
                    {marked && <span aria-hidden className={`absolute bottom-1 size-1 rounded-full ${chosen ? "bg-on-brand" : "bg-brand"}`} />}
                  </button>
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-1 border-t border-edge pt-1.5">
        <button type="button" className={SHORT} onClick={() => onPick(today)}>
          Today
        </button>
        <button type="button" className={SHORT} onClick={() => onPick(addDays(today, 1))}>
          Tomorrow
        </button>
        <button type="button" className={SHORT} onClick={() => onPick(nextWeek(today))}>
          Next week
        </button>
        {value !== null && (
          <button type="button" className={`${SHORT} ml-auto`} onClick={() => onPick(null)}>
            Clear
          </button>
        )}
      </div>
    </div>
  );
}
