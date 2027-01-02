import { type HTMLAttributes, createContext, useContext, type ReactNode } from "react";
import { ControlLine } from "./controlSize.js";

const SHOWN = "opacity-0 group-hover/line:opacity-100 group-focus-within/line:opacity-100 group-has-[[aria-expanded=true]]/line:opacity-100 [@media(pointer:coarse)]:opacity-100";

const Side = createContext("px-4");
const OPEN = "-mx-2 [&>*]:relative [&>*+*]:before:absolute [&>*+*]:before:inset-x-2 [&>*+*]:before:top-0 [&>*+*]:before:h-px [&>*+*]:before:bg-edge";

export function Lines({ label, inside = false, children }: { label?: string; inside?: boolean; children: ReactNode }): ReactNode {
  const box = inside ? "divide-y divide-edge overflow-hidden [article>:last-child_&]:rounded-b-sheet" : OPEN;
  return (
    <ControlLine size="sm">
      <Side value={inside ? "px-4" : "px-2"}>
        <div role="group" aria-label={label} className={`flex min-w-0 flex-col ${box}`}>{children}</div>
      </Side>
    </ControlLine>
  );
}

export function LineCaption({ children, ...held }: { children: ReactNode } & HTMLAttributes<HTMLDivElement>): ReactNode {
  const side = useContext(Side);
  return <div {...held} className={`border-b-0! ${side} pt-3 pb-1 text-2xs font-semibold text-muted`}>{children}</div>;
}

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
  tall?: boolean;
  href?: string;
  onPress?: () => void;
  expanded?: boolean;
  more?: ReactNode;
  end?: ReactNode;
  id?: string;
  under?: ReactNode;
}): ReactNode {
  const side = useContext(Side);
  const body = (
    <>
      {lead !== undefined && <span className="flex shrink-0 items-center">{lead}</span>}
      {meta !== undefined && <span className="max-w-32 shrink-0 truncate text-muted tabular-nums">{meta}</span>}
      <span className={`flex min-w-0 flex-1 items-center gap-2 ${muted ? "text-muted" : "text-fg"}`}>{title}</span>
    </>
  );
  const box = "flex h-full min-w-0 flex-1 items-center gap-2 text-left";
  const row = (
    <div id={under === undefined ? id : undefined} className={`group/line flex min-w-0 items-center gap-2 rounded-md ${side} text-sm [@media(pointer:coarse)]:h-11 [@media(hover:hover)]:hover:bg-hover ${tall ? "h-11" : "h-10"}`}>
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
      <div className={`${side} pb-2 text-xs wrap-anywhere sm:hidden`}>{under}</div>
    </div>
  );
}

export function LineNote({ children, tone = "muted", role }: { children: ReactNode; tone?: "muted" | "danger" | "fg"; role?: "status" | "alert" }): ReactNode {
  const side = useContext(Side);
  const colour = { muted: "text-muted", danger: "text-danger", fg: "text-fg" }[tone];
  return (
    <div role={role} className={`min-w-0 ${side} py-2 text-xs wrap-anywhere ${colour}`}>
      {children}
    </div>
  );
}
