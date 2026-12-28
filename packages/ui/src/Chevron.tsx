import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "./Icon.js";

/** The one mark of a row that leads somewhere; `open` turns it for a disclosure. */
export function Chevron({ open = false }: { open?: boolean }): ReactNode {
  return (
    <span aria-hidden="true" className={`flex shrink-0 text-faint transition-transform ${open ? "rotate-90" : ""}`}>
      <Icon as={ChevronRight} size={16} />
    </span>
  );
}
