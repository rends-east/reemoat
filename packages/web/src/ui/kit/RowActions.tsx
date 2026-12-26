import { useRef, useState, type ReactNode } from "react";
import { MoreHorizontal } from "lucide-react";
import { Icon } from "../bits";
import { ActionMenu, type MenuItem } from "./ActionMenu";

/** The "…" of a row. The row wears `group/row` and is the positioning ancestor; hidden until hover, focus inside or its own menu being open. */
export function RowActions({
  label,
  items,
  className = "",
}: {
  label: string;
  items: MenuItem[] | (() => MenuItem[]);
  className?: string;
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
        className={`tap press absolute top-1/2 right-1 inline-flex min-h-8 min-w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(pointer:coarse)]:opacity-100 hover:bg-edge hover:text-fg focus-visible:opacity-100 aria-expanded:bg-edge aria-expanded:text-fg aria-expanded:opacity-100 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11 ${className}`}
      >
        <Icon as={MoreHorizontal} size={16} />
      </button>
      {shown !== null && <ActionMenu anchor={button} label={label} items={shown} onClose={() => setShown(null)} />}
    </>
  );
}
