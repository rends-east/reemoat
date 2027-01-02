import { useRef, useState, type ReactNode } from "react";
import { ActionMenu } from "./ActionMenu.js";
import { DotsGlyph } from "./glyphs.js";
import { IconButton } from "./IconButton.js";
import type { MenuItem } from "./menuModel.js";
import { takeRowPoint, useRowMenus, type RowPoint } from "./rowMenu.js";

export function MoreMenu({ label, items }: { label: string; items: MenuItem[] | (() => MenuItem[]) }): ReactNode {
  const button = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [point, setPoint] = useState<RowPoint | null>(null);
  useRowMenus();
  const press = (): void => {
    const pointed = takeRowPoint();
    setPoint(pointed);
    setOpen(pointed !== null || !open);
  };
  return (
    <>
      <IconButton ref={button} icon={DotsGlyph} label={label} dots expanded={open} haspopup="menu" onClick={press} />
      {open && <ActionMenu {...(point === null ? { anchor: button } : { at: point })} label={label} items={typeof items === "function" ? items() : items} onClose={() => setOpen(false)} />}
    </>
  );
}
