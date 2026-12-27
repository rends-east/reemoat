import { useRef, useState, type ReactNode } from "react";
import { Calendar } from "./Calendar.js";
import { dayShort, dayText, isDay, todayOf } from "./days.js";
import { tapPad } from "./tapGrow.js";
import { CONTROL_H, useControlSize } from "./controlSize.js";
import { CalendarGlyph } from "./glyphs.js";
import { Icon } from "./Icon.js";
import { Popover } from "./Popover.js";

/** A day, as quiet text until touched or as a capsule; a press opens the month at the button. Days are `YYYY-MM-DD` strings. */
export function DayField({
  value,
  onChange,
  label,
  placeholder = "Set date",
  disabled = false,
  tone = "normal",
  look = "quiet",
}: {
  value: string | null;
  onChange: (next: string | null) => void;
  label: string;
  placeholder?: string;
  disabled?: boolean;
  tone?: "normal" | "late";
  /** `quiet` is a value that is text until touched, for a properties list; `capsule` hugs its words on a raised ground, for a form or a filter. */
  look?: "quiet" | "capsule";
}): ReactNode {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const today = todayOf(new Date());
  const day = value !== null && isDay(value) ? value : null;
  const height = useControlSize(undefined);
  const capsule = look === "capsule";
  const ink = open && capsule ? "bg-brand text-on-brand" : day === null ? "text-faint" : tone === "late" ? "text-danger" : "text-fg";
  const ground = capsule ? `${CONTROL_H[height]} bg-(--field) px-3 hover:bg-fill-press ${tapPad(height === "sm" ? 32 : 36)}` : `-mx-2 px-2 min-h-9 ${tapPad(36)} hover:bg-raised focus-visible:bg-raised aria-expanded:bg-raised`;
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
        className={`tap press relative inline-flex ${capsule ? "max-w-full" : "max-w-[calc(100%+1rem)]"} items-center gap-1 rounded-md text-left text-sm whitespace-nowrap ${ground} ${
          disabled ? "text-muted" : ink
        } disabled:pointer-events-none`}
      >
        {day === null && !capsule && <Icon as={CalendarGlyph} size={14} />}
        <span className="truncate">{day === null ? placeholder : capsule ? dayShort(day, today) : dayText(day, today)}</span>
      </button>
      {open && (
        <Popover anchor={button} label={label} width="21.25rem" initialFocus={(panel) => panel.querySelector<HTMLElement>("[data-cursor='true']")} onClose={() => setOpen(false)}>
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
