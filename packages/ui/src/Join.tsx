import type { ReactNode } from "react";

export function Join({ soft, children }: { soft: boolean; children: ReactNode }): ReactNode {
  return (
    <div data-join={soft ? "soft" : ""} className={`grid grid-cols-[minmax(0,1fr)] ${soft ? "grid-rows-[1fr] transition-[grid-template-rows] duration-[160ms] starting:grid-rows-[0fr] motion-reduce:transition-none" : ""}`}>
      <div className="min-h-0 overflow-y-clip">
        <div className="pt-1">{children}</div>
      </div>
    </div>
  );
}
