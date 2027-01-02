import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "./Icon.js";

export function Chevron({ open = false }: { open?: boolean }): ReactNode {
  return (
    <span aria-hidden="true" data-chevron={open ? undefined : ""} className={`flex shrink-0 text-faint transition-transform ${open ? "rotate-90" : ""}`}>
      <Icon as={ChevronRight} size={16} />
    </span>
  );
}
