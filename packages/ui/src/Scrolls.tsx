import type { ReactNode } from "react";

/** What may be long inside a card that must stay whole: it scrolls within 40% of the window, so what stands under it stays in sight. */
export function Scrolls({ children }: { children: ReactNode }): ReactNode {
  return <div className="max-h-[40dvh] min-w-0 overflow-y-auto overscroll-contain">{children}</div>;
}
