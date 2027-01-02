import { useRef, useState, type ReactNode } from "react";
import { ActionMenu } from "./ActionMenu.js";
import { DotsGlyph } from "./glyphs.js";
import { IconButton } from "./IconButton.js";
import type { MenuItem } from "./menuModel.js";

export function MoreMenu({ label, items }: { label: string; items: MenuItem[] | (() => MenuItem[]) }): ReactNode {
  const button = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton ref={button} icon={DotsGlyph} label={label} expanded={open} haspopup="menu" onClick={() => setOpen(!open)} />
      {open && <ActionMenu anchor={button} label={label} items={typeof items === "function" ? items() : items} onClose={() => setOpen(false)} />}
    </>
  );
}
