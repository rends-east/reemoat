import type { ReactNode, Ref } from "react";
import { Spinner } from "./Spinner.js";
import { tapPad } from "./tapGrow.js";

/** Work going on, in a page's head: whose it is, what it is, how long; `compact` keeps the face and the spinner. */
export function LivePill({ face, words, time, compact = false, label, expanded, ref, onPress }: { face: ReactNode; words: string; time?: string; compact?: boolean; label?: string; expanded?: boolean; ref?: Ref<HTMLButtonElement>; onPress: () => void }): ReactNode {
  return (
    <button
      ref={ref}
      type="button"
      {...(expanded !== undefined && { "aria-haspopup": "dialog" as const, "aria-expanded": expanded })}
      aria-label={label ?? (time === undefined ? words : `${words}, ${time}`)}
      {...(expanded === undefined && { title: words })}
      onClick={onPress}
      className={`tap press relative inline-flex h-8 min-w-0 items-center gap-2 rounded-capsule bg-live-soft px-2 whitespace-nowrap ${tapPad(32)}`}
    >
      <span className="flex shrink-0">{face}</span>
      {!compact && <span className="truncate text-xs font-medium text-fg">{words}</span>}
      {!compact && time !== undefined && <span className="text-2xs text-muted tabular-nums">{time}</span>}
      <Spinner />
    </button>
  );
}
