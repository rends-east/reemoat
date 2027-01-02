import { useEffect, useState } from "react";
import { drawnNow, isAway, monotonicNow, seenSince } from "../wake";

/** Whether `began`, on the monotonic clock and never before the last return, is at least `afterMs` old; renders once more at the crossing. */
export function usePast(began: number | null, afterMs: number): boolean {
  // The `began` already seen out, so a timer that fires a hair early still counts and a return takes nothing back.
  const [crossed, setCrossed] = useState<number | null>(null);
  const since = began === null ? null : seenSince(began);
  // A timer does fire in a hidden window, where nothing may be seen out; the return renders again and sets another (Q3.764).
  const away = isAway();
  useEffect(() => {
    if (since === null || away) return;
    const timer = window.setTimeout(() => !isAway() && setCrossed(began), Math.max(0, since + afterMs - monotonicNow()));
    return () => window.clearTimeout(timer);
  }, [began, since, afterMs, away]);
  return since !== null && (crossed === began || drawnNow() - since >= afterMs);
}
