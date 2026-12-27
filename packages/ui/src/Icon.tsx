import type { ComponentType, ReactNode } from "react";

const SIZE = { 14: "size-3.5", 16: "size-4", 20: "size-5" } as const;

/** 16 in rows and buttons, 14 inside small text, 20 in the rail; the stroke is lucide's own, one for all. */
export function Icon({
  as: Component,
  size = 16,
}: {
  as: ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>;
  size?: keyof typeof SIZE;
}): ReactNode {
  return <Component size={size} className={`shrink-0 ${SIZE[size]}`} aria-hidden={true} />;
}
