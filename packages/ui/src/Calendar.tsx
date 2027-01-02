import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { ChevronLeftGlyph, ChevronRightGlyph } from "./glyphs.js";
import { ACT_WORD } from "./ActWord.js";
import { tapPad } from "./tapGrow.js";
import { Icon } from "./Icon.js";
import { useDismissible } from "./layers.js";
import { DAY_NUMBER, TODAY_LOOK, WEEKDAY_LOOK } from "./dayLook.js";
import { type Span, addDays, addMonths, addYears, dayLabel, firstWeekday, monthGridFrom, monthShort, monthTitle, nextWeek, parseDay, weekEndFrom, weekStartFrom, weekdayNames } from "./days.js";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

const ARROW = `tap press inline-flex size-8 shrink-0 items-center justify-center relative rounded-full text-muted hover:bg-hover hover:text-fg ${tapPad(32, true)}`;
const CAPSULE = "tap press relative inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-full bg-fill px-2 text-xs font-medium text-fg hover:bg-fill-hover [@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:-inset-y-2 [@media(pointer:coarse)]:after:inset-x-0 [@media(pointer:coarse)]:after:content-['']";

const reduced = (): boolean => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Calendar({
  value,
  onPick,
  today,
  marks,
  range,
  clearable = false,
}: {
  value: string | null;
  onPick: (day: string | null) => void;
  today: string;
  marks?: ReadonlySet<string>;
  range?: Span;
  clearable?: boolean;
}): ReactNode {
  const start = value !== null && parseDay(value) !== null ? value : today;
  const [cursor, setCursor] = useState(start);
  const [choosing, setChoosing] = useState(false);
  const first = useMemo(firstWeekday, []);
  const grid = useRef<HTMLDivElement | null>(null);
  const moved = useRef(false);
  const slide = useRef(0);
  const swipe = useRef<number | null>(null);

  useDismissible("menu", () => setChoosing(false), choosing);

  useEffect(() => {
    if (value !== null && parseDay(value) !== null) setCursor(value);
  }, [value]);

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    grid.current?.querySelector<HTMLElement>("[data-cursor='true']")?.focus({ preventScroll: true });
  }, [cursor]);

  const month = parseDay(cursor);
  const monthIndex = month === null ? 0 : month.year * 12 + month.month;
  const shownMonth = useRef(monthIndex);
  useLayoutEffect(() => {
    const by = monthIndex - shownMonth.current;
    shownMonth.current = monthIndex;
    if (by === 0 || reduced() || grid.current === null || typeof grid.current.animate !== "function") return;
    grid.current.animate([{ transform: `translateX(${by > 0 ? 24 : -24}px)`, opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 200, easing: "ease-out" });
  }, [monthIndex]);

  const go = (next: string): void => {
    moved.current = grid.current?.contains(document.activeElement) === true;
    slide.current = 0;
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
      : event.key === "Home" ? weekStartFrom(cursor, first)
      : event.key === "End" ? weekEndFrom(cursor, first)
      : null;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    go(next);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    swipe.current = event.pointerType === "touch" ? event.clientX : null;
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const from = swipe.current;
    swipe.current = null;
    if (from === null) return;
    const by = event.clientX - from;
    if (Math.abs(by) > 48) go(addMonths(cursor, by < 0 ? 1 : -1));
  };

  const days = monthGridFrom(cursor, first);
  const names = weekdayNames(first);
  const label = monthTitle(cursor);
  return (
    <div className="w-77 shrink-0" data-custom>
      <div className="flex h-8 items-center justify-between">
        <button type="button" aria-expanded={choosing} className="tap press inline-flex h-8 items-center gap-1 rounded-md text-base font-semibold text-fg" onClick={() => setChoosing(!choosing)}>
          <span aria-live="polite">{choosing ? month?.year : label}</span>
          <span className={`inline-flex text-muted transition-transform duration-200 ${choosing ? "rotate-90" : ""}`}>
            <Icon as={ChevronRightGlyph} size={14} />
          </span>
        </button>
        <div className="flex items-center">
          <button type="button" className={ARROW} aria-label={choosing ? "Previous year" : "Previous month"} onClick={() => go(choosing ? addYears(cursor, -1) : addMonths(cursor, -1))}>
            <Icon as={ChevronLeftGlyph} size={16} />
          </button>
          <button type="button" className={ARROW} aria-label={choosing ? "Next year" : "Next month"} onClick={() => go(choosing ? addYears(cursor, 1) : addMonths(cursor, 1))}>
            <Icon as={ChevronRightGlyph} size={16} />
          </button>
        </div>
      </div>
      {choosing ? (
        <div className="grid grid-cols-3 gap-y-2 pt-2" role="group" aria-label="Month">
          {Array.from({ length: 12 }, (_, at) => (
            <span key={at} className="flex justify-center">
              <button
                type="button"
                aria-pressed={month?.month === at + 1}
                autoFocus={month?.month === at + 1}
                onClick={() => {
                  const target = `${String(month?.year ?? 2000).padStart(4, "0")}-${String(at + 1).padStart(2, "0")}-01`;
                  go(addDays(target, Math.min((month?.date ?? 1) - 1, 27)));
                  setChoosing(false);
                }}
                className={`tap press inline-flex h-11 w-24 items-center justify-center rounded-full text-base ${month?.month === at + 1 ? "bg-brand font-semibold text-on-brand hover:bg-brand-hover active:bg-brand-press" : "text-fg hover:bg-hover"}`}
              >
                {monthShort(at + 1)}
              </button>
            </span>
          ))}
          <span className="col-span-3 h-px" />
        </div>
      ) : (
        <div onPointerDown={onPointerDown} onPointerUp={onPointerUp} className="pt-2">
          <div ref={grid} role="grid" aria-label={label} onKeyDown={onKeyDown}>
            <div role="row" className="grid grid-cols-7">
              {names.map((name, at) => (
                <span key={name} role="columnheader" aria-label={WEEKDAYS[(first + at) % 7]} className={`h-6 ${WEEKDAY_LOOK}`}>
                  {name}
                </span>
              ))}
            </div>
            {Array.from({ length: 6 }, (_, row) => row).filter((row) => days.slice(row * 7, row * 7 + 7).some((day) => parseDay(day)?.month === month?.month)).map((row) => (
              <div key={row} role="row" className="grid grid-cols-7">
                {days.slice(row * 7, row * 7 + 7).map((day) => {
                  const parsed = parseDay(day);
                  if (parsed?.month !== month?.month) return <span key={day} role="gridcell" className="h-10 [@media(pointer:coarse)]:h-11" />;
                  const chosen = day === value || day === range?.start || day === range?.due;
                  const from = range?.start ?? null;
                  const to = range?.due ?? null;
                  const spanned = from !== null && to !== null && from < to && day >= from && day <= to;
                  const here = day === today;
                  const marked = marks?.has(day) === true;
                  return (
                    <span key={day} role="gridcell" aria-selected={chosen} className="relative flex h-10 items-center justify-center [@media(pointer:coarse)]:h-11">
                      {spanned && <span aria-hidden data-span className={`absolute inset-y-0.5 bg-brand-soft ${day === from ? "left-1/2" : "left-0"} ${day === to ? "right-1/2" : "right-0"}`} />}
                      <button
                        type="button"
                        tabIndex={day === cursor ? 0 : -1}
                        data-cursor={day === cursor}
                        aria-label={dayLabel(day)}
                        aria-current={here ? "date" : undefined}
                        onClick={() => onPick(day)}
                        className={`tap press relative inline-flex size-9 items-center justify-center ${DAY_NUMBER} ${
                          chosen
                            ? "bg-brand font-semibold text-on-brand hover:bg-brand-hover active:bg-brand-press"
                            : `${here ? TODAY_LOOK : "text-fg hover:bg-hover"}`
                        }`}
                      >
                        {parsed?.date}
                        {marked && <span aria-hidden className={`absolute bottom-1 size-1 rounded-full ${chosen ? "bg-on-brand" : "bg-brand"}`} />}
                      </button>
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-edge pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={CAPSULE} onClick={() => onPick(today)}>Today</button>
            <button type="button" className={CAPSULE} onClick={() => onPick(addDays(today, 1))}>Tomorrow</button>
            <button type="button" className={CAPSULE} onClick={() => onPick(nextWeek(today))}>Next week</button>
          </div>
          {(value !== null || clearable) && (
            <button type="button" className={`tap press inline-flex h-7 items-center rounded-md text-xs ${ACT_WORD}`} onClick={() => onPick(null)}>
              Clear
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
