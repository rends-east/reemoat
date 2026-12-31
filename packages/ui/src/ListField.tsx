import type { ReactNode } from "react";

export function ListField({ children }: { children: ReactNode }): ReactNode {
  return <div className="sticky top-0 bg-surface p-1">{children}</div>;
}
