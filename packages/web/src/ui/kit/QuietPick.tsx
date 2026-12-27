import type { ReactNode } from "react";
import { QuietPick as KitQuietPick, type DropdownItem } from "@reemoat/ui";

/** The old call said where it stands by a class; the part carries it as `legacyClass` until the screens move. */
export function QuietPick<T extends string>({ className = "", ...rest }: {
  label: string;
  value: T | null;
  items: readonly DropdownItem<T>[];
  onChange: (next: T) => void;
  trigger: ReactNode;
  search?: boolean;
  disabled?: boolean;
  busy?: boolean;
  title?: string;
  align?: "left" | "right";
  className?: string;
  look?: "value" | "chip";
}): ReactNode {
  return <KitQuietPick {...rest} legacyClass={className} />;
}
