import { createContext, useContext, type MouseEvent, type ReactNode } from "react";
import type { IconType } from "./Button.js";
import { Icon } from "./Icon.js";
import { Text } from "./Text.js";

type Look = "box" | "plain";
const Looking = createContext<Look>("box");

/**
 * Rows under hairlines that start at the text. `box` (settings, forms) is a ground with no edge; `plain` (a list in a page) has hairlines only and no side padding.
 * Not clipped, so a menu opened from a row stands over what follows. Its own width, not the window's, decides how a row's `aside` is placed.
 */
export function List({ label, look = "box", children }: { label?: string; look?: Look; children: ReactNode }): ReactNode {
  return (
    <Looking value={look}>
      <div aria-label={label} {...(look === "box" && { "data-box": "" })} className={`@container min-w-0 [&>:last-child]:after:hidden [&>:last-child>:last-child]:after:hidden ${look === "box" ? "rounded-sheet bg-surface [--field:var(--color-fill)] contrast-more:border contrast-more:border-edge-strong" : ""}`}>
        {children}
      </div>
    </Looking>
  );
}

/** 44 high, 8 above and below a longer text: the title with its note under it at the left, the control at the right. */
export function ListRow({
  title,
  note,
  htmlFor,
  stacked = false,
  marker,
  menu,
  current = false,
  lead,
  aside,
  mark,
  href,
  onOpen,
  rowKey,
  quick,
  onContext,
  children,
}: {
  title: ReactNode;
  note?: ReactNode;
  htmlFor?: string;
  stacked?: boolean;
  marker?: string | false;
  /** The row's "…": the row keeps 48px at its right for it and wears its ground on hover and focus. */
  menu?: ReactNode;
  /** The row that is open elsewhere on the page. */
  current?: boolean;
  /** A face or glyph before the words, which stand level with each other beside it. */
  lead?: ReactNode;
  /** Short text at the right, on the title's line; under the title when the list is narrower than 480px. */
  aside?: ReactNode;
  /** A `Dot` or count at the row's end, after what is beside it. */
  mark?: ReactNode;
  /** Where the row leads: the title is the link and its press covers the whole row; `onOpen` runs in its place when the page does the leading itself. */
  href?: string;
  onOpen?: () => void;
  /** What keys find the row by. */
  rowKey?: string;
  /** Acts seen on hover and focus, left of the "…", over what stands at the row's end; a finger has them in the "…". */
  quick?: readonly { icon: IconType; label: string; onPress: (at: HTMLElement) => void }[];
  onContext?: (at: { x: number; y: number }) => void;
  children?: ReactNode;
}): ReactNode {
  const words = href === undefined ? title : <a href={href} {...(onOpen !== undefined && { onClick: (event: MouseEvent) => (event.preventDefault(), onOpen()) })} className="after:absolute after:inset-0">{title}</a>;
  const name = <Text weight={500}>{words}</Text>;
  const plain = useContext(Looking) === "plain";
  const context = onContext === undefined ? undefined : (event: MouseEvent): void => (event.preventDefault(), onContext({ x: event.clientX, y: event.clientY }));
  const under = quick === undefined ? "" : "[@media(pointer:fine)]:group-hover/row:invisible [@media(pointer:fine)]:group-focus-within/row:invisible";
  return (
    <div
      aria-current={current ? "true" : undefined}
      data-row={rowKey}
      onContextMenu={context}
      data-dense=""
      data-setting={marker === false ? undefined : (marker ?? (typeof title === "string" ? title : undefined))}
      className={`group/row relative flex min-h-11 after:pointer-events-none after:absolute after:right-0 after:bottom-0 after:h-px after:bg-edge ${plain ? "after:left-0" : "after:left-4"} ${current ? "bg-raised" : ""} gap-x-4 gap-y-2 ${plain ? "px-0" : "px-4"} py-3 leading-5 transition-colors data-lit:bg-raised data-lit:ring-2 data-lit:ring-brand data-lit:ring-inset first:data-lit:rounded-t-sheet last:data-lit:rounded-b-sheet ${menu === undefined ? "" : plain ? "pr-10" : "pr-12 first:rounded-t-lg last:rounded-b-lg hover:bg-raised/60 focus-within:bg-raised/60"} ${stacked ? "flex-col sm:flex-row sm:items-center" : "items-center"}`}
    >
      {lead !== undefined && <span className="flex min-w-5 shrink-0 items-center justify-center">{lead}</span>}
      <div className="min-w-0 flex-1">
        {htmlFor === undefined ? <span className="block">{name}</span> : <label htmlFor={htmlFor} className="block">{name}</label>}
        {note !== undefined && <div className="min-w-0"><Text role="small" tone="muted">{note}</Text></div>}
        {aside !== undefined && <div className="min-w-0 @min-[480px]:hidden"><Text role="small" tone="muted">{aside}</Text></div>}
      </div>
      {aside !== undefined && <div className={`hidden shrink-0 @min-[480px]:block ${under}`}><Text role="small" tone="muted">{aside}</Text></div>}
      {children !== undefined && <div className={stacked ? "w-full sm:w-72 sm:shrink-0" : "-my-2 flex shrink-0 items-center gap-2 [&>[data-words]:last-child]:-mr-3 [&>[data-words]:last-child]:max-w-none [&>:last-child>[data-words]:last-child]:-mr-3 [&>:last-child>[data-words]:last-child]:max-w-none"}>{children}</div>}
      {mark !== undefined && <span className={`flex shrink-0 items-center ${under}`}>{mark}</span>}
      {quick !== undefined && (
        <span className="absolute top-1/2 right-10 z-10 flex -translate-y-1/2 gap-x-1 rounded-md bg-raised opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 [@media(pointer:coarse)]:hidden">
          {quick.map((one) => (
            <button key={one.label} type="button" aria-label={one.label} title={one.label} onClick={(event) => one.onPress(event.currentTarget)} className="tap press flex size-8 items-center justify-center rounded-md text-muted hover:bg-edge hover:text-fg">
              <Icon as={one.icon} size={16} />
            </button>
          ))}
        </span>
      )}
      {menu}
    </div>
  );
}
