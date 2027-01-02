import type { ReactNode } from "react";

export function Scrolls({ children }: { children: ReactNode }): ReactNode {
  return <div className="max-h-[40dvh] min-w-0 overflow-y-auto overscroll-contain">{children}</div>;
}
