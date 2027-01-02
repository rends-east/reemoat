import { shortcutAttrs } from "./shortcut.js";
import { createContext, useContext, type MouseEvent, type ReactNode } from "react";
import type { IconType } from "./Button.js";
import { Icon } from "./Icon.js";
import { useRowLock } from "./Lock.js";
import { Text } from "./Text.js";

type Look = "box" | "plain";
const Looking = createContext<Look>("box");
const Hanging = createContext(false);

export function RowsHang({ children }: { children: ReactNode }): ReactNode {
  return <Hanging value>{children}</Hanging>;
}

export function List({ label, look = "box", children }: { label?: string; look?: Look; children: ReactNode }): ReactNode {
  return (
    <Looking value={look}>
      <div aria-label={label} {...(look === "box" && { "data-box": "", "data-rows": "" })} className="@container min-w-0 [&>:last-child]:after:hidden [&>:last-child>:last-child]:after:hidden">
        {children}
      </div>
    </Looking>
  );
}

const GRIP_OUT = "contents sm:pointer-fine:absolute sm:pointer-fine:top-1/2 sm:pointer-fine:left-1 sm:pointer-fine:flex sm:pointer-fine:-translate-y-1/2 sm:pointer-fine:opacity-0 sm:pointer-fine:group-hover/row:opacity-100 sm:pointer-fine:group-focus-within/row:opacity-100 sm:pointer-fine:[[data-dragging]_&]:opacity-100";

export function ListRow({
  title,
  note,
  htmlFor,
  stacked = false,
  own = false,
  marker,
  menu,
  current = false,
  grip,
  lead,
  portrait = false,
  aside,
  mark,
  href,
  onOpen,
  rowKey,
  quick,
  onContext,
  locked,
  children,
}: {
  locked?: string;
  title: ReactNode;
  note?: ReactNode;
  htmlFor?: string;
  stacked?: boolean;
  own?: boolean;
  marker?: string | false;
  menu?: ReactNode;
  current?: boolean;
  grip?: ReactNode;
  lead?: ReactNode;
  portrait?: boolean;
  aside?: ReactNode;
  mark?: ReactNode;
  href?: string;
  onOpen?: () => void;
  rowKey?: string;
  quick?: readonly { icon: IconType; label: string; onPress: (at: HTMLElement) => void; shortcut?: string }[];
  onContext?: (at: { x: number; y: number }) => void;
  children?: ReactNode;
}): ReactNode {
  const lock = useRowLock(locked);
  const hung = useContext(Hanging);
  const words = href === undefined ? title : <a href={href} {...(onOpen !== undefined && { onClick: (event: MouseEvent) => (event.preventDefault(), onOpen()) })} className="after:absolute after:inset-0">{title}</a>;
  const name = <Text weight={500}>{words}</Text>;
  const plain = useContext(Looking) === "plain";
  const hang = hung && !plain;
  const context = onContext === undefined ? undefined : (event: MouseEvent): void => (event.preventDefault(), onContext({ x: event.clientX, y: event.clientY }));
  const under = quick === undefined ? "" : "[@media(pointer:fine)]:group-hover/row:invisible [@media(pointer:fine)]:group-focus-within/row:invisible";
  const held = grip === undefined ? null : <span className={hang ? GRIP_OUT : "contents"}>{grip}</span>;
  return lock.hold(
    <div
      {...lock.attrs}
      aria-current={current ? "true" : undefined}
      data-row={rowKey}
      onContextMenu={context}
      data-dense=""
      data-cols={plain || stacked || own ? undefined : ""}
      data-led={portrait ? "" : undefined}
      data-dotted={hang && menu !== undefined ? "" : undefined}
      data-gripped={hang && grip !== undefined ? "" : undefined}
      data-setting={marker === false ? undefined : (marker ?? (typeof title === "string" ? title : undefined))}
      className={`group/row relative flex min-h-11 after:pointer-events-none after:absolute after:bottom-0 after:h-px after:bg-edge ${plain ? "after:inset-x-0" : "-mx-2 rounded-md after:inset-x-2"} ${current ? "bg-chosen!" : ""} gap-x-4 gap-y-2 ${plain ? "px-0" : "px-2"} py-3 leading-5 data-lit:bg-chosen data-lit:ring-2 data-lit:ring-brand data-lit:ring-inset ${menu === undefined ? "" : plain ? "pr-10" : "pr-12 max-sm:pointer-fine:pr-2 max-sm:pointer-fine:hover:pr-12 max-sm:pointer-fine:focus-within:pr-12 max-sm:pointer-fine:has-aria-expanded:pr-12 hover:bg-hover focus-within:bg-hover"} ${stacked ? "flex-col sm:flex-row sm:items-center" : "items-center"} ${lock.look}`}
    >
      {(lead !== undefined || grip !== undefined) && (
        <span data-cell="lead" className={`flex min-w-5 shrink-0 items-center justify-center gap-1 ${hang ? (lead === undefined ? "sm:pointer-fine:contents" : "sm:pointer-fine:justify-start") : ""}`}>
          {held}
          {lead}
        </span>
      )}
      <div data-cell="title" className="min-w-0 flex-1">
        {htmlFor === undefined ? <span data-row-title="" className="block [&_[aria-haspopup]]:-my-2 [@media(pointer:coarse)]:[&_a.tap]:-my-3">{name}</span> : <label data-row-title="" htmlFor={htmlFor} className="block">{name}</label>}
        {note !== undefined && <div className="min-w-0"><Text role="small" tone="muted">{note}</Text></div>}
        {aside !== undefined && <div className="min-w-0 @min-[480px]:hidden"><Text role="small" tone="muted">{aside}</Text></div>}
      </div>
      {aside !== undefined && <div data-cell="aside" className={`hidden shrink-0 @min-[480px]:block ${under}`}><Text role="small" tone="muted">{aside}</Text></div>}
      {children !== undefined && children !== false && <div data-cell="end" className={stacked ? "w-full sm:w-72 sm:shrink-0" : "-my-2 flex shrink-0 items-center gap-2 [&>[data-words]:last-child]:-mr-3 [&>[data-words]:last-child]:max-w-none [&>:last-child>[data-words]:last-child]:-mr-3 [&>:last-child>[data-words]:last-child]:max-w-none"}>{children}</div>}
      {mark !== undefined && <span data-cell="mark" className={`flex shrink-0 items-center ${under}`}>{mark}</span>}
      {quick !== undefined && (
        <span className={`absolute top-1/2 right-10 z-10 flex -translate-y-1/2 gap-x-1 rounded-md bg-(--ground,var(--color-page)) ${current ? "wash-chosen" : "wash-hover"} opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 [@media(pointer:coarse)]:hidden`}>
          {quick.map((one) => (
            <button {...shortcutAttrs(one.shortcut)} key={one.label} type="button" aria-label={one.label} title={one.label} onClick={(event) => one.onPress(event.currentTarget)} className="tap press flex size-8 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-fg">
              <Icon as={one.icon} size={16} />
            </button>
          ))}
        </span>
      )}
      {menu}
      {lock.note}
    </div>,
  );
}
