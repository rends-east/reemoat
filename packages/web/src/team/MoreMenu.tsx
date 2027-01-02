import type { ReactNode } from "react";
import { MoreMenu as KitMoreMenu, type MenuItem } from "@reemoat/ui";

export function MoreMenu({ label, items }: { label: string; items: MenuItem[] | (() => MenuItem[]); size?: "nav" | "sm" }): ReactNode {
  return <KitMoreMenu label={label} items={items} />;
}
