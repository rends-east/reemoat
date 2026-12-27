import type { ReactNode } from "react";

/** What takes the rest of an `Inline`, and may shrink below its text. */
export function Grow({ children }: { children?: ReactNode }): ReactNode {
  return <div className="min-w-0 flex-1">{children}</div>;
}
