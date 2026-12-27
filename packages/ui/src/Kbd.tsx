import type { ReactNode } from "react";

/** A key, as it is drawn in a menu or a hint. */
export function Kbd({ children }: { children: ReactNode }): ReactNode {
  return <kbd className="inline-flex min-w-5 items-center justify-center rounded-sm border border-edge bg-raised px-1 font-sans text-2xs text-muted">{children}</kbd>;
}
