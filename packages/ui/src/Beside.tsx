import type { ReactNode } from "react";

/** Two halves that scroll by themselves: what leads at the left, what it fills at the right. Under 1024px one stands at a time, both kept. */
export function Beside({ lead, side, shown }: { lead: ReactNode; side: ReactNode; shown: "lead" | "side" }): ReactNode {
  return (
    <div className="flex min-h-0 flex-1">
      <div className={`min-h-0 min-w-0 flex-1 flex-col lg:flex ${shown === "lead" ? "flex" : "hidden"}`}>{lead}</div>
      <div className={`relative min-h-0 min-w-0 overflow-y-auto border-edge lg:block lg:w-[24rem] lg:flex-none lg:border-l xl:w-[28rem] ${shown === "side" ? "block flex-1" : "hidden"}`}>
        <div className="px-4 pt-4">{side}</div>
      </div>
    </div>
  );
}
