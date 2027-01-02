import { useLockId } from "./Lock.js";
import { useRef, useState, type ReactNode } from "react";
import { tapPad } from "./tapGrow.js";
import type { ControlSize } from "./controlSize.js";
import { Popover } from "./Popover.js";
import { hours24 } from "./hours.js";
import { joinTime, splitTime, timeText, TimeWheels } from "./TimeWheels.js";

export function TimeField({ value, onChange, label, disabled: off = false }: { value: string; onChange: (next: string) => void; label: string; disabled?: boolean; size?: ControlSize }): ReactNode {
  const lockId = useLockId();
  const disabled = off || lockId !== undefined;
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const shown = value === "" ? joinTime(9, 0) : joinTime(splitTime(value).hour, splitTime(value).minute);
  return (
    <>
      <button
        ref={button}
        type="button"
        disabled={disabled}
        aria-describedby={lockId}
        onClick={() => setOpen(!open)}
        data-words=""
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${value === "" ? "none" : timeText(value)}`}
        className={`tap press relative inline-flex min-h-9 ${tapPad(36)} items-center rounded-md px-3 text-sm whitespace-nowrap tabular-nums hover:bg-hover focus-visible:bg-hover aria-expanded:bg-chosen disabled:pointer-events-none disabled:text-faint ${value === "" ? "text-faint" : "text-fg"}`}
      >
        {value === "" ? "Set time" : timeText(value)}
      </button>
      {open && (
        <Popover anchor={button} label={label} width={hours24() ? "13rem" : "14rem"} initialFocus={(panel) => panel.querySelector<HTMLElement>("[role=spinbutton]")} onClose={() => setOpen(false)}>
          <TimeWheels label={label} value={shown} onChange={onChange} />
        </Popover>
      )}
    </>
  );
}
