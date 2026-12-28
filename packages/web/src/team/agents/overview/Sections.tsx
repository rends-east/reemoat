import { tapPad } from "@reemoat/ui";
import { type ReactNode } from "react";
import { href } from "../../route";
import { SECTION_NAME, SECTIONS, type Section } from "./model";

const LINK = `tap relative flex min-h-8 shrink-0 items-center rounded-full px-3 text-xs whitespace-nowrap md:min-h-9 md:rounded-md md:text-sm ${tapPad(32)}`;

/** The page's second face: the sections as a list at the left, or one line of pills that scrolls sideways under 768px. */
export function Sections({ id, face, children }: { id: string; face: Section; children: ReactNode }): ReactNode {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-4xl pb-8 md:px-bar-8 md:grid md:grid-cols-[10rem_minmax(0,1fr)] md:gap-8">
        <nav aria-label="Settings sections" className="no-scrollbar sticky top-0 z-10 flex gap-1 overflow-x-auto overscroll-x-contain bg-page px-bar-4 py-3 sm:px-bar-8 md:static md:flex-col md:overflow-visible md:px-0 md:py-5">
          {SECTIONS.map((one) => (
            <a
              key={one}
              href={href.agentSection(id, one)}
              aria-current={face === one ? "page" : undefined}
              className={`${LINK} ${face === one ? "bg-raised font-medium text-fg" : "text-muted hover:bg-raised hover:text-fg"}`}
            >
              {SECTION_NAME[one]}
            </a>
          ))}
        </nav>
        <div className="min-w-0 px-bar-4 pt-2 sm:px-bar-8 md:px-0 md:py-5">{children}</div>
      </div>
    </div>
  );
}
