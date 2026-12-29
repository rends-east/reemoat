import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { ControlLine } from "./controlSize.js";
import { Icon } from "./Icon.js";

const UNDER = "[@media(pointer:fine)]:group-hover/side:invisible [@media(pointer:fine)]:group-has-[:focus-visible]/side:invisible";
const OVER = "opacity-0 pointer-events-none group-hover/side:opacity-100 group-hover/side:pointer-events-auto group-has-[:focus-visible]/side:opacity-100 group-has-[:focus-visible]/side:pointer-events-auto [@media(pointer:coarse)]:opacity-100 [@media(pointer:coarse)]:pointer-events-auto";
const SHOWN = "opacity-0 group-hover/side:opacity-100 group-focus-within/side:opacity-100 group-has-[[aria-expanded=true]]/side:opacity-100 [@media(pointer:coarse)]:opacity-100";

/** The sections of the panel beside a thing: a line between them, 16 round each. A section that draws nothing takes no line. */
export function SideSections({ children }: { children: ReactNode }): ReactNode {
  return (
    <ControlLine size="sm">
      <div className="flex min-w-0 flex-col divide-y divide-edge [&>*]:py-4 [&>:first-child]:pt-0 [&>:last-child]:pb-0">{children}</div>
    </ControlLine>
  );
}

/** A small heading that folds what is under it; `act` (a button or a figure) stands at its right end and makes it no higher. */
export function SideSection({ title, count, open, onToggle, act, children }: { title: string; count?: number; open: boolean; onToggle: () => void; act?: ReactNode; children: ReactNode }): ReactNode {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-1">
      <div className="relative flex h-6 items-center">
        <h2 className="min-w-0 text-2xs font-semibold text-faint">
          <button type="button" aria-expanded={open} onClick={onToggle} className="tap relative inline-flex h-6 items-center gap-1 rounded-md hover:text-fg [@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:-inset-x-2 [@media(pointer:coarse)]:after:-inset-y-2">
            <span className="truncate">{title}</span>
            {count !== undefined && <span className="font-medium tabular-nums">{count}</span>}
            <Icon as={open ? ChevronDown : ChevronRight} size={14} />
          </button>
        </h2>
        {act !== undefined && <div className="absolute inset-y-0 right-0 flex items-center gap-1">{act}</div>}
      </div>
      {open && <div className="flex min-w-0 flex-col">{children}</div>}
    </section>
  );
}

/** A row of a side section: a mark, a title on one line, one small line under it only where there is more to say, `end` always and `more` on hover (always under a finger). */
export function SideRow({
  mark,
  title,
  line,
  tone = "muted",
  sub,
  subTone = "danger",
  end,
  more,
  acts,
  last,
  hint,
  onPress,
  label,
  children,
}: {
  mark?: ReactNode;
  title: ReactNode;
  line?: ReactNode;
  tone?: "muted" | "danger";
  /** A second small line, in red unless said otherwise. */
  sub?: ReactNode;
  subTone?: "muted" | "danger";
  end?: ReactNode;
  more?: ReactNode;
  /** With `last`, takes `end`'s own place on hover; under a finger `acts` stand before `end` and `last` after it. */
  acts?: ReactNode;
  last?: ReactNode;
  /** The press's tooltip. */
  hint?: string;
  onPress?: () => void;
  /** The press's name where the words are not enough. */
  label?: string;
  children?: ReactNode;
}): ReactNode {
  const two = line !== undefined || sub !== undefined;
  const body = (
    <>
      {mark !== undefined && <span className="flex h-5 w-4 shrink-0 items-center justify-center text-muted">{mark}</span>}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm text-fg">{title}</span>
        {line !== undefined && <span className={`truncate text-2xs tabular-nums ${tone === "danger" ? "text-danger" : "text-muted"}`}>{line}</span>}
        {sub !== undefined && <span className={`truncate text-2xs ${subTone === "danger" ? "text-danger" : "text-muted"}`}>{sub}</span>}
      </span>
    </>
  );
  const box = `flex min-h-8 min-w-0 flex-1 gap-2 text-left [@media(pointer:coarse)]:min-h-11 ${two ? "items-start py-1" : "items-center"}`;
  // Beside two lines, what closes the row stands on the first one.
  const side = two ? "flex h-7 shrink-0 items-center" : "flex shrink-0 items-center";
  return (
    <div className="group/side flex min-w-0 flex-col">
      <div className={`flex min-w-0 gap-1 ${two ? "items-start" : "items-center"}`}>
        {onPress === undefined ? (
          <div title={hint} className={box}>{body}</div>
        ) : (
          <button type="button" onClick={onPress} aria-label={label} title={hint} className={`tap press rounded-md [@media(hover:hover)]:hover:bg-raised ${box}`}>
            {body}
          </button>
        )}
        {more !== undefined && <span className={`${side} [@media(pointer:coarse)]:order-last ${SHOWN}`}>{more}</span>}
        {end !== undefined && acts === undefined && last === undefined && <span className={`${side} gap-1 text-2xs text-muted tabular-nums`}>{end}</span>}
        {(acts !== undefined || last !== undefined) && (
          // One cell for both, as wide as the wider, so nothing moves when they change places.
          <span className="grid shrink-0 items-center justify-items-end [@media(pointer:coarse)]:flex">
            <span className={`${side} col-start-1 row-start-1 gap-1 text-2xs text-muted tabular-nums [@media(pointer:coarse)]:order-2 ${UNDER}`}>{end}</span>
            <span className={`col-start-1 row-start-1 flex ${OVER} [@media(pointer:coarse)]:contents`}>
              {last !== undefined && <span className={`${side} [@media(pointer:coarse)]:order-3`}>{last}</span>}
              {acts !== undefined && <span className={`${side} [@media(pointer:coarse)]:order-1`}>{acts}</span>}
            </span>
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

/** The quiet `+` that adds: under a panel's rows, or where a list is still empty. */
export function AddLine({ label, onPress, expanded, ref }: { label: string; onPress: () => void; expanded?: boolean; ref?: Ref<HTMLButtonElement> }): ReactNode {
  return (
    <button
      ref={ref}
      type="button"
      {...(expanded !== undefined && { "aria-haspopup": "menu" as const, "aria-expanded": expanded })}
      onClick={onPress}
      className="tap press inline-flex min-h-8 items-center gap-2 self-start rounded-md text-sm text-muted hover:text-fg [@media(pointer:coarse)]:min-h-11"
    >
      <span className="flex size-4 items-center justify-center">
        <Icon as={Plus} size={14} />
      </span>
      {label}
    </button>
  );
}

/** One quiet line under rows: a plain one, or a toggle when `pressed` is said. */
export function SideNote({ children, tone = "muted", pressed, onPress, title, disabled = false }: { children: ReactNode; tone?: "muted" | "danger"; pressed?: boolean; onPress?: () => void; title?: string; disabled?: boolean }): ReactNode {
  const look = `min-w-0 truncate text-2xs ${tone === "danger" ? "text-danger" : "text-muted"}`;
  if (onPress === undefined) return <p title={title} className={`flex min-h-6 items-center ${look}`}><span className="truncate">{children}</span></p>;
  return (
    <button type="button" aria-pressed={pressed} disabled={disabled} title={title} onClick={onPress} className={`tap press flex min-h-8 items-center rounded-md text-left [@media(hover:hover)]:hover:text-fg [@media(pointer:coarse)]:min-h-11 ${look}`}>
      <span className="truncate">{children}</span>
    </button>
  );
}
