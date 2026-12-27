import type { ReactNode } from "react";

/** A share of a whole, 0 to 1; `null` is "working, no telling how long". The name says what is progressing. */
export function ProgressBar({ label, value }: { label: string; value: number | null }): ReactNode {
  const share = value === null ? null : Math.min(1, Math.max(0, value));
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={share === null ? undefined : Math.round(share * 100)} className="h-1.5 w-full overflow-hidden rounded-full bg-raised">
      <div className={`h-full rounded-full ${share === null ? "w-1/3 animate-pulse bg-live-ink" : "bg-live-ink"} ${share === null ? "" : "transition-[width] duration-200"}`} style={share === null ? undefined : { width: `${share * 100}%` }} />
    </div>
  );
}
