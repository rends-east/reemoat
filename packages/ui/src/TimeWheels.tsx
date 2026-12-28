import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { keyLetter } from "./keys.js";

const ROW = 36;
const reduced = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Minutes and hours as written in a value: `HH:MM`. A value between the steps of five is kept, and has a row of its own. */
export function splitTime(value: string): { hour: number; minute: number } {
  const hit = /^(\d{2}):(\d{2})$/.exec(value);
  const hour = hit === null ? 9 : Math.min(23, Number(hit[1]));
  const minute = hit === null ? 0 : Math.min(59, Number(hit[2]));
  return { hour, minute };
}

export const joinTime = (hour: number, minute: number): string => `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;

/** Whether the reader counts the hours in twelves. */
export const countsInTwelves = (): boolean => new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hour12 === true;

/** "09:30", or "9:30 AM" where the reader's own locale counts in twelves. */
export function timeText(value: string): string {
  const { hour, minute } = splitTime(value);
  if (!countsInTwelves()) return joinTime(hour, minute);
  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

function Wheel({ label, rows, current, onPick, show, narrow = false }: { label: string; rows: number[]; current: number; onPick: (next: number) => void; show: (row: number) => string; narrow?: boolean }): ReactNode {
  const box = useRef<HTMLDivElement | null>(null);
  const settle = useRef<number | undefined>(undefined);
  const index = Math.max(0, rows.indexOf(current));

  useLayoutEffect(() => {
    if (box.current !== null) box.current.scrollTop = index * ROW;
  }, []);
  useEffect(() => {
    const at = box.current;
    if (at === null || Math.abs(at.scrollTop - index * ROW) < 1) return;
    at.scrollTo({ top: index * ROW, behavior: reduced() ? "auto" : "smooth" });
  }, [index]);
  useEffect(() => () => window.clearTimeout(settle.current), []);

  const step = (to: number): void => {
    const next = rows[Math.min(rows.length - 1, Math.max(0, to))];
    if (next !== undefined) onPick(next);
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : event.key === "PageUp" ? -6 : event.key === "PageDown" ? 6 : 0;
    if (by !== 0) step(index + by);
    else if (event.key === "Home") step(0);
    else if (event.key === "End") step(rows.length - 1);
    else return;
    event.preventDefault();
  };
  return (
    <div className={`relative h-45 ${narrow ? "w-14" : "w-20"}`}>
      <div
        ref={box}
        role="spinbutton"
        tabIndex={0}
        aria-label={label}
        aria-valuenow={current}
        aria-valuemin={rows[0]}
        aria-valuemax={rows.at(-1)}
        aria-valuetext={show(current)}
        onKeyDown={onKeyDown}
        onScroll={() => {
          window.clearTimeout(settle.current);
          settle.current = window.setTimeout(() => {
            const at = box.current;
            if (at === null) return;
            const next = rows[Math.min(rows.length - 1, Math.max(0, Math.round(at.scrollTop / ROW)))];
            if (next !== undefined && next !== current) onPick(next);
          }, 120);
        }}
        className="no-focus-ring relative h-full outline-none snap-y snap-mandatory no-scrollbar overflow-y-auto overscroll-contain [mask-image:linear-gradient(transparent,black_30%,black_70%,transparent)]"
      >
        <div aria-hidden="true" className="h-18 shrink-0" />
        {rows.map((one) => (
          <div key={one} aria-hidden="true" onClick={() => step(rows.indexOf(one))} className={`flex h-9 snap-center items-center justify-center text-base tabular-nums ${one === current ? "font-semibold text-fg" : "text-muted"}`}>
            {show(one)}
          </div>
        ))}
        <div aria-hidden="true" className="h-18 shrink-0" />
      </div>
    </div>
  );
}

/** Two wheels, hours and minutes in steps of five, five rows in view. Arrows, PageUp and PageDown by six, Home, End, and typed digits (0930 fills both). */
export function TimeWheels({ value, onChange, label }: { value: string; onChange: (next: string) => void; label: string }): ReactNode {
  const { hour, minute } = splitTime(value);
  const twelve = countsInTwelves();
  const typed = useRef("");
  const wipe = useRef<number | undefined>(undefined);
  const [, again] = useState(0);
  const pad = (row: number): string => String(row).padStart(2, "0");
  const hours = twelve ? [12, ...Array.from({ length: 11 }, (_, at) => at + 1)] : Array.from({ length: 24 }, (_, at) => at);
  const minutes = [...new Set([...Array.from({ length: 12 }, (_, at) => at * 5), minute])].sort((a, b) => a - b);
  const pm = hour >= 12;

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const letter = keyLetter(event.nativeEvent);
    if (twelve && (letter === "a" || letter === "p")) {
      event.preventDefault();
      onChange(joinTime((hour % 12) + (letter === "p" ? 12 : 0), minute));
      return;
    }
    if (!/^\d$/.test(event.key)) return;
    event.preventDefault();
    window.clearTimeout(wipe.current);
    typed.current = `${typed.current}${event.key}`.slice(0, 4);
    wipe.current = window.setTimeout(() => (typed.current = ""), 1500);
    const word = typed.current;
    const h = Number(word.slice(0, 2));
    const m = word.length === 3 ? Number(word[2]) * 10 : Number(word.slice(2, 4));
    if (word.length >= 2 && h <= 23) onChange(joinTime(h, word.length >= 3 && m <= 59 ? m : minute));
    else if (word.length === 1) onChange(joinTime(Number(word), minute));
    again((n) => n + 1);
  };
  useEffect(() => () => window.clearTimeout(wipe.current), []);

  return (
    <div role="group" aria-label={label} onKeyDown={onKeyDown} className="group relative flex items-center justify-center gap-2">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-18 h-9 rounded-md bg-raised group-has-[:focus-visible]:outline-2 group-has-[:focus-visible]:outline-offset-2 group-has-[:focus-visible]:outline-focus" />
      <Wheel
        label="Hours"
        rows={hours}
        current={twelve ? (hour % 12 === 0 ? 12 : hour % 12) : hour}
        show={twelve ? String : pad}
        narrow={twelve}
        onPick={(next) => onChange(joinTime(twelve ? (next % 12) + (pm ? 12 : 0) : next, minute))}
      />
      <Wheel label="Minutes" rows={minutes} current={minute} show={pad} narrow={twelve} onPick={(next) => onChange(joinTime(hour, next))} />
      {twelve && <Wheel label="AM or PM" rows={[0, 1]} current={pm ? 1 : 0} show={(row) => (row === 1 ? "PM" : "AM")} narrow onPick={(next) => onChange(joinTime((hour % 12) + (next === 1 ? 12 : 0), minute))} />}
    </div>
  );
}
