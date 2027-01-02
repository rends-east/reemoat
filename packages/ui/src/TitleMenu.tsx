import { useRef, useState, type ReactNode } from "react";
import { ActionMenu } from "./ActionMenu.js";
import { ChevronDownGlyph } from "./glyphs.js";
import { Icon } from "./Icon.js";
import type { MenuItem } from "./menuModel.js";

export function TitleMenu({ title, label, items }: { title: string; label: string; items: () => MenuItem[] }): ReactNode {
  const button = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={button} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} title={title} onClick={() => setOpen(!open)} className="tap press inline-flex min-h-8 max-w-full min-w-0 items-center gap-1 rounded-md px-2 text-sm font-semibold text-fg hover:bg-hover aria-expanded:bg-chosen [@media(pointer:coarse)]:min-h-11">
        <span className="truncate">{title}</span>
        <span className="flex shrink-0 text-muted"><Icon as={ChevronDownGlyph} size={12} /></span>
      </button>
      {open && <ActionMenu anchor={button} label={label} items={items()} onClose={() => setOpen(false)} />}
    </>
  );
}
