import type { ReactNode } from "react";
import { ControlLine } from "./controlSize.js";

const SHOWN = "opacity-0 group-hover/line:opacity-100 group-focus-within/line:opacity-100 group-has-[[aria-expanded=true]]/line:opacity-100 [@media(pointer:coarse)]:opacity-100";

/** One card of one-line rows, a line between them; `inside` another card it has no ground or outline of its own. */
export function Lines({ label, inside = false, children }: { label?: string; inside?: boolean; children: ReactNode }): ReactNode {
  // Last in the outer card, it keeps a row's hover ground within that card's corners.
  const box = inside ? "[article>:last-child_&]:rounded-b-sheet" : "rounded-sheet bg-surface contrast-more:border contrast-more:border-edge-strong";
  return (
    <ControlLine size="sm">
      <div role="group" aria-label={label} className={`flex min-w-0 flex-col divide-y divide-edge overflow-hidden [--field:var(--color-fill)] ${box}`}>{children}</div>
    </ControlLine>
  );
}

/** A small heading inside the card: a line over every one but the first, none under it. */
export function LineCaption({ children }: { children: ReactNode }): ReactNode {
  return <div className="border-b-0! px-4 pt-3 pb-1 text-[0.6875rem] font-semibold text-muted">{children}</div>;
}

/** A row on one line: `lead`, `meta` and `title` are the press (a link with `href`, a button with `onPress`); `more` shows on hover and `end` closes the row. */
export function Line({
  lead,
  meta,
  title,
  muted = false,
  tall = false,
  href,
  onPress,
  expanded,
  more,
  end,
  id,
  under,
}: {
  lead?: ReactNode;
  meta?: ReactNode;
  title: ReactNode;
  muted?: boolean;
  /** 44 where it holds more than words, else 40. */
  tall?: boolean;
  href?: string;
  onPress?: () => void;
  expanded?: boolean;
  more?: ReactNode;
  end?: ReactNode;
  id?: string;
  /** On a phone only: what the line has no room for, whole, on a line of its own below. */
  under?: ReactNode;
}): ReactNode {
  const body = (
    <>
      {lead !== undefined && <span className="flex shrink-0 items-center">{lead}</span>}
      {meta !== undefined && <span className="max-w-32 shrink-0 truncate text-muted tabular-nums">{meta}</span>}
      <span className={`flex min-w-0 flex-1 items-center gap-2 ${muted ? "text-muted" : "text-fg"}`}>{title}</span>
    </>
  );
  const box = "flex h-full min-w-0 flex-1 items-center gap-2 text-left";
  const row = (
    <div id={under === undefined ? id : undefined} className={`group/line flex min-w-0 items-center gap-2 px-4 text-sm [@media(pointer:coarse)]:h-11 [@media(hover:hover)]:hover:bg-fill ${tall ? "h-11" : "h-10"}`}>
      {href !== undefined ? (
        <a href={href} className={`tap ${box}`}>{body}</a>
      ) : onPress !== undefined ? (
        <button type="button" onClick={onPress} aria-expanded={expanded} className={`tap ${box}`}>{body}</button>
      ) : (
        <div className={box}>{body}</div>
      )}
      {more !== undefined && <span className={`flex shrink-0 [@media(pointer:coarse)]:order-last ${SHOWN}`}>{more}</span>}
      {end !== undefined && <span className="flex shrink-0 items-center gap-1">{end}</span>}
    </div>
  );
  if (under === undefined) return row;
  return (
    <div id={id} className="min-w-0">
      {row}
      <div className="px-4 pb-2 text-xs wrap-anywhere sm:hidden">{under}</div>
    </div>
  );
}

/** What stands under a row, inside its card: one small thing, or a block with its own text. */
export function LineNote({ children, tone = "muted", role }: { children: ReactNode; tone?: "muted" | "danger" | "fg"; role?: "status" | "alert" }): ReactNode {
  const colour = { muted: "text-muted", danger: "text-danger", fg: "text-fg" }[tone];
  return (
    <div role={role} className={`min-w-0 px-4 py-2 text-xs wrap-anywhere ${colour}`}>
      {children}
    </div>
  );
}
