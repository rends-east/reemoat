import type { ReactNode } from "react";
import { FIELD } from "../ui/bits";
import { DayField } from "../ui/kit/DayField";

/** A moment as `YYYY-MM-DDTHH:MM` or "": the day by the calendar, the time by the native field, both 36px tall. */
export function DayTime({ value, onChange, label }: { value: string; onChange: (next: string) => void; label: string }): ReactNode {
  const day = value.slice(0, 10) === "" ? null : value.slice(0, 10);
  const time = value.slice(11, 16);
  return (
    <div role="group" aria-label={label} className="flex items-center gap-2">
      <span className={`inline-flex min-w-0 flex-1 items-center hover:bg-raised has-[:focus-visible]:border-fg [&_button]:w-full [&_button]:outline-none ${FIELD}`}>
        <DayField bare value={day} label={`${label}, day`} placeholder="Pick a day" onChange={(next) => onChange(next === null ? "" : `${next}T${time === "" ? "09:00" : time}`)} />
      </span>
      <input
        type="time"
        aria-label={`${label}, time`}
        value={time}
        disabled={day === null}
        onChange={(event) => event.target.value !== "" && day !== null && onChange(`${day}T${event.target.value}`)}
        className={`w-32 shrink-0 disabled:opacity-60 ${FIELD}`}
      />
    </div>
  );
}
