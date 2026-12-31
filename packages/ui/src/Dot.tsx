import type { ReactNode } from "react";

const TONE = {
  mark: "bg-mark shadow-[inset_0_0_0_1px_var(--color-mark-edge)]",
  live: "bg-live",
  wait: "bg-wait-mark",
  brand: "bg-brand",
  faint: "bg-faint",
  danger: "bg-danger",
} as const;

export function Dot({ tone = "mark" }: { tone?: keyof typeof TONE; size?: 6 }): ReactNode {
  return <span aria-hidden="true" className={`block size-1.5 shrink-0 rounded-full ${TONE[tone]}`} />;
}
