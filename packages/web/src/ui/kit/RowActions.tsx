import type { ReactNode } from "react";
import { RowActions as KitRowActions, type MenuItem } from "@reemoat/ui";

/** The old call said where in a tall row by a class; the part says it by a word, and a class means "at the top". */
export function RowActions({ label, items, className }: { label: string; items: MenuItem[] | (() => MenuItem[]); className?: string }): ReactNode {
  return <KitRowActions label={label} items={items} at={className === undefined ? "middle" : "top"} />;
}
