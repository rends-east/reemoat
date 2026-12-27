import { tapPad } from "./tapGrow.js";
import { ACT_WORD } from "./ActWord.js";
import { pillClasses } from "./Pill.js";
import { ChevronRight, Plus, Search, X } from "lucide-react";
import { useId, type ComponentType, type DragEventHandler, type KeyboardEventHandler, type ReactNode } from "react";
import { ControlLine } from "./controlSize.js";
import { Icon } from "./Icon.js";

type IconType = ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>;

/** The 240px column at the left: 8 round it, and blocks 16 apart whatever they hold, the first 16 under the head. Its head is the page header's height. */
export function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }): ReactNode {
  return (
    <ControlLine size="sm">
    <div className="flex min-h-0 flex-1 flex-col bg-ink">
      <div className="flex h-12 shrink-0 items-center gap-x-2 border-b border-edge pr-2 pl-4">
        <h2 className="min-w-0 flex-1 truncate text-base font-semibold">{title}</h2>
        <div className="flex shrink-0 items-center">{action}</div>
      </div>
      <PanelScroll>
        <div data-panel-body className="flex flex-col gap-y-4 [@media(pointer:coarse)]:gap-y-6">{children}</div>
      </PanelScroll>
    </div>
    </ControlLine>
  );
}

/** The scrolling part of a column: 8 at the sides and the foot, 16 under the head. */
export function PanelScroll({ children }: { children: ReactNode }): ReactNode {
  return <div className="relative min-h-0 flex-1 overflow-y-auto px-2 pt-4 pb-2">{children}</div>;
}

/** The body of a panel that has its head elsewhere (the drawer, a list beside a page). */
export function PanelBody({ children }: { children: ReactNode }): ReactNode {
  return (
    <ControlLine size="sm">
      <div data-panel-body className="flex min-w-0 flex-col gap-y-4 [@media(pointer:coarse)]:gap-y-6">{children}</div>
    </ControlLine>
  );
}

/** Pills of one line, 32 high; `action` ends the line. */
export function PanelTabs({ label, tabs, value, onChange, action }: { label: string; tabs: readonly string[]; value: string; onChange: (next: string) => void; action?: ReactNode }): ReactNode {
  return (
    <div className="@container flex items-center gap-x-1">
      <div role="tablist" aria-label={label} className="no-scrollbar flex min-w-0 flex-1 items-center gap-x-1 overflow-x-auto overscroll-x-contain">
        {tabs.map((one) => (
          <button
            key={one}
            type="button"
            role="tab"
            aria-selected={value === one}
            onClick={() => onChange(one)}
            className={pillClasses(value === one)}
          >
            {one}
          </button>
        ))}
      </div>
      {action}
    </div>
  );
}

/** A heading at 16, as high as its line, rows 4 below it. `action` stands beside the heading and makes it no higher. */
export function PanelSection({
  title,
  count,
  action,
  to,
  active = false,
  label,
  headDrag,
  over = false,
  children,
}: {
  title?: string;
  count?: number | string;
  action?: ReactNode;
  to?: string;
  active?: boolean;
  label?: string;
  /** The heading as a place something may be let go on. */
  headDrag?: Drag;
  over?: boolean;
  children: ReactNode;
}): ReactNode {
  return (
    <section aria-label={label ?? title} className="flex min-w-0 flex-col gap-y-1">
      {title !== undefined && (
        <div {...headDrag} className={`relative flex h-[18px] items-center gap-x-2 rounded-md px-2 ${over ? "outline-2 outline-edge-strong" : ""}`}>
          <h3 className="min-w-0 truncate text-2xs font-semibold text-faint">
            {to === undefined ? title : (
              <a href={to} aria-current={active ? "page" : undefined} className={`tap block hover:text-fg ${active ? "text-fg" : ""}`}><span className="block truncate">{title}</span></a>
            )}
          </h3>
          {count !== undefined && <span className="text-2xs text-faint tabular-nums">{count}</span>}
          {action !== undefined && <div className="absolute inset-y-0 right-0 z-10 flex items-center [&>*]:shrink-0">{action}</div>}
        </div>
      )}
      <div role="list" className="flex min-w-0 flex-col gap-y-1">{children}</div>
    </section>
  );
}

/** 8 at the panel's side, 16 more a level. */
const indented = (level: number): { paddingLeft: number } => ({ paddingLeft: 8 + 16 * level });

type Drag = { draggable?: boolean; onDragStart?: DragEventHandler; onDragEnd?: DragEventHandler; onDragOver?: DragEventHandler; onDragLeave?: DragEventHandler; onDrop?: DragEventHandler };

