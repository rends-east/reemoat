import type { ReactNode } from "react";

const SIZE = { 16: "size-4", 20: "size-5", 24: "size-6" } as const;

/** The same share as a ring, for a row or a button's corner. */
export function ProgressRing({ label, value, size = 16 }: { label: string; value: number | null; size?: 16 | 20 | 24 }): ReactNode {
  const share = value === null ? null : Math.min(1, Math.max(0, value));
  const radius = 9;
  const whole = 2 * Math.PI * radius;
  return (
    <svg role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={share === null ? undefined : Math.round(share * 100)} viewBox="0 0 24 24" className={`shrink-0 ${SIZE[size]} ${share === null ? "animate-spin" : "-rotate-90"}`}>
      <circle cx="12" cy="12" r={radius} fill="none" strokeWidth={3} className="stroke-raised" />
      <circle cx="12" cy="12" r={radius} fill="none" strokeWidth={3} strokeLinecap="round" strokeDasharray={whole} strokeDashoffset={whole * (1 - (share ?? 0.25))} className={"stroke-live-ink"} />
    </svg>
  );
}
