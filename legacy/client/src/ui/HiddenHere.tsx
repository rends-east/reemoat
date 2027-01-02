import type { ReactNode } from "react";
import { hiddenText, hiddenWayIn } from "../deviceAccess";
import type { HiddenMachine } from "../wire";

/** Where "No machines yet." would be untrue: there are some, and this device is shown none of them (Q3.776). */
export function HiddenHere({ hidden, className = "" }: { hidden: readonly HiddenMachine[]; className?: string }): ReactNode {
  return (
    <div className={className}>
      <p className="text-sm text-muted">{hiddenText(hidden)}</p>
      <p className="mt-2 text-xs text-muted">{hiddenWayIn(hidden.length)}</p>
    </div>
  );
}
