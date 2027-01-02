import type { ReactNode } from "react";

const RULED = "relative -mx-2 rounded-md px-2 after:absolute after:inset-x-2 after:bottom-0 after:h-px after:bg-edge";

export function TaskRow({ href, glyph, title, note, end }: { href: string; glyph: ReactNode; title: ReactNode; note?: ReactNode; end?: ReactNode }): ReactNode {
  return (
    <div className={`${RULED} group/row @container flex items-center gap-x-2 py-3 text-sm leading-5 [@media(hover:hover)]:hover:bg-hover`}>
      <a href={href} className="tap flex min-w-0 flex-1 items-center gap-x-2">
        <span className="flex h-5 shrink-0 items-center">{glyph}</span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-fg @max-[480px]:whitespace-normal!">{title}</span>
          {note !== undefined && <span className="text-2xs leading-4 text-faint tabular-nums">{note}</span>}
        </span>
      </a>
      {end !== undefined && <span className="flex shrink-0 items-center gap-x-2">{end}</span>}
    </div>
  );
}
