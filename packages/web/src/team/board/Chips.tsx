import { CHIP_LOOK, DaySpan, menuRow, type DayFieldSpan } from "@reemoat/ui";
import { today as todayIn } from "../prefs";
import { CalendarDays, Ellipsis, Tag } from "lucide-react";
import { useRef, useState, type ReactNode, useEffect } from "react";
import { Icon } from "../../ui/bits";
import { ActionMenu, type MenuItem } from "../../ui/kit/ActionMenu";
import { Calendar } from "../../ui/kit/Calendar";
import { dayText, isDay } from "../../ui/kit/days";
import { Popover } from "../../ui/kit/Popover";
import { LabelDot } from "../parts";
import type { Label } from "../types";

export function DayChip({ name, value, onChange, open: asked = false, span }: { name: string; value: string; onChange: (next: string) => void; open?: boolean; span?: DayFieldSpan }): ReactNode {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!asked) return;
    const frame = requestAnimationFrame(() => setOpen(true));
    return () => cancelAnimationFrame(frame);
  }, [asked]);
  const button = useRef<HTMLButtonElement | null>(null);
  const today = todayIn();
  const day = isDay(value) ? value : null;
  return (
    <>
      <button ref={button} type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={`${name}: ${day === null ? "none" : dayText(day, today)}`} onClick={() => setOpen(!open)} className={CHIP_LOOK}>
        <Icon as={CalendarDays} size={12} />
        <span className="truncate">{day === null ? name : `${name} ${dayText(day, today)}`}</span>
      </button>
      {open && (
        <Popover anchor={button} label={name} width="21.25rem" initialFocus={(panel) => panel.querySelector<HTMLElement>("[data-cursor='true']")} onClose={() => setOpen(false)}>
          {span === undefined ? (
            <Calendar
              value={day}
              today={today}
              onPick={(next) => {
                onChange(next ?? "");
                setOpen(false);
              }}
            />
          ) : (
            <DaySpan {...span} today={today} />
          )}
        </Popover>
      )}
    </>
  );
}

export function LabelsChip({ labels, chosen, onChange }: { labels: readonly Label[]; chosen: readonly string[]; onChange: (next: string[]) => void }): ReactNode {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const picked = labels.filter((one) => chosen.includes(one.id));
  return (
    <>
      <button ref={button} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)} className={CHIP_LOOK}>
        {picked.length === 0 ? (
          <>
            <Icon as={Tag} size={12} />
            <span>Labels</span>
          </>
        ) : (
          <>
            <span className="flex shrink-0 items-center gap-0.5">{picked.slice(0, 3).map((one) => <LabelDot key={one.id} color={one.color} />)}</span>
            <span className="truncate">{picked.length === 1 ? picked[0]!.name : `${picked.length} labels`}</span>
          </>
        )}
      </button>
      {open && (
        <Popover anchor={button} label="Labels" holds="rows" width="16rem" onClose={() => setOpen(false)}>
          <div role="group" aria-label="Labels" className="flex flex-col">
            {labels.map((one) => {
              const on = chosen.includes(one.id);
              return (
                <button
                  key={one.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onChange(on ? chosen.filter((id) => id !== one.id) : [...chosen, one.id])}
                  className={`${menuRow("center")} hover:bg-hover focus-visible:bg-hover`}
                >
                  <LabelDot color={one.color} />
                  <span className="min-w-0 flex-1 truncate">{one.name}</span>
                  <span className="w-4 text-center text-xs">{on ? "✓" : ""}</span>
                </button>
              );
            })}
          </div>
        </Popover>
      )}
    </>
  );
}

export function MoreChip({ items }: { items: MenuItem[] }): ReactNode {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  return (
    <>
      <button ref={button} type="button" aria-haspopup="menu" aria-expanded={open} aria-label="More fields" title="More fields" onClick={() => setOpen(!open)} className={`${CHIP_LOOK} min-w-6 justify-center`}>
        <Icon as={Ellipsis} size={12} />
      </button>
      {open && <ActionMenu anchor={button} label="More fields" items={items} onClose={() => setOpen(false)} />}
    </>
  );
}

export function Line({ name, children }: { name: string; children: ReactNode }): ReactNode {
  return (
    <>
      <span className="shrink-0 text-faint">{name}</span>
      <div className="flex min-w-0">{children}</div>
    </>
  );
}
