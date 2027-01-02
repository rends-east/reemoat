import { Pencil } from "lucide-react";
import type { ReactNode } from "react";

const MOVE = "relative inline-flex transition-transform duration-150 ease-[ease] motion-reduce:transition-none [@media(hover:hover)]:group-hover/picture:scale-105 [@media(hover:hover)]:group-aria-expanded/picture:scale-105 group-active/picture:scale-100! motion-reduce:scale-100!";
const SHADE = "inline-flex [--dim:0.86] [[data-theme=dark]_&]:[--dim:0.78] transition-[filter] duration-150 ease-[ease] [@media(hover:hover)]:group-hover/picture:brightness-(--dim) [@media(hover:hover)]:group-aria-expanded/picture:brightness-(--dim) group-active/picture:brightness-[calc(var(--dim)-0.08)]!";

export function Picture({ badge = true, children }: { badge?: boolean; children: ReactNode }): ReactNode {
  return (
    <span data-picture="" className={MOVE}>
      <span className={SHADE}>{children}</span>
      {badge && (
        <span aria-hidden="true" className="absolute right-0 bottom-0 flex h-[18px] w-[18px] items-center justify-center rounded-full bg-surface text-muted">
          <Pencil size={10} aria-hidden={true} />
        </span>
      )}
    </span>
  );
}
