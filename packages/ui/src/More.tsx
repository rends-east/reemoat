import type { ReactNode } from "react";
import { buttonClasses } from "./Button.js";
import { ChevronRightGlyph } from "./glyphs.js";
import { Icon } from "./Icon.js";

/** A section's way into another page: its name and a "›", the same everywhere. */
export function More({ href, children }: { href: string; children: ReactNode }): ReactNode {
  return (
    <a href={href} className={`${buttonClasses("quiet", "sm")} gap-1`}>
      {children}
      <Icon as={ChevronRightGlyph} size={14} />
    </a>
  );
}
