import type { ReactNode } from "react";

const RULED = "relative px-4 after:absolute after:right-0 after:bottom-0 after:left-4 after:h-px after:bg-edge";

/**
 * A task as a row of a card: its status glyph, its title (it melts on a wide card and wraps on a narrow one), its key under it, and at the end what the holder puts there (a face, a count).
 * The row is the link; `end` stands apart from it, so an act in it does not open the task.
 */
export function TaskRow({ href, glyph, title, note, end }: { href: string; glyph: ReactNode; title: ReactNode; note?: ReactNode; end?: ReactNode }): ReactNode {
  return (
    <div className={`${RULED} group/row @container flex items-center gap-x-2 py-3 text-sm leading-5 [@media(hover:hover)]:hover:bg-fill`}>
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
