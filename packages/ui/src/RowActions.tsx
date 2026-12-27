import { useRef, useState, type ReactNode } from "react";
import { ActionMenu, type MenuItem } from "./ActionMenu.js";
import { DotsGlyph } from "./glyphs.js";
import { Icon } from "./Icon.js";

/** The "…" of a row. The row wears `group/row` and is the positioning ancestor; hidden until hover, focus inside or its own menu being open. */
export function RowActions({
  label,
  items,
  at = "middle",
}: {
  label: string;
  items: MenuItem[] | (() => MenuItem[]);
  /** Where in a tall row it stands: at the middle, or at the top beside a first line. */
  at?: "middle" | "top";
}): ReactNode {
  const [shown, setShown] = useState<MenuItem[] | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  const open = shown !== null;
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={label}
        onClick={(event) => {
          event.stopPropagation();
          event.preventDefault();
          setShown(open ? null : typeof items === "function" ? items() : items);
        }}
        className={`tap press absolute right-1 inline-flex ${at === "top" ? "top-0.5 [@media(pointer:coarse)]:top-1/2 [@media(pointer:coarse)]:-translate-y-1/2" : "top-1/2 -translate-y-1/2"} min-h-8 min-w-8 items-center justify-center rounded-md text-muted opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(pointer:coarse)]:opacity-100 hover:bg-edge hover:text-fg focus-visible:opacity-100 aria-expanded:bg-edge aria-expanded:text-fg aria-expanded:opacity-100 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11 `}
      >
        <Icon as={DotsGlyph} size={16} />
      </button>
      {shown !== null && <ActionMenu anchor={button} label={label} items={shown} onClose={() => setShown(null)} />}
    </>
  );
}
