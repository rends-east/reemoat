import type { ReactNode } from "react";
import { tapPad } from "./tapGrow.js";

const SIDE = "tap press relative inline-flex h-8 w-10 items-center justify-center text-base text-fg hover:bg-fill-press disabled:text-faint disabled:hover:bg-transparent";

/** A minus and a plus on one ground of fill, 32 high, with a hairline between; at a limit its sign is faint. The value is the holder's. */
export function Stepper({ label, onStep, canMinus = true, canPlus = true }: { label: string; onStep: (by: -1 | 1) => void; canMinus?: boolean; canPlus?: boolean }): ReactNode {
  return (
    <div role="group" aria-label={label} className="inline-flex shrink-0 items-center overflow-hidden rounded-capsule bg-fill">
      <button type="button" aria-label={`Less ${label.toLowerCase()}`} disabled={!canMinus} onClick={() => onStep(-1)} className={`${SIDE} ${tapPad(32)}`}>
        <span aria-hidden="true">−</span>
      </button>
      <span aria-hidden="true" className="h-4 w-px bg-edge-strong/40" />
      <button type="button" aria-label={`More ${label.toLowerCase()}`} disabled={!canPlus} onClick={() => onStep(1)} className={`${SIDE} ${tapPad(32)}`}>
        <span aria-hidden="true">+</span>
      </button>
    </div>
  );
}
