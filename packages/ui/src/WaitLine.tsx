import { Hourglass } from "lucide-react";
import type { MouseEvent, ReactNode, Ref } from "react";
import { Icon } from "./Icon.js";

export interface WaitLineName {
  key: string;
  name: string;
  face: ReactNode;
}

export function WaitLine({
  words,
  names = [],
  pick,
  act,
}: {
  words: string;
  names?: readonly WaitLineName[];
  pick?: { label: string; expanded: boolean; ref?: Ref<HTMLButtonElement>; onPress: (event: MouseEvent<HTMLElement>) => void };
  act?: { label: string; disabled?: boolean; onPress: () => void };
}): ReactNode {
  const listed = names.map((one) => (
    <span key={one.key} className="inline-flex min-w-0 items-center gap-1">
      <span aria-hidden="true" className="inline-flex shrink-0">{one.face}</span>
      <span className="truncate font-semibold text-fg" title={one.name}>{one.name}</span>
    </span>
  ));
  return (
    <div data-wait="">
      <div className="flex pt-1 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        <span className="inline-flex shrink-0">
          <Icon as={Hourglass} size={14} />
        </span>
        <span className="min-w-0 wrap-anywhere">{words}</span>
        {names.length > 0 &&
          (pick === undefined ? (
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">{listed}</span>
          ) : (
            <button ref={pick.ref} type="button" aria-label={pick.label} title={pick.label} aria-haspopup="menu" aria-expanded={pick.expanded} onClick={pick.onPress} className="tap press flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-sm text-left hover:bg-hover aria-expanded:bg-chosen">
              {listed}
            </button>
          ))}
        {act !== undefined && (
          <button type="button" disabled={act.disabled} onClick={act.onPress} className="tap ml-auto shrink-0 font-semibold text-fg underline decoration-1 underline-offset-2 disabled:text-faint">
            {act.label}
          </button>
        )}
      </div>
    </div>
  );
}
