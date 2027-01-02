import { X } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { CHIP_SHAPE } from "./chipLook.js";
import { Icon } from "./Icon.js";

export function ConditionChip({ words, expanded = false, onPress, remove, ref }: { words: string; expanded?: boolean; onPress?: (at: HTMLElement) => void; remove?: { label: string; onPress: () => void }; ref?: Ref<HTMLSpanElement> }): ReactNode {
  return (
    <span ref={ref} data-chip="" className={`tap relative ${CHIP_SHAPE} hover:bg-fill-hover has-[[aria-expanded=true]]:bg-fill-press min-w-0 ${remove === undefined ? "" : "pr-1"}`}>
      {onPress === undefined ? (
        <span title={words} className="min-w-0 truncate">{words}</span>
      ) : (
        <button type="button" title={words} aria-haspopup="menu" aria-expanded={expanded} onClick={(event) => onPress(event.currentTarget)} className="tap press relative flex min-w-0 rounded-capsule after:absolute after:-inset-x-2 after:-inset-y-1 [@media(pointer:coarse)]:after:-inset-y-2">
          <span className="truncate">{words}</span>
        </button>
      )}
      {remove !== undefined && (
        <button type="button" aria-label={remove.label} title={remove.label} onClick={remove.onPress} className={`tap press relative flex size-4 shrink-0 items-center justify-center rounded-full text-muted hover:bg-hover hover:text-fg after:absolute after:-inset-1 [@media(pointer:coarse)]:after:-inset-2`}>
          <Icon as={X} size={12} />
        </button>
      )}
    </span>
  );
}

export function ConditionLine({ children }: { children: ReactNode }): ReactNode {
  return <div data-filter-line="" className="flex shrink-0 flex-wrap items-center gap-2 px-5 py-2">{children}</div>;
}
