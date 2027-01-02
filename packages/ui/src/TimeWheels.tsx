import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { clockText, HALVES, hours24, readTime } from "./hours.js";
import { keyLetter } from "./keys.js";

const STILL_MS = 150;

export function splitTime(value: string): { hour: number; minute: number } {
  const hit = /^(\d{2}):(\d{2})$/.exec(value);
  const hour = hit === null ? 9 : Math.min(23, Number(hit[1]));
  const minute = hit === null ? 0 : Math.min(59, Number(hit[2]));
  return { hour, minute };
}

export const joinTime = (hour: number, minute: number): string => `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;

export function timeText(value: string): string {
  const { hour, minute } = splitTime(value);
  return clockText(hour, minute);
}

function Wheel({ label, rows, current, onPick, show, narrow = false }: { label: string; rows: number[]; current: number; onPick: (next: number) => void; show: (row: number) => string; narrow?: boolean }): ReactNode {
  const box = useRef<HTMLDivElement | null>(null);
  const turning = useRef<number | undefined>(undefined);
  const index = Math.max(0, rows.indexOf(current));
  const seen = useRef(index);
  const latest = useRef({ rows, current, onPick });
  latest.current = { rows, current, onPick };
  const [, rested] = useState(0);

  const rowHeight = (at: HTMLDivElement): number => parseFloat(getComputedStyle(at.children[1]!).height);
  const under = (at: HTMLDivElement): number => Math.min(latest.current.rows.length - 1, Math.max(0, Math.round(at.scrollTop / rowHeight(at))));

  useLayoutEffect(() => {
    const at = box.current;
    if (at === null) return;
    const moved = seen.current !== index;
    seen.current = index;
    if ((moved || turning.current === undefined) && under(at) !== index) at.scrollTop = index * rowHeight(at);
  });
  useEffect(() => () => window.clearTimeout(turning.current), []);

  const settle = (): void => {
    turning.current = undefined;
    const at = box.current;
    if (at === null) return;
    const next = latest.current.rows[under(at)];
    if (next !== undefined && next !== latest.current.current) latest.current.onPick(next);
    rested((n) => n + 1);
  };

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
          window.clearTimeout(turning.current);
          turning.current = window.setTimeout(settle, STILL_MS);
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

export function TimeWheels({ value, onChange, label }: { value: string; onChange: (next: string) => void; label: string }): ReactNode {
  const { hour, minute } = splitTime(value);
  const twelve = !hours24();
  const half = hour < 12 ? 0 : 1;
  const typed = useRef("");
  const wipe = useRef<number | undefined>(undefined);
  const [, again] = useState(0);
  const held = useRef({ hour, minute });
  held.current = { hour, minute };
  const odd = useRef(new Set<number>());
  if (minute % 5 !== 0) odd.current.add(minute);
  const put = (next: { hour?: number; minute?: number }): void => {
    held.current = { ...held.current, ...next };
    onChange(joinTime(held.current.hour, held.current.minute));
  };
  const pad = (row: number): string => String(row).padStart(2, "0");
  const hours = twelve ? Array.from({ length: 12 }, (_, at) => at + 1) : Array.from({ length: 24 }, (_, at) => at);
  const minutes = [...new Set([...Array.from({ length: 12 }, (_, at) => at * 5), ...odd.current])].sort((a, b) => a - b);
  const inHalf = (of: number, next: number): number => (of % 12) + next * 12;

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const key = /^[\d: ]$/.test(event.key) ? event.key : keyLetter(event.nativeEvent);
    if (!/^[\d: apm]$/.test(key) || (typed.current === "" && /^[: m]$/.test(key))) return;
    event.preventDefault();
    window.clearTimeout(wipe.current);
    typed.current = (/[apm]$/.test(typed.current) && /\d/.test(key) ? key : `${typed.current}${key}`).slice(0, 8);
    wipe.current = window.setTimeout(() => (typed.current = ""), 1500);
    const alone = /^([ap])m?$/.exec(typed.current);
    const read = alone === null ? readTime(typed.current) : { hour: inHalf(held.current.hour, alone[1] === "p" ? 1 : 0), minute: null };
    if (read !== null) put({ hour: read.hour, ...(read.minute !== null && { minute: read.minute }) });
    again((n) => n + 1);
  };
  useEffect(() => () => window.clearTimeout(wipe.current), []);

  return (
    <div role="group" aria-label={label} onKeyDown={onKeyDown} className="group relative flex items-center justify-center gap-2">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-18 h-9 rounded-md bg-raised [:root:not([data-by=pointer])_&]:group-has-[:focus-visible]:outline-[1.5px] [:root:not([data-by=pointer])_&]:group-has-[:focus-visible]:outline-offset-1 group-has-[:focus-visible]:outline-focus" />
      <Wheel
        key={twelve ? "12" : "24"}
        label="Hours"
        rows={hours}
        current={twelve ? hour % 12 || 12 : hour}
        show={twelve ? String : pad}
        narrow={twelve}
        onPick={(next) => put({ hour: twelve ? inHalf(next, held.current.hour < 12 ? 0 : 1) : next })}
      />
      <Wheel label="Minutes" rows={minutes} current={minute} show={pad} narrow={twelve} onPick={(next) => put({ minute: next })} />
      {twelve && <Wheel label="AM or PM" rows={[0, 1]} current={half} show={(row) => HALVES[row]!} narrow onPick={(next) => put({ hour: inHalf(held.current.hour, next) })} />}
    </div>
  );
}
