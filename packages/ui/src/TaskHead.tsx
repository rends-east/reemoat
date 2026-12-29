import { ArrowDown, UserRound } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { Icon } from "./Icon.js";
import { tapPad } from "./tapGrow.js";

/** One quiet line over a title: what the thing belongs to, as a press, with `act` at the right end. */
export function AboveTitle({ words, href, mark, meta, title, note, act }: { words: string; href: string; mark: ReactNode; meta: string; title: string; note?: string; act?: ReactNode }): ReactNode {
  return (
    <div className="flex min-h-8 min-w-0 items-center justify-between gap-2 text-xs text-muted">
      <a href={href} title={`${meta} ${title}`} className="tap flex min-h-8 min-w-0 items-center gap-1 rounded-md hover:text-fg [@media(pointer:coarse)]:min-h-11">
        <span className="shrink-0">{words}</span>
        <span className="flex shrink-0">{mark}</span>
        <span className="shrink-0 tabular-nums">{meta}</span>
        <span className="min-w-0 truncate text-fg">{title}</span>
        {note !== undefined && <span className="shrink-0 tabular-nums">· {note}</span>}
      </a>
      {act !== undefined && <span className="flex shrink-0">{act}</span>}
    </div>
  );
}

/** A round press to the end of a long page. It stands over the top edge of the positioned box it is put in, and takes no room. */
export function JumpButton({ label, onPress, over = false, lead }: { label: string; onPress: () => void; /** It lies over a scroller and not in it, so it ends before the scroller's bar. */ over?: boolean; /** A pill beside it. */ lead?: ReactNode }): ReactNode {
  return (
    <div className={`pointer-events-none absolute ${over ? "left-0 right-[var(--bar,0px)]" : "inset-x-0"} bottom-full z-10 flex justify-center`}>
      <span className="flex gap-2 pb-4">
      {lead}
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={onPress}
        className={`tap press pointer-events-auto relative flex size-9 items-center justify-center rounded-full bg-thumb text-fg shadow-lg contrast-more:border contrast-more:border-edge-strong hover:bg-raised ${tapPad(36, true)}`}
      >
        <Icon as={ArrowDown} size={16} />
      </button>
      </span>
    </div>
  );
}

/** Several faces in a row, three at most. */
export function FaceStack({ children }: { children: ReactNode }): ReactNode {
  return <span className="flex shrink-0 items-center gap-1">{children}</span>;
}

/** A small mark that only says something, to a pointer as a title and to a reader aloud. */
export function QuietMark({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <span role="img" aria-label={label} title={label} className="flex size-8 shrink-0 items-center justify-center text-faint">
      {children}
    </span>
  );
}

/** Nobody yet: an empty dashed circle, seen on the row's hover and focus and always under a finger. */
export function NobodyMark(): ReactNode {
  return (
    <span className="flex size-5 items-center justify-center rounded-full border border-dashed border-edge-strong text-faint opacity-0 group-hover/sub:opacity-100 group-focus-within/sub:opacity-100 [@media(pointer:coarse)]:opacity-100">
      <Icon as={UserRound} size={14} />
    </span>
  );
}

// Status and face are presses of their own. With a pointer the row's menu lies before the face, over what gives way;
// under a finger it has its own place. Narrow, the due date gives way first, then the priority.
export function SubtaskLine({
  status,
  href,
  meta,
  title,
  muted = false,
  priority,
  due,
  late = false,
  count,
  run,
  face,
  more,
  onContextMenu,
}: {
  status: ReactNode;
  href: string;
  meta: string;
  title: string;
  muted?: boolean;
  priority?: ReactNode;
  due?: string;
  late?: boolean;
  count?: string;
  run?: ReactNode;
  face?: ReactNode;
  more?: ReactNode;
  onContextMenu?: (event: MouseEvent) => void;
}): ReactNode {
  return (
    <div onContextMenu={onContextMenu} className="group/sub @container relative flex h-10 min-w-0 items-center gap-1 pl-2 text-sm select-none [@media(pointer:coarse)]:h-12 [@media(pointer:coarse)]:gap-2 [@media(pointer:coarse)]:pr-2 [@media(hover:hover)]:hover:bg-fill [@media(hover:hover)]:focus-within:bg-fill [@media(hover:hover)]:has-[[aria-expanded=true]]:bg-fill">
      <span className="flex size-8 shrink-0 items-center justify-center">{status}</span>
      <a href={href} title={title} className="tap flex h-full min-w-1/2 flex-1 items-center gap-2">
        <span className="shrink-0 text-muted tabular-nums">{meta}</span>
        <span className={`min-w-0 truncate ${muted ? "text-muted" : "text-fg"}`}>{title}</span>
      </a>
      <span className="flex shrink-0 items-center gap-2 text-2xs text-muted tabular-nums [@media(pointer:fine)]:group-hover/sub:invisible [@media(pointer:fine)]:group-focus-within/sub:invisible">
        {run}
        {priority !== undefined && <span className="hidden @min-[21rem]:flex">{priority}</span>}
        {due !== undefined && <span className={`hidden @min-[27rem]:block ${late ? "text-danger" : ""}`} title={late ? `Due ${due}, overdue` : `Due ${due}`}>{due}</span>}
        {count !== undefined && <span title={`${count} subtasks closed`}>{count}</span>}
      </span>
      <span className="flex size-8 shrink-0 items-center justify-center">{face}</span>
      {more !== undefined && (
        // The row's own ground under the menu: the surface, then the hover's fill, each fading in over the title's end.
        <span className="absolute right-8 flex bg-surface opacity-0 group-focus-within/sub:opacity-100 group-hover/sub:opacity-100 has-[[aria-expanded=true]]:opacity-100 before:absolute before:inset-y-0 before:right-full before:w-4 before:bg-[linear-gradient(to_right,transparent,var(--color-fill)),linear-gradient(to_right,transparent,var(--color-surface))] [@media(pointer:coarse)]:static [@media(pointer:coarse)]:bg-transparent [@media(pointer:coarse)]:opacity-100 [@media(pointer:coarse)]:before:hidden">
          <span className="flex size-8 items-center justify-center [@media(hover:hover)]:bg-fill [@media(pointer:coarse)]:bg-transparent">{more}</span>
        </span>
      )}
    </div>
  );
}
