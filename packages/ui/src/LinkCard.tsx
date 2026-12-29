import type { ReactNode } from "react";
import { Icon } from "./Icon.js";
import type { IconType } from "./Button.js";

/** A card that leads somewhere: a mark, a name, a line about it and a small last line. */
export function LinkCard({ href, icon, title, line, foot }: { href: string; icon: IconType; title: string; line: string; foot?: string }): ReactNode {
  return (
    <a href={href} className="tap press flex min-w-0 items-start gap-2 rounded-sheet bg-surface p-4 text-fg contrast-more:border contrast-more:border-edge-strong [@media(hover:hover)]:hover:bg-raised">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-fill text-muted">
        <Icon as={icon} size={16} />
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="text-sm font-semibold">{title}</span>
        <span className="text-xs text-muted">{line}</span>
        {foot !== undefined && <span className="text-2xs text-faint tabular-nums">{foot}</span>}
      </span>
    </a>
  );
}