/** One row, its text at 40: a 16 place for icon or mark is always kept. The title is one line; `detail` lines use the whole width. */
export function PanelRow({
  icon,
  mark,
  label,
  detail,
  note,
  count,
  to,
  onPress,
  active = false,
  strong = false,
  faint = false,
  indent = 0,
  expanded,
  open,
  drop = false,
  actions,
  add,
  handle,
  face,
  slim = false,
  drag,
  rowKey,
  labelAria,
  foot,
  edit,
}: {
  icon?: IconType;
  mark?: ReactNode;
  label: ReactNode;
  detail?: ReactNode;
  note?: ReactNode;
  count?: number | string;
  to?: string;
  onPress?: () => void;
  active?: boolean;
  strong?: boolean;
  faint?: boolean;
  indent?: 0 | 1 | 2 | 3 | 4;
  /** A row that folds: the arrow takes the icon's place. */
  expanded?: boolean;
  open?: boolean;
  drop?: boolean;
  /** The row's "…", which positions itself against the row, at the right of the first line. */
  actions?: ReactNode;
  /** The row's "+": the same place as "…", one step left of it. */
  add?: { label: string; onPress: () => void };
  /** A person or an agent: 32 wide in the place, the text at 56 with its lines beside it. Only a conversation list asks. */
  face?: ReactNode;
  /** The face stands in the glyph's own column (a 20 face over 16), so the words begin where the menu's words do. */
  slim?: boolean;
  /** Takes the mark's place while the row is pointed at, and always under a finger. */
  handle?: ReactNode;
  drag?: Drag;
  rowKey?: string;
  labelAria?: string;
  /** What is its own control stands under the text, at its start. */
  foot?: ReactNode;
  /** A name being typed takes the link's place. */
  edit?: ReactNode;
}): ReactNode {
  const two = detail !== undefined;
  const tall = two && (face === undefined || slim);
  const folds = expanded !== undefined;
  const place = face ?? (folds ? <Icon as={ChevronRight} size={16} /> : icon !== undefined ? <Icon as={icon} size={16} /> : undefined);
  const yields = "group-hover/row:opacity-0 group-focus-within/row:opacity-0 group-has-[[aria-expanded=true]]/row:opacity-0 [@media(pointer:coarse)]:opacity-100";
  const room = add !== undefined ? "[@media(pointer:coarse)]:pr-20" : actions !== undefined ? "[@media(pointer:coarse)]:pr-12" : "";
  const body = (
    <>
      <span data-face={face !== undefined ? "" : undefined} className={`flex shrink-0 items-center justify-center text-muted ${face !== undefined && !slim ? "size-8" : "h-[22px] w-4"} ${folds ? `transition-transform ${expanded ? "rotate-90" : ""}` : ""} ${handle !== undefined ? "group-hover/row:opacity-0 group-focus-within/row:opacity-0 [@media(pointer:coarse)]:opacity-0" : ""}`}>{place}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-x-2">
          <span data-title className={`min-w-0 flex-1 truncate text-sm ${strong ? "font-semibold" : active ? "font-medium" : ""} ${faint ? "text-faint" : ""}`}>{label}</span>
          {(note !== undefined || (!two && (count !== undefined || mark !== undefined))) && (
            <span data-note="" className={`flex shrink-0 items-center gap-x-2 text-2xs text-faint tabular-nums ${actions !== undefined || add !== undefined ? yields : ""}`}>
              {note}
              {!two && count}
              {!two && mark}
            </span>
          )}
        </span>
        {two ? (
          <span className="flex min-w-0 items-start gap-x-2">
            <span className="flex min-w-0 flex-1 flex-col">{detail}</span>
            {(count !== undefined || mark !== undefined) && (
              <span className="flex h-5 shrink-0 items-center gap-x-2 text-2xs text-faint tabular-nums">
                {count}
                {mark}
              </span>
            )}
          </span>
        ) : (
          detail
        )}
      </span>
    </>
  );
  const classes = `tap flex w-full min-w-0 gap-x-2 rounded-md pr-2 text-left ${face !== undefined && !slim ? "items-center py-2" : tall ? (foot !== undefined ? "items-start pt-2" : "items-start py-2") : "min-h-8 items-center [@media(pointer:coarse)]:min-h-11"} ${room}`;
  const hover = "opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(pointer:coarse)]:opacity-100";
  return (
    <div
      role="listitem"
      data-row={rowKey}
      data-panel-row=""
      {...drag}
      className={`group/row relative rounded-md ${active ? "bg-raised" : "hover:bg-raised"} ${drop ? "outline-2 outline-edge-strong" : ""}`}
    >
      {handle !== undefined && <div className={`absolute top-0 bottom-0 left-2 z-10 flex w-4 items-center justify-center ${hover}`}>{handle}</div>}
      {edit !== undefined ? (
        <div style={indented(indent)} className="flex min-h-8 items-center pr-2 [@media(pointer:coarse)]:min-h-11">{edit}</div>
      ) : to !== undefined ? (
        <a href={to} style={indented(indent)} data-open aria-label={labelAria} aria-current={active ? "page" : undefined} className={classes}>{body}</a>
      ) : (
        <button type="button" style={indented(indent)} data-open aria-label={labelAria} onClick={onPress} aria-expanded={open} aria-current={active ? "page" : undefined} className={classes}>{body}</button>
      )}
      {foot !== undefined && <div className="pr-2 pb-2 pl-8 pt-1">{foot}</div>}
      {add !== undefined && (
        <button
          type="button"
          aria-label={add.label}
          title={add.label}
          onClick={add.onPress}
          className={`tap press absolute top-1/2 right-8 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:bg-edge hover:text-fg focus-visible:opacity-100 [@media(pointer:coarse)]:size-11 [@media(pointer:coarse)]:right-11 ${hover}`}
        >
          <Icon as={Plus} size={16} />
        </button>
      )}
      {actions !== undefined && <div className="pointer-events-none absolute inset-y-0 left-0 -right-1 [&>*]:pointer-events-auto">{actions}</div>}
    </div>
  );
}

