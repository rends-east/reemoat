import { X } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "../bits";

/** A chip of one condition: its words open the filter at its field, the cross takes it off. */
export function FilterChip({ words, empty = false, onOpen, onRemove }: { words: string; empty?: boolean; onOpen: (anchor: Element) => void; onRemove: () => void }): ReactNode {
  return (
    <span className="inline-flex min-h-7 max-w-full items-center gap-1 rounded-full bg-raised pl-2.5 text-xs">
      <button type="button" onClick={(event) => onOpen(event.currentTarget)} className="tap min-w-0 truncate">{words}</button>
      {empty ? <span className="size-3" aria-hidden="true" /> : (
        <button type="button" aria-label={`Remove filter ${words}`} onClick={onRemove} className="tap flex size-7 shrink-0 items-center justify-center text-muted">
          <Icon as={X} size={12} />
        </button>
      )}
    </span>
  );
}
