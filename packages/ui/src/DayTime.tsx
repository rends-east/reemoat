import type { ReactNode } from "react";
import { DayField } from "./DayField.js";
import { TimeField } from "./TimeField.js";

/** A moment as `YYYY-MM-DDTHH:MM` or "": the day by the calendar and the time by two wheels, two capsules side by side, neither stretched. */
export function DayTime({ value, onChange, label }: { value: string; onChange: (next: string) => void; label: string }): ReactNode {
  const day = value.slice(0, 10) === "" ? null : value.slice(0, 10);
  const time = value.slice(11, 16);
  return (
    <div role="group" aria-label={label} className="flex items-center gap-2">
      <DayField look="capsule" value={day} label={`${label}, day`} placeholder="Pick a day" onChange={(next) => onChange(next === null ? "" : `${next}T${time === "" ? "09:00" : time}`)} />
      <TimeField value={time} label={`${label}, time`} disabled={day === null} onChange={(next) => day !== null && onChange(`${day}T${next}`)} />
    </div>
  );
}
