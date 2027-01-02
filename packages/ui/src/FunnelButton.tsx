import { ListFilter } from "lucide-react";
import { useRef, type ReactNode, type Ref } from "react";
import { Button } from "./Button.js";
import { useControlSize, type ControlSize } from "./controlSize.js";
import { Icon } from "./Icon.js";
import { iconButtonClasses } from "./IconButton.js";
import { tapPad } from "./tapGrow.js";

export function FunnelButton({ count, size, expanded = false, onClick, onReset, ref, children }: { count: number; size?: ControlSize; expanded?: boolean; onClick: () => void; onReset?: () => void; ref?: Ref<HTMLButtonElement>; children?: ReactNode }): ReactNode {
  const line = useControlSize(size);
  const own = useRef<HTMLSpanElement | null>(null);
  const name = count > 0 ? `Filter, ${count} chosen` : "Filter";
  const filled = `tap press relative inline-flex shrink-0 items-center gap-2 rounded-full bg-fill px-2 text-fg hover:bg-fill-hover active:bg-fill-press aria-expanded:bg-fill-press ${line === "sm" ? `h-8 ${tapPad(32)}` : `h-9 ${tapPad(36)}`}`;
  return (
    <span ref={own} className="flex shrink-0 items-center gap-2 overflow-visible!">
      <button ref={ref} type="button" aria-label={name} title={name} aria-haspopup="menu" aria-expanded={expanded} onClick={onClick} className={count > 0 ? filled : iconButtonClasses("quiet", line)}>
        <Icon as={ListFilter} size={16} />
        {count > 0 && <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-sm bg-brand-soft px-1 text-2xs font-semibold text-link tabular-nums">{count}</span>}
      </button>
      {onReset !== undefined && count > 0 && (
        <span className="flex max-sm:hidden">
          <Button
            kind="quiet"
            size="sm"
            onClick={() => {
              onReset();
              own.current?.querySelector("button")?.focus();
            }}
          >
            Reset
          </Button>
        </span>
      )}
      {children}
    </span>
  );
}
