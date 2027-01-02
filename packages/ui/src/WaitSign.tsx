import { Hourglass } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "./Icon.js";

export function WaitSign({ words, hint, compact = false, strong = false }: { words: string; hint: string; compact?: boolean; strong?: boolean }): ReactNode {
  return (
    <span className={`inline-flex min-w-0 items-center gap-1 text-2xs whitespace-nowrap ${strong ? "text-fg" : "text-muted"}`} title={hint}>
      <span className="inline-flex shrink-0">
        <Icon as={Hourglass} size={12} />
      </span>
      {compact ? <span className="sr-only">{words}</span> : <span className="truncate">{words}</span>}
    </span>
  );
}
