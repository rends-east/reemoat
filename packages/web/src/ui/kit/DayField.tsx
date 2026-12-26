import { useRef, useState, type ReactNode } from "react";
import { Icon } from "../bits";
import { Calendar } from "./Calendar";
import { dayText, isDay, todayOf } from "./days";
import { Popover } from "./Popover";
import { CalendarDays } from "lucide-react";

/** A day as quiet text until touched; a press opens the month at the button. Days are `YYYY-MM-DD` strings. */
export function DayField({
  value,
  onChange,
  label,
  placeholder = "Set date",
  disabled = false,
  tone = "normal",
  bare = false,
}: {
  value: string | null;
  onChange: (next: string | null) => void;
  label: string;
  placeholder?: string;
  disabled?: boolean;
  tone?: "normal" | "late";
  bare?: boolean;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const today = todayOf(new Date());
  const day = value !== null && isDay(value) ? value : null;
  const ink = day === null ? "text-faint" : tone === "late" ? "text-danger" : "text-fg";
  const ground = bare ? "" : "-mx-2 px-2 min-h-9 [@media(pointer:coarse)]:min-h-11 hover:bg-raised focus-visible:bg-raised aria-expanded:bg-raised";
  return (
    <>
      <button
        ref={button}
        type="button"
        disabled={disabled}
        onClick={() => setOpen(!open)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${day === null ? "none" : dayText(day, today)}`}
        className={`tap press inline-flex ${bare ? "max-w-full" : "max-w-[calc(100%+1rem)]"} items-center gap-1.5 rounded-md text-left text-sm whitespace-nowrap ${ground} ${
          disabled ? "text-muted" : ink
        } disabled:pointer-events-none`}
      >
        {day === null && !bare && <Icon as={CalendarDays} size={14} className="shrink-0" />}
        <span className="truncate">{day === null ? placeholder : dayText(day, today)}</span>
      </button>
      {open && (
        <Popover anchor={button} label={label} width="19rem" initialFocus={(panel) => panel.querySelector<HTMLElement>("[data-cursor='true']")} onClose={() => setOpen(false)}>
          <Calendar
            value={day}
            today={today}
            onPick={(next) => {
              onChange(next);
              setOpen(false);
            }}
          />
        </Popover>
      )}
    </>
  );
}
