import type { ComponentType, ReactNode } from "react";

const SIZE = { 12: "size-3", 14: "size-3.5", 16: "size-4", 20: "size-5" } as const;

export function Icon({
  as: Component,
  size = 16,
}: {
  as: ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>;
  size?: keyof typeof SIZE;
}): ReactNode {
  return <Component size={size} className={`shrink-0 ${SIZE[size]}`} aria-hidden={true} />;
}
