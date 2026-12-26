import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

/** "Squads ›" and the page's own name, in a header; with no name given it is only the parent. */
export function Trail({ parent, to, children }: { parent: string; to: string; children?: ReactNode }): ReactNode {
  return (
    <>
      <a href={to} className="shrink-0 font-normal text-muted hover:text-fg">{parent}</a>
      {children != null && children !== false && (
        <>
          <ChevronRight size={12} aria-hidden="true" className="shrink-0 text-faint" />
          {children}
        </>
      )}
    </>
  );
}
