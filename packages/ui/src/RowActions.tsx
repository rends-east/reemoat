import { useRef, useState, type ReactNode } from "react";
import { ActionMenu, type MenuItem } from "./ActionMenu.js";
import { DotsGlyph } from "./glyphs.js";
import { Icon } from "./Icon.js";
import { takeRowPoint, useRowMenus, type RowPoint } from "./rowMenu.js";

export const ROUND_DOTS = "tap press relative inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted hover:bg-hover hover:text-fg aria-expanded:bg-chosen aria-expanded:text-fg after:absolute after:-inset-1 [@media(pointer:coarse)]:after:-inset-2.5";

export function RowActions({
  label,
  items,
  onPress,
  at = "middle",
}: {
  label: string;
  items?: MenuItem[] | (() => MenuItem[]);
  onPress?: (button: HTMLElement, at: RowPoint | null) => void;
  at?: "middle" | "top";
}): ReactNode {
  const [open, setOpen] = useState(false);
  const [point, setPoint] = useState<RowPoint | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  useRowMenus();
  return (
    <>
      <button
        ref={button}
        type="button"
        data-dots=""
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={label}
        onClick={(event) => {
          event.stopPropagation();
          event.preventDefault();
          const pointed = takeRowPoint();
          if (onPress !== undefined) return onPress(event.currentTarget, pointed);
          setPoint(pointed);
          setOpen(pointed !== null || !open);
        }}
        className={`tap press absolute right-1 inline-flex ${at === "top" ? "top-0 [@media(pointer:coarse)]:top-1/2 [@media(pointer:coarse)]:-translate-y-1/2" : "top-1/2 -translate-y-1/2"} min-h-8 min-w-8 items-center justify-center rounded-md text-muted opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(pointer:coarse)]:opacity-100 hover:bg-hover hover:text-fg focus-visible:opacity-100 aria-expanded:bg-chosen aria-expanded:text-fg aria-expanded:opacity-100 [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:min-w-11 [@media(pointer:fine)]:[[data-panel-row]_&]:min-h-7 [@media(pointer:fine)]:[[data-panel-row]_&]:min-w-7`}
      >
        <Icon as={DotsGlyph} size={16} />
      </button>
      {open && <ActionMenu {...(point === null ? { anchor: button } : { at: point })} label={label} items={typeof items === "function" ? items() : (items ?? [])} onClose={() => setOpen(false)} />}
    </>
  );
}
