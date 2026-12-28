import type { ReactNode } from "react";

/** Keeps the width of its widest words whatever it says, so that nothing beside it moves; `flat` takes no line of its own on a phone. */
export function Reserve({ widest, flat = false, children }: { widest: readonly ReactNode[]; flat?: boolean; children: ReactNode }): ReactNode {
  return (
    <span className={`grid items-start justify-items-end whitespace-nowrap ${flat ? "max-sm:h-0 max-sm:-translate-y-1" : ""}`}>
      <span aria-hidden="true" className="invisible col-start-1 row-start-1 h-0 overflow-hidden">
        {widest.map((one, index) => (
          <span key={index} className="flex justify-end">{one}</span>
        ))}
      </span>
      <span className="col-start-1 row-start-1 flex">{children}</span>
    </span>
  );
}
