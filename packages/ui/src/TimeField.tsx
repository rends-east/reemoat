import { useRef, useState, type ReactNode } from "react";
import { tapPad } from "./tapGrow.js";
import { CONTROL_H, useControlSize, type ControlSize } from "./controlSize.js";
import { Popover } from "./Popover.js";
import { countsInTwelves, joinTime, splitTime, timeText, TimeWheels } from "./TimeWheels.js";

/** A time of day as a capsule that hugs its words; it opens two wheels at itself. The value is `HH:MM`, or "" for none. */
export function TimeField({ value, onChange, label, disabled = false, size }: { value: string; onChange: (next: string) => void; label: string; disabled?: boolean; size?: ControlSize }): ReactNode {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const height = useControlSize(size);
  const shown = value === "" ? joinTime(9, 0) : joinTime(splitTime(value).hour, splitTime(value).minute);
  return (
    <>
      <button
        ref={button}
        type="button"
        disabled={disabled}
        onClick={() => setOpen(!open)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${value === "" ? "none" : timeText(value)}`}
        className={`tap press relative inline-flex ${CONTROL_H[height]} ${tapPad(height === "sm" ? 32 : 36)} items-center rounded-md bg-(--field) px-3 text-sm whitespace-nowrap tabular-nums hover:bg-fill-press disabled:pointer-events-none disabled:text-faint ${open ? "bg-brand text-on-brand" : value === "" ? "text-faint" : "text-fg"}`}
      >
        {value === "" ? "Set time" : timeText(value)}
      </button>
      {open && (
        <Popover anchor={button} label={label} width={countsInTwelves() ? "14rem" : "13rem"} initialFocus={(panel) => panel.querySelector<HTMLElement>("[role=spinbutton]")} onClose={() => setOpen(false)}>
          <TimeWheels label={label} value={shown} onChange={onChange} />
        </Popover>
      )}
    </>
  );
}
