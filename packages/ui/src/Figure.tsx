import type { ReactNode } from "react";

export function Figure({ children }: { children: ReactNode }): ReactNode {
  return <span className="w-16 [&_input]:text-right">{children}</span>;
}
