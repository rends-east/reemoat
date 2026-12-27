import { useRef, useState, type ReactNode } from "react";
import { ActionMenu } from "./ActionMenu.js";
import { DotsGlyph } from "./glyphs.js";
import { IconButton } from "./IconButton.js";
import type { MenuItem } from "./menuModel.js";

/** A "…" button and the menu it opens at itself. */
export function MoreMenu({ label, items }: { label: string; items: MenuItem[] | (() => MenuItem[]) }): ReactNode {
  const button = useRef<HTMLButtonElement | null>(null);
  const [shown, setShown] = useState<MenuItem[] | null>(null);
  return (
    <>
      <IconButton ref={button} icon={DotsGlyph} label={label} expanded={shown !== null} haspopup="menu" onClick={() => setShown(shown === null ? (typeof items === "function" ? items() : items) : null)} />
      {shown !== null && <ActionMenu anchor={button} label={label} items={shown} onClose={() => setShown(null)} />}
    </>
  );
}
