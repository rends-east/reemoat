import type { ReactNode } from "react";
import { Icon } from "./Icon.js";
import type { IconType } from "./Button.js";

export function LinkCards({ children }: { children: ReactNode }): ReactNode {
  return <div className="grid w-full min-w-0 gap-3 text-left sm:grid-cols-2 sm:gap-5">{children}</div>;
}

export function LinkCard({ href, icon, title, line, foot }: { href: string; icon: IconType; title: string; line: string; foot?: string }): ReactNode {
  return (
    <a href={href} className="tap press flex min-w-0 items-start gap-2 rounded-sheet bg-plate p-3 text-fg contrast-more:border contrast-more:border-edge-strong [@media(hover:hover)]:hover:bg-fill-hover">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-fill text-muted">
        <Icon as={icon} size={14} />
      </span>
      <span className="flex min-w-0 flex-col leading-4">
        <span className="truncate text-sm leading-5 font-semibold">{title}</span>
        <span className="line-clamp-2 text-xs leading-4 text-muted">{line}</span>
        {foot !== undefined && <span className="truncate text-xs leading-4 text-muted tabular-nums">{foot}</span>}
      </span>
    </a>
  );
}
