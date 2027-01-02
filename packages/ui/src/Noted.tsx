import type { ReactNode } from "react";

export function Noted({ sign, title, note }: { sign: ReactNode; title: ReactNode; note: ReactNode }): ReactNode {
  return (
    <span data-noted="" className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1">
      <span className="col-start-1 row-start-1 min-w-0">{title}</span>
      <span data-note="" className="col-start-1 row-start-2 min-w-0 self-center">{note}</span>
      <span data-sign="" className="col-start-2 row-start-2 flex items-center self-center">{sign}</span>
    </span>
  );
}
