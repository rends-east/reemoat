import { ListFilter } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { useControlSize, type ControlSize } from "./controlSize.js";
import { Icon } from "./Icon.js";
import { iconButtonClasses } from "./IconButton.js";
import { tapPad } from "./tapGrow.js";

export function FunnelButton({ count, size, expanded = false, onClick, ref }: { count: number; size?: ControlSize; expanded?: boolean; onClick: () => void; ref?: Ref<HTMLButtonElement> }): ReactNode {
  const line = useControlSize(size);
  const name = count > 0 ? `Filter, ${count} chosen` : "Filter";
  const filled = `tap press relative inline-flex shrink-0 items-center gap-2 rounded-full bg-fill px-2 text-fg hover:bg-fill-hover active:bg-fill-press aria-expanded:bg-fill-press ${line === "sm" ? `h-8 ${tapPad(32)}` : `h-9 ${tapPad(36)}`}`;
  return (
    <span className="flex shrink-0 items-center overflow-visible!">
      <button ref={ref} type="button" aria-label={name} title={name} aria-haspopup="menu" aria-expanded={expanded} onClick={onClick} className={count > 0 ? filled : iconButtonClasses("quiet", line)}>
        <Icon as={ListFilter} size={16} />
        {count > 0 && <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-sm bg-brand-soft px-1 text-2xs font-semibold text-link tabular-nums">{count}</span>}
      </button>
    </span>
  );
}
