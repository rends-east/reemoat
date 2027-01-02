import { Hourglass } from "lucide-react";
import type { MouseEvent, ReactNode, Ref } from "react";
import { Icon } from "./Icon.js";
import { tapPad } from "./tapGrow.js";

const SPOTS = 3;

export function WaitPill({ faces, on, label, expanded, ref, onPress }: { faces: readonly { key: string; face: ReactNode }[]; on: boolean; label: string; expanded: boolean; ref?: Ref<HTMLButtonElement>; onPress: (event: MouseEvent<HTMLElement>) => void }): ReactNode {
  const more = faces.length - SPOTS;
  const spots = [...faces.slice(0, SPOTS), ...(more > 0 ? [{ key: "+", face: <span className="inline-flex h-full w-full items-center justify-center rounded-full bg-raised text-2xs font-semibold text-fg tabular-nums">+{more}</span> }] : [])];
  const width = !on ? 32 : spots.length === 0 ? 40 : 44 + 20 + (spots.length - 1) * 14;
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      aria-haspopup="menu"
      aria-expanded={expanded}
      data-on={on ? "" : undefined}
      onClick={onPress}
      style={{ width }}
      className={`tap press relative inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-capsule transition-[width] duration-150 motion-reduce:transition-none ${tapPad(32)} ${on ? "bg-live-soft text-fg" : "text-muted hover:bg-hover hover:text-fg aria-expanded:bg-chosen aria-expanded:text-fg"}`}
    >
      <Icon as={Hourglass} size={16} />
      {on && spots.length > 0 && (
        <span aria-hidden="true" className="pointer-events-none flex shrink-0">
          {spots.map((one, at) => (
            <span key={one.key} className="inline-flex size-5 shrink-0 overflow-hidden rounded-full bg-page ring-1 ring-page" style={{ marginLeft: at === 0 ? 0 : -6 }}>
              {one.face}
            </span>
          ))}
        </span>
      )}
    </button>
  );
}
