import type { MouseEvent, ReactNode, Ref } from "react";
import type { IconType } from "./Button.js";
import { tapPad } from "./tapGrow.js";
import { Icon } from "./Icon.js";

/** A pill's classes for what must look like one, a tab of a list for instance; a screen uses `Pill`. */
export function pillClasses(selected: boolean, bare = false): string {
  return `tap relative flex h-8 max-w-full shrink-0 items-center gap-1 rounded-full px-2 text-xs whitespace-nowrap disabled:opacity-40 aria-expanded:bg-raised ${tapPad(32)} ${
    selected ? "bg-raised font-medium text-fg" : bare ? "text-muted hover:bg-raised hover:text-fg" : "bg-raised/50 text-muted hover:bg-raised hover:text-fg"
  }`;
}

/** A 32px chip you press: a filter, a chosen value in a row of them, a thing to add. Full radius; pressed is `aria-pressed`. */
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
  /** Drawn as `aria-pressed`: leave it out for a pill that does not toggle. */
  selected?: boolean;
  /** The ground of the chips of a row (`fill`, words `fg`) in place of the paler pill. */
  fill?: boolean;
  /** Not chosen is words alone, on no ground: a set of options that are each on or off. */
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
