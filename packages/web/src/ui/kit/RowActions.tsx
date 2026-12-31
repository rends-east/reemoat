import type { ReactNode } from "react";
import { RowActions as KitRowActions, type MenuItem } from "@reemoat/ui";

export function RowActions({ label, items, className }: { label: string; items: MenuItem[] | (() => MenuItem[]); className?: string }): ReactNode {
  return <KitRowActions label={label} items={items} at={className === undefined ? "middle" : "top"} />;
}
