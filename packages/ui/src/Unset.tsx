import type { ComponentType, ReactNode } from "react";
import { Icon } from "./Icon.js";

/** A value nobody has given: a faint dashed round alone, its words for a reader and on hover. */
export function Unset({ icon, label }: { icon: ComponentType<{ size?: number | string; className?: string }>; label: string }): ReactNode {
  return (
    <span title={label} className="inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-dashed border-edge-strong text-muted">
      <Icon as={icon} size={14} />
      <span className="sr-only">{label}</span>
    </span>
  );
}
