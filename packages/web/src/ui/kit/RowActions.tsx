import type { ReactNode } from "react";
import { RowActions as KitRowActions, type MenuItem, type RowPoint } from "@reemoat/ui";

export function RowActions({ label, items, onPress, className }: { label: string; items?: MenuItem[] | (() => MenuItem[]); onPress?: (button: HTMLElement, at: RowPoint | null) => void; className?: string }): ReactNode {
  return <KitRowActions label={label} {...(items !== undefined && { items })} {...(onPress !== undefined && { onPress })} at={className === undefined ? "middle" : "top"} />;
}
