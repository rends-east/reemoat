import type { MouseEvent, ReactNode, Ref } from "react";
import type { IconType } from "./Button.js";
import { tapPad } from "./tapGrow.js";
import { Icon } from "./Icon.js";

export function pillClasses(selected: boolean, bare = false): string {
  return `tap relative flex h-8 max-w-full shrink-0 items-center gap-1 rounded-full px-2 text-xs whitespace-nowrap disabled:opacity-40 aria-expanded:bg-raised ${tapPad(32)} ${
    selected ? "bg-raised font-medium text-fg" : bare ? "text-muted hover:bg-raised hover:text-fg" : "bg-raised/50 text-muted hover:bg-raised hover:text-fg"
  }`;
}

export function Pill({
  children,
  icon,
  selected,
  fill = false,
  bare = false,
  onClick,
  expanded,
  haspopup,
  disabled = false,
  title,
  ref,
}: {
  children: ReactNode;
  icon?: IconType;
  selected?: boolean;
  fill?: boolean;
  bare?: boolean;
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  expanded?: boolean;
  haspopup?: "menu" | "listbox" | "dialog";
  disabled?: boolean;
  title?: string;
  ref?: Ref<HTMLButtonElement>;
}): ReactNode {
  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={selected}
      aria-expanded={expanded}
      aria-haspopup={haspopup}
      disabled={disabled}
      title={title ?? (typeof children === "string" ? children : undefined)}
      onClick={onClick}
      className={fill ? pillClasses(false).replace("bg-raised/50 text-muted hover:bg-raised hover:text-fg", "bg-fill text-fg hover:bg-fill-press") : pillClasses(selected === true, bare)}
    >
      {icon !== undefined && <Icon as={icon} size={14} />}
      <span className="truncate">{children}</span>
    </button>
  );
}
