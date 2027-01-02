import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { useLockId } from "./Lock.js";
import { tapPad } from "./tapGrow.js";

export function SwitchTrack({ on, pale = false }: { on: boolean; pale?: boolean }): ReactNode {
  if (pale) {
    return (
      <span aria-hidden className={`kit-track flex h-6 w-10 shrink-0 items-center rounded-full contrast-more:border contrast-more:border-edge-strong ${on ? "bg-brand/35" : "bg-fill-press/70"}`}>
        <span data-keeps-motion="" className={`size-5 rounded-full bg-white ${on ? "translate-x-4.5" : "translate-x-0.5"}`} />
      </span>
    );
  }
  return (
    <span aria-hidden className={`kit-track flex h-6 w-10 shrink-0 items-center rounded-full contrast-more:border contrast-more:border-edge-strong ${on ? "bg-brand group-hover/switch:bg-brand-hover" : "bg-fill-press"}`}>
      <span data-keeps-motion="" className={`size-5 rounded-full transition-transform duration-150 ease-out ${on ? "translate-x-4.5 bg-on-brand" : "translate-x-0.5 bg-white [:root[data-theme=dark]_&]:bg-muted"}`} />
    </span>
  );
}

type Choice = readonly [shown: string, read: string];

const HALF = { chosen: "text-brand font-semibold", other: "text-pale font-medium" } as const;

export function Switch({
  label,
  on,
  onChange,
  busy = false,
  disabled = false,
  of,
}: {
  label: string;
  on: boolean;
  onChange: (next: boolean) => void;
  busy?: boolean;
  disabled?: boolean;
  of?: readonly [Choice, Choice];
}): ReactNode {
  const locked = useLockId();
  if (of !== undefined) return <Either label={label} of={of} second={on} onChange={onChange} off={disabled || busy || locked !== undefined} locked={locked} />;
  return (
    <button
      type="button"
      role="switch"
      aria-describedby={locked}
      data-pale={locked === undefined ? undefined : ""}
      aria-checked={on}
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={disabled || busy || locked !== undefined}
      onClick={() => onChange(!on)}
      className={`tap group/switch relative inline-flex shrink-0 items-center rounded-full aria-busy:opacity-40 aria-busy:cursor-progress ${tapPad(24, true)}`}
    >
      <SwitchTrack on={on} pale={locked !== undefined} />
    </button>
  );
}

function Either({ label, of, second, onChange, off, locked }: { label: string; of: readonly [Choice, Choice]; second: boolean; onChange: (next: boolean) => void; off: boolean; locked: string | undefined }): ReactNode {
  const pair = useRef<HTMLSpanElement | null>(null);
  const turn = (next: boolean): void => {
    if (off) return;
    onChange(next);
    if (pair.current?.contains(document.activeElement) === true) pair.current.querySelectorAll<HTMLElement>("[role=radio]")[next ? 1 : 0]?.focus();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    const next = event.key === "ArrowRight" || event.key === "ArrowDown" ? true : event.key === "ArrowLeft" || event.key === "ArrowUp" ? false : null;
    if (next === null) return;
    event.preventDefault();
    if (next !== second) turn(next);
  };
  return (
    <span role="radiogroup" aria-label={label} aria-describedby={locked} onKeyDown={onKeyDown} className="inline-flex shrink-0">
      {!off && <span aria-hidden="true" onClick={() => turn(!second)} className="absolute inset-0 cursor-pointer" />}
      <span
        ref={pair}
        className={`group/either relative grid h-7 w-20 grid-cols-2 rounded-full border border-edge contrast-more:border-edge-strong has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand ${off ? "opacity-50" : ""}`}
      >
        <span aria-hidden="true" className="absolute top-1/2 left-1/2 h-3.5 w-px -translate-x-1/2 -translate-y-1/2 bg-edge" />
        {of.map(([shown, read], index) => {
          const chosen = (index === 1) === second;
          return (
            <button
              key={read}
              type="button"
              role="radio"
              aria-label={read}
              aria-checked={chosen}
              tabIndex={chosen ? 0 : -1}
              disabled={off}
              onClick={() => turn(!second)}
              className={`relative flex items-center justify-center text-sm tabular-nums transition-colors duration-150 focus-visible:outline-none ${chosen ? HALF.chosen : HALF.other} ${off ? "" : `cursor-pointer ${chosen ? "" : "[@media(hover:hover)]:group-hover/either:text-fg"}`}`}
            >
              <span className="translate-y-[0.5px]">{shown}</span>
            </button>
          );
        })}
      </span>
    </span>
  );
}
