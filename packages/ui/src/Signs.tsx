import type { ReactNode } from "react";

export const SIGNS = "pr-1 [@media(pointer:fine)]:[&_button]:size-6 [@media(pointer:coarse)]:gap-x-1 [@media(pointer:coarse)]:pr-0";

export function Signs({ children }: { children: ReactNode }): ReactNode {
  return <div className={`flex shrink-0 items-center ${SIGNS}`}>{children}</div>;
}
