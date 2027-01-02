import { useLockId } from "./Lock.js";
import { shortcutAttrs } from "./shortcut.js";
import { useRef, useState, type ReactNode, type Ref } from "react";
import { Calendar } from "./Calendar.js";
import { dayShort, dayText, isDay, todayOf, type Span, type SpanSide } from "./days.js";
import { DaySpan } from "./DaySpan.js";
import { tapPad } from "./tapGrow.js";
import { CHIP_LOOK } from "./chipLook.js";
import { CONTROL_H, useControlSize } from "./controlSize.js";
import { CalendarGlyph } from "./glyphs.js";
import { Icon } from "./Icon.js";
import { Popover } from "./Popover.js";

export interface DayFieldSpan extends Span {
  side: SpanSide;
  onPick: (side: SpanSide, day: string | null) => void;
}

export function DayField({
  value,
  onChange,
  label,
  shortcut,
  placeholder = "Set date",
  disabled: off = false,
  tone = "normal",
  look = "quiet",
  mark,
  after,
  span,
}: {
  value: string | null;
  onChange: (next: string | null) => void;
  label: string;
  shortcut?: string;
  placeholder?: string;
  disabled?: boolean;
  tone?: "normal" | "late";
  look?: "quiet" | "capsule";
  mark?: ReactNode;
  after?: ReactNode;
  span?: DayFieldSpan;
}): ReactNode {
  const lockId = useLockId();
  const disabled = off || lockId !== undefined;
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const today = todayOf(new Date());
  const day = value !== null && isDay(value) ? value : null;
  const height = useControlSize(undefined);
  const capsule = look === "capsule";
  const ink = open && capsule ? "bg-brand text-on-brand" : day === null ? "text-faint" : tone === "late" ? "text-danger" : "text-fg";
  const rowed = mark !== undefined;
  const ground = capsule ? `${CONTROL_H[height]} bg-(--field) px-3 hover:bg-fill-hover ${tapPad(height === "sm" ? 32 : 36)}` : `-mx-2 px-2 min-h-9 ${tapPad(36)} hover:bg-hover focus-visible:bg-hover aria-expanded:bg-chosen`;
  return (
    <>
      <button
        {...shortcutAttrs(shortcut)}
        ref={button}
        type="button"
        disabled={disabled}
        aria-describedby={lockId}
        onClick={() => setOpen(!open)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${day === null ? "none" : dayText(day, today)}`}
        className={`tap press relative inline-flex ${capsule ? "max-w-full" : "max-w-[calc(100%+1rem)]"} ${rowed ? "w-[calc(100%+1rem)] gap-2 self-stretch" : "gap-1"} items-center rounded-md text-left text-sm whitespace-nowrap ${ground} ${
          disabled ? "text-muted" : ink
        } disabled:pointer-events-none`}
      >
        {rowed && <span className="flex size-4 shrink-0 items-center justify-center text-fg">{mark}</span>}
        {day === null && !capsule && !rowed && <Icon as={CalendarGlyph} size={14} />}
        <span className="truncate">{day === null ? placeholder : capsule ? dayShort(day, today) : dayText(day, today)}</span>
        {after}
      </button>
      {open && (
        <Popover anchor={button} label={label} width="21.25rem" initialFocus={(panel) => panel.querySelector<HTMLElement>("[data-cursor='true']")} onClose={() => setOpen(false)}>
          {span === undefined ? (
            <Calendar
              value={day}
              today={today}
              onPick={(next) => {
                onChange(next);
                setOpen(false);
              }}
            />
          ) : (
            <DaySpan start={span.start} due={span.due} side={span.side} today={today} onPick={span.onPick} />
          )}
        </Popover>
      )}
    </>
  );
}

export function ChipButton({ expanded, onPress, children, ref }: { expanded: boolean; onPress: () => void; children: ReactNode; ref?: Ref<HTMLButtonElement> }): ReactNode {
  return (
    <button ref={ref} type="button" aria-haspopup="dialog" aria-expanded={expanded} onClick={onPress} className={CHIP_LOOK}>
      {children}
    </button>
  );
}
