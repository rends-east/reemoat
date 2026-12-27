import type { ReactNode } from "react";

// The unread mark is lime so that the eye catches on it; light has a 1px edge inside, since lime alone is faint on white, and dark has none (`mark-edge` is clear there).
const TONE = {
  mark: "bg-mark shadow-[inset_0_0_0_1px_var(--color-mark-edge)]",
  live: "bg-live",
  wait: "bg-wait-mark",
  brand: "bg-brand",
  faint: "bg-faint",
  danger: "bg-danger",
} as const;

/** A mark of state; meaning is never in its colour alone, so it has a place in a row that says what it is. `mark` is look here (unread, waiting), `live` work going on, `wait` only "In review". */
export function Dot({ tone = "mark" }: { tone?: keyof typeof TONE; /** Always 6; kept so older call sites compile. */ size?: 6 }): ReactNode {
  return <span aria-hidden="true" className={`block size-1.5 shrink-0 rounded-full ${TONE[tone]}`} />;
}
