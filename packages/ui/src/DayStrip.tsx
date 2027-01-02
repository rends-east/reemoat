import { useMemo, type ReactNode } from "react";
import { DAY_NUMBER, TODAY_LOOK } from "./dayLook.js";
import { addDays, parseDay, weekday, weekdayNames } from "./days.js";

export function DayStrip({ first, count, today, dayWidth, tail }: { first: string; count: number; today: string; dayWidth: number; tail?: ReactNode }): ReactNode {
  const days = useMemo(() => Array.from({ length: count }, (_, at) => addDays(first, at)), [first, count]);
  const words = weekdayNames(0);
  return (
    <div className="flex">
      {days.map((day) => {
        const here = day === today;
        const rest = weekday(day) > 4 ? "opacity-65" : "";
        return (
          <span key={day} aria-current={here ? "date" : undefined} className="flex shrink-0 flex-col items-center gap-1" style={{ width: dayWidth }}>
            <span className={`h-4 text-2xs leading-4 text-faint ${rest}`}>{words[weekday(day)]}</span>
            <span className={`relative flex size-7 items-center justify-center ${DAY_NUMBER} ${here ? TODAY_LOOK : `text-fg ${rest}`}`}>
              {parseDay(day)?.date}
              {here && tail}
            </span>
          </span>
        );
      })}
    </div>
  );
}
