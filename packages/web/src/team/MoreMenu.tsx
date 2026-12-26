import { MoreHorizontal } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { IconButton } from "../ui/bits";
import { ActionMenu } from "../ui/kit/ActionMenu";
import type { MenuItem } from "../ui/kit/menuModel";

/** A "…" button and the menu it opens at itself. */
export function MoreMenu({ label, items, size = "nav" }: { label: string; items: MenuItem[] | (() => MenuItem[]); size?: "nav" | "sm" }): ReactNode {
  const button = useRef<HTMLButtonElement | null>(null);
  const [shown, setShown] = useState<MenuItem[] | null>(null);
  return (
    <>
      <IconButton ref={button} icon={MoreHorizontal} label={label} size={size} expanded={shown !== null} haspopup="menu" onClick={() => setShown(shown === null ? (typeof items === "function" ? items() : items) : null)} />
      {shown !== null && <ActionMenu anchor={button} label={label} items={shown} onClose={() => setShown(null)} />}
    </>
  );
}
