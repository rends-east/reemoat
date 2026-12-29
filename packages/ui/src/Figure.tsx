import type { ReactNode } from "react";

/** A short number typed at a row's end: the width of a few figures, set at the right. */
export function Figure({ children }: { children: ReactNode }): ReactNode {
  return <span className="w-16 [&_input]:text-right">{children}</span>;
}
