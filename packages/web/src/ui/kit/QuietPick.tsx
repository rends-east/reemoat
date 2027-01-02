import type { ReactNode } from "react";
import { QuietPick as KitQuietPick, type DropdownItem, type Nothing } from "@reemoat/ui";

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
  look?: "value" | "chip" | "face" | "plain";
  arrow?: boolean;
  several?: boolean;
  ticked?: readonly T[];
  mixed?: readonly T[];
  tickable?: (value: T) => boolean;
  nothing?: Nothing;
}): ReactNode {
  return <KitQuietPick {...rest} legacyClass={className} />;
}
