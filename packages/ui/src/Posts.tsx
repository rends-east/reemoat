import type { ReactNode } from "react";
import { ControlLine } from "./controlSize.js";
import { ChevronDownGlyph, ChevronRightGlyph } from "./glyphs.js";

const SHOWN = "opacity-0 group-hover/post:opacity-100 group-focus-within/post:opacity-100 group-has-[[aria-expanded=true]]/post:opacity-100 [@media(pointer:coarse)]:opacity-70 [@media(pointer:coarse)]:group-focus-within/post:opacity-100";

/** One thing that happened, on one line: who or what at 16, the words, an act on it and the age at the right. The act overflows the line, so it moves nothing. */
export function EventLine({ id, mark, at, title, act, children }: { id?: string; mark: ReactNode; at: ReactNode; title?: string; act?: ReactNode; children: ReactNode }): ReactNode {
  return (
    <p id={id} title={title} className={`flex h-5 min-w-0 items-center gap-2 px-4 text-xs text-muted ${act === undefined ? "" : "[@media(pointer:coarse)]:h-11"}`}>
      <span className="flex w-4 shrink-0 items-center justify-center">{mark}</span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {act !== undefined && <span className="flex shrink-0 items-center">{act}</span>}
      <span className="shrink-0 text-faint tabular-nums">{at}</span>
    </p>
  );
}

/** Several things that happened, on one line that is pressed: a chevron, who, what, and when from and to. */
export function GroupLine({ open, faces = [], words, at, onPress }: { open: boolean; faces?: ReactNode[]; words: string; at?: ReactNode; onPress: () => void }): ReactNode {
  return (
    <button type="button" aria-expanded={open} onClick={onPress} className="tap flex h-7 w-full min-w-0 items-center gap-2 px-4 text-left text-xs text-muted [@media(pointer:coarse)]:h-11 [@media(hover:hover)]:hover:text-fg">
      <span className="flex w-4 shrink-0 items-center justify-center">{open ? <ChevronDownGlyph size={14} /> : <ChevronRightGlyph size={14} />}</span>
      {faces.length > 0 && <span className="flex shrink-0 items-center [&>*]:w-3.5 [&>*]:shrink-0 [&>*:last-child]:w-4 [&>*>*]:ring-1 [&>*>*]:ring-page">{faces}</span>}
      <span className="min-w-0 flex-1 truncate" title={words}>
        {words}
      </span>
      {at !== undefined && <span className="shrink-0 text-faint tabular-nums">{at}</span>}
    </button>
  );
}

/** A thread folded away: who began it, when, their first words and how many answered. The whole line opens it. */
export function FoldedPost({ id, face, name, at, words, note, onPress }: { id?: string; face: ReactNode; name: string; at: ReactNode; words: string; note?: string; onPress: () => void }): ReactNode {
  return (
    <button id={id} type="button" aria-expanded={false} onClick={onPress} className="tap flex h-10 w-full min-w-0 items-center gap-2 px-4 text-left text-sm text-muted [@media(pointer:coarse)]:h-11 [@media(hover:hover)]:hover:text-fg">
      <span className="flex shrink-0 items-center">{face}</span>
      <span className="max-w-[35%] shrink-0 truncate font-semibold text-fg" title={name}>
        {name}
      </span>
      <span className="shrink-0 text-2xs text-faint">{at}</span>
      <span className="min-w-0 flex-1 truncate" title={words}>
        {words}
      </span>
      {note !== undefined && <span className="shrink-0 text-2xs text-faint">{note}</span>}
      <ChevronRightGlyph size={14} />
    </button>
  );
}

/** A thread: comments one under another with a line between, and what stands at its foot. */
export function PostCard({ children }: { children: ReactNode }): ReactNode {
  return (
    <ControlLine size="sm">
      <article className="min-w-0 divide-y divide-edge rounded-sheet bg-surface [--field:var(--color-fill)] contrast-more:border contrast-more:border-edge-strong">{children}</article>
    </ControlLine>
  );
}

/** A comment: its face and words about it on one line, `acts` at the line's end, the text under it at the same left edge. */
export function Post({ id, face, head, mark, acts, children }: { id?: string; face: ReactNode; head: ReactNode; /** A small act beside the words of the head, always there. */ mark?: ReactNode; acts?: ReactNode; children?: ReactNode }): ReactNode {
  return (
    <div id={id} className="group/post flex min-w-0 flex-col gap-1 px-4 py-3">
      <div className="flex h-6 min-w-0 items-center gap-2">
        <span className="flex shrink-0 items-center">{face}</span>
        <span className="flex min-w-0 items-baseline gap-2 whitespace-nowrap text-sm">{head}</span>
        <span className="flex flex-1 items-center">{mark}</span>
        {acts !== undefined && <span className={`flex shrink-0 items-center ${SHOWN}`}>{acts}</span>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A quiet line of 40 at a card's foot that is pressed: a face or a mark, the words, and an end mark. */
export function FootLine({ lead, words, trail, onPress, expanded }: { lead?: ReactNode; words: ReactNode; trail?: ReactNode; onPress: () => void; expanded?: boolean }): ReactNode {
  return (
    <button type="button" aria-expanded={expanded} onClick={onPress} className="tap flex h-10 w-full min-w-0 items-center gap-2 px-4 text-left text-sm text-muted [@media(pointer:coarse)]:h-11 [@media(hover:hover)]:hover:text-fg">
      {lead !== undefined && <span className="flex shrink-0 items-center">{lead}</span>}
      <span className="min-w-0 flex-1 truncate">{words}</span>
      {trail !== undefined && <span className="flex shrink-0 items-center">{trail}</span>}
    </button>
  );
}
