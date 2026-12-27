import type { ReactNode } from "react";

/** A field that stays at the top of a list in a layer, with 4 round it so that its focus ring is whole. */
export function ListField({ children }: { children: ReactNode }): ReactNode {
  return <div className="sticky top-0 bg-surface p-1">{children}</div>;
}
