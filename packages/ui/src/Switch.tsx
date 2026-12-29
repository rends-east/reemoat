import type { ReactNode } from "react";
import { tapPad } from "./tapGrow.js";

/** A switch as iOS draws it: 40 by 24, no line, on `brand` with a knob of its words, off a fill with a white knob (muted in dark); the line returns for more contrast. The button or row round it carries `role="switch"`. */
export function SwitchTrack({ on }: { on: boolean }): ReactNode {
  return (
    <span aria-hidden className={`kit-track flex h-6 w-10 shrink-0 items-center rounded-full contrast-more:border contrast-more:border-edge-strong ${on ? "bg-brand group-hover/switch:bg-brand-hover" : "bg-fill-press"}`}>
      <span data-keeps-motion="" className={`size-5 rounded-full transition-transform duration-150 ease-out ${on ? "translate-x-4.5 bg-on-brand" : "translate-x-0.5 bg-white [:root[data-theme=dark]_&]:bg-muted"}`} />
    </span>
  );
}

/** On or off, at once. The name is the button's own; the words beside it, where there are any, are the holder's. */
export function Switch({
  label,
  on,
  onChange,
  busy = false,
  disabled = false,
}: {
  label: string;
  on: boolean;
  onChange: (next: boolean) => void;
  busy?: boolean;
  disabled?: boolean;
}): ReactNode {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      aria-busy={busy || undefined}
      disabled={disabled || busy}
      onClick={() => onChange(!on)}
      className={`tap group/switch relative inline-flex shrink-0 items-center rounded-full aria-busy:opacity-40 aria-busy:cursor-progress ${tapPad(24, true)}`}
    >
      <SwitchTrack on={on} />
    </button>
  );
}
