import { useEffect, useRef, useState, type ReactNode } from "react";
import { Stack } from "./Stack.js";

const LATE_MS = 400;
const STAY_MS = 300;

export function useSettled(ready: boolean): boolean {
  const since = useRef<number | null>(ready ? null : Date.now());
  const [, again] = useState(0);
  if (!ready) since.current ??= Date.now();
  const waited = since.current === null ? 0 : Date.now() - since.current;
  const held = ready && waited >= LATE_MS && waited < LATE_MS + STAY_MS;
  if (ready && !held) since.current = null;
  useEffect(() => {
    if (!held) return;
    const timer = setTimeout(() => again((turn) => turn + 1), LATE_MS + STAY_MS - waited);
    return () => clearTimeout(timer);
  }, [held]);
  return ready && !held;
}

export function Skeleton({ rows = 3 }: { rows?: number }): ReactNode {
  return (
    <div role="status" aria-label="Loading" className="skeleton-late">
      <Stack gap="xs">
        {Array.from({ length: rows }, (_, at) => (
          <div key={at} className="h-11 animate-pulse rounded-md bg-raised" />
        ))}
      </Stack>
    </div>
  );
}
