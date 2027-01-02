import type { MouseEvent, ReactNode, Ref } from "react";
import type { IconType } from "./Button.js";
import { tapPad } from "./tapGrow.js";
import { CHIP_LOOK } from "./chipLook.js";
import { Icon } from "./Icon.js";

export function pillClasses(selected: boolean, bare = false, roomy = false): string {
  return `tap relative flex h-8 max-w-full shrink-0 items-center gap-1 rounded-full ${roomy ? "px-3" : "px-2"} text-xs whitespace-nowrap disabled:opacity-40 aria-expanded:bg-chosen ${tapPad(32)} ${
    selected ? (bare ? "bg-chosen font-medium text-fg" : "bg-fill-press font-medium text-fg") : bare ? "text-muted hover:bg-hover hover:text-fg" : "bg-fill text-muted hover:bg-fill-hover hover:text-fg"
  }`;
}

export function Pill({
  children,
  icon,
  selected,
  fill = false,
  bare = false,
  roomy = false,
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
  roomy?: boolean;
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
      className={fill ? `${CHIP_LOOK} shrink-0 whitespace-nowrap disabled:opacity-40` : pillClasses(selected === true, bare, roomy)}
    >
      {icon !== undefined && <Icon as={icon} size={fill ? 12 : 14} />}
      <span className="truncate">{children}</span>
    </button>
  );
}