/** A text button under a row's text, at the text's start. */
export function PanelAction({ children, onPress }: { children: ReactNode; onPress: () => void }): ReactNode {
  return (
    <button type="button" onClick={onPress} className={`tap relative rounded-md text-xs ${ACT_WORD} [@media(pointer:coarse)]:after:absolute [@media(pointer:coarse)]:after:-inset-y-3 [@media(pointer:coarse)]:after:inset-x-0 [@media(pointer:coarse)]:after:content-['']`}>
      {children}
    </button>
  );
}

/** A plain second line of a row: small, muted, one line (or two). */
export function PanelDetail({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "faint" | "danger" | "fg" }): ReactNode {
  const colour = { muted: "text-muted", faint: "text-faint", danger: "text-danger", fg: "text-fg font-medium" }[tone];
  return <span className={`block truncate text-xs ${colour}`}>{children}</span>;
}

/** What a list says when it has nothing, or what stands under it: one small sentence, at the heading's 16. */
export function PanelNote({ children, role = "status" }: { children: ReactNode; role?: "status" | "alert" | "none" }): ReactNode {
  return <p role={role === "none" ? undefined : role} className={`px-2 text-xs ${role === "alert" ? "text-danger" : "text-faint"}`}>{children}</p>;
}

/** A row that is a name being typed: the same place, the same height. */
export function PanelRename({ value, label, max, onDone, onCancel }: { value: string; label: string; max: number; onDone: (next: string) => void; onCancel: () => void }): ReactNode {
  return (
    <input
      autoFocus
      defaultValue={value}
      maxLength={max}
      aria-label={label}
      onBlur={(event) => onDone(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") onCancel();
      }}
      className="h-8 w-full min-w-0 rounded-field bg-fill px-2 text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-focus contrast-more:border contrast-more:border-edge-strong [@media(pointer:coarse)]:h-11"
    />
  );
}

/** The search over a panel: one 32 high field, its clear button inside it. */
export function PanelSearch({
  value,
  label,
  placeholder,
  controls,
  clearLabel,
  onChange,
  onKeyDown,
}: {
  value: string;
  label: string;
  placeholder: string;
  controls?: string;
  clearLabel: string;
  onChange: (next: string) => void;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
}): ReactNode {
  const id = useId();
  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-faint"><Icon as={Search} size={16} /></span>
      <input
        id={id}
        type="search"
        value={value}
        aria-label={label}
        placeholder={placeholder}
        aria-controls={controls}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        className="h-9 w-full rounded-capsule bg-fill pr-8 pl-8 text-sm text-fg outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-focus contrast-more:border contrast-more:border-edge-strong [&::-webkit-search-cancel-button]:hidden"
      />
      {value !== "" && (
        <button type="button" aria-label={clearLabel} onClick={() => onChange("")} className={`tap absolute top-1/2 right-0 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:text-fg ${tapPad(32, true)}`}>
          <Icon as={X} size={16} />
        </button>
      )}
    </div>
  );
}
