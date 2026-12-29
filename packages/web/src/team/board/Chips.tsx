import { tapPad } from "@reemoat/ui";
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

export const SHORTCUT = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘↵" : "Ctrl ↵";

/** The pill `QuietPick` draws with `look="chip"`, for the chips that open something else. */
export const CHIP = `tap press relative inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-full px-3 text-xs text-fg hover:bg-fill-press aria-expanded:bg-fill-press bg-fill ${tapPad(32)}`;

export function DayChip({ name, value, onChange, open: asked = false }: { name: string; value: string; onChange: (next: string) => void; /** Just added by a press, so its calendar is what was asked for. */ open?: boolean }): ReactNode {
  const [open, setOpen] = useState(false);
  // A frame later: the menu that added it is still putting the focus back.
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
      <button ref={button} type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={`${name}: ${day === null ? "none" : dayText(day, today)}`} onClick={() => setOpen(!open)} className={CHIP}>
        <Icon as={CalendarDays} size={14} className="shrink-0 text-faint" />
        <span className="truncate">{day === null ? name : `${name} ${dayText(day, today)}`}</span>
      </button>
      {open && (
        <Popover anchor={button} label={name} width="21.25rem" initialFocus={(panel) => panel.querySelector<HTMLElement>("[data-cursor='true']")} onClose={() => setOpen(false)}>
          <Calendar
            value={day}
            today={today}
            onPick={(next) => {
              onChange(next ?? "");
              setOpen(false);
            }}
          />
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
      <button ref={button} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)} className={CHIP}>
        {picked.length === 0 ? (
          <>
            <Icon as={Tag} size={14} className="shrink-0 text-faint" />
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
                  className="tap flex min-h-9 items-center gap-2 rounded-md px-2.5 text-left text-sm hover:bg-raised focus-visible:bg-raised [@media(pointer:coarse)]:min-h-11"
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

/** "…": what is not among the chips yet; a press adds it. */
export function MoreChip({ items }: { items: MenuItem[] }): ReactNode {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  return (
    <>
      <button ref={button} type="button" aria-haspopup="menu" aria-expanded={open} aria-label="More fields" title="More fields" onClick={() => setOpen(!open)} className={`${CHIP} px-2.5`}>
        <Icon as={Ellipsis} size={14} />
      </button>
      {open && <ActionMenu anchor={button} label="More fields" items={items} onClose={() => setOpen(false)} />}
    </>
  );
}

/** A muted name and, beside it, the value as a quiet pick. */
export function Line({ name, children }: { name: string; children: ReactNode }): ReactNode {
  return (
    <>
      <span className="shrink-0 text-muted">{name}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </>
  );
}
