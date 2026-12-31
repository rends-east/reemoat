import type { ReactNode } from "react";
import type { IconType } from "./Button.js";
import { Icon } from "./Icon.js";

export function Chip({ children, icon, mono = false, acts }: { children: ReactNode; icon?: IconType; mono?: boolean; acts?: ReactNode }): ReactNode {
  if (acts !== undefined) {
    return (
      <span className={`inline-flex h-8 max-w-full items-center gap-1 rounded-capsule bg-fill pl-3 pr-1 text-xs text-fg ${mono ? "font-mono" : ""}`}>
        {icon !== undefined && <Icon as={icon} size={14} />}
        <span className="min-w-0 truncate">{children}</span>
        <span className="flex shrink-0 items-center">{acts}</span>
      </span>
    );
  }
  return (
    <span title={typeof children === "string" ? children : undefined} className={`inline-flex max-w-full items-center gap-1 rounded-sm bg-chip px-2 text-xs text-fg ${mono ? "font-mono" : ""}`}>
      {icon !== undefined && <Icon as={icon} size={14} />}
      <span className="truncate">{children}</span>
    </span>
  );
}
