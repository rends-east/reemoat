import { Fragment, type ReactNode } from "react";
import { ChevronRightGlyph } from "./glyphs.js";
import { Icon } from "./Icon.js";
import { Text } from "./Text.js";

/** "Squads ›" and the page's own name, in a header; `through` are the places between, and with no name given it is only the way there. */
export function Trail({ parent, to, through = [], children }: { parent: string; to: string; through?: readonly { name: string; to: string }[]; children?: ReactNode }): ReactNode {
  return (
    <>
      {[{ name: parent, to }, ...through].map((one, at) => (
        <Fragment key={one.to}>
          {at > 0 && <Text tone="faint"><Icon as={ChevronRightGlyph} size={14} /></Text>}
          <a href={one.to} className={`inline-flex items-center hover:underline [@media(pointer:coarse)]:min-h-11 ${at === 0 ? "shrink-0" : "min-w-0"}`}>
            <Text tone="muted" weight={400} truncate>{one.name}</Text>
          </a>
        </Fragment>
      ))}
      {children != null && children !== false && (
        <>
          <Text tone="faint"><Icon as={ChevronRightGlyph} size={14} /></Text>
          <Text truncate>{children}</Text>
        </>
      )}
    </>
  );
}
