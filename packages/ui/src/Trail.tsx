import type { ReactNode } from "react";
import { ChevronRightGlyph } from "./glyphs.js";
import { Icon } from "./Icon.js";
import { Text } from "./Text.js";

/** "Squads ›" and the page's own name, in a header; with no name given it is only the parent. */
export function Trail({ parent, to, children }: { parent: string; to: string; children?: ReactNode }): ReactNode {
  return (
    <>
      <a href={to} className="inline-flex shrink-0 items-center hover:underline [@media(pointer:coarse)]:min-h-11">
        <Text tone="muted" weight={400}>{parent}</Text>
      </a>
      {children != null && children !== false && (
        <>
          <Text tone="faint"><Icon as={ChevronRightGlyph} size={14} /></Text>
          <Text truncate>{children}</Text>
        </>
      )}
    </>
  );
}
