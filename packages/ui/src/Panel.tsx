import { tapPad } from "./tapGrow.js";
import { pillClasses } from "./Pill.js";
import { ChevronRight, Plus, Search, X } from "lucide-react";
import { useId, type ComponentType, type HTMLAttributes, type KeyboardEventHandler, type MouseEvent, type ReactNode } from "react";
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
  return <div className="relative min-h-0 flex-1 overflow-y-auto px-bar-2 pt-4 pb-2">{children}</div>;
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
  lead,
  count,
  action,
  more,
  to,
  active = false,
  label,
  headDrag,
  dropId,
  over = false,
  children,
}: {
  title?: string;
  /** A row of controls in the heading's place, drawn as it is and always whole. */
  lead?: ReactNode;
  count?: number | string;
  action?: ReactNode;
  /** Seen on hover and focus, and always under a finger: the "…" of the heading. */
  more?: ReactNode;
  to?: string;
  active?: boolean;
  label?: string;
  /** The heading as a place a dragged row may be let go on: its `data-drop`. */
  dropId?: string;
  /** The heading as a place something may be let go on. */
  headDrag?: Drag;
  over?: boolean;
  children?: ReactNode;
}): ReactNode {
  return (
    <section aria-label={label ?? title} className="flex min-w-0 flex-col gap-y-1">
      {lead}
      {title !== undefined && lead === undefined && (
        <div {...headDrag} data-drop={dropId} className={`group/head relative flex h-[18px] items-center gap-x-2 rounded-md px-2 data-[over]:outline-2 data-[over]:outline-edge-strong ${over ? "outline-2 outline-edge-strong" : ""}`}>
          <h3 className="min-w-0 truncate text-2xs font-semibold text-faint">
            {to === undefined ? title : (
              <a href={to} aria-current={active ? "page" : undefined} className={`tap block hover:text-fg ${active ? "text-fg" : ""}`}><span className="block truncate">{title}</span></a>
            )}
          </h3>
          {count !== undefined && <span className="text-2xs text-faint tabular-nums">{count}</span>}
          {(action !== undefined || more !== undefined) && (
            <div className="absolute inset-y-0 right-0 z-10 flex items-center [&>*]:shrink-0">
              {more !== undefined && <span className="flex opacity-0 group-hover/head:opacity-100 group-focus-within/head:opacity-100 group-has-[[aria-expanded=true]]/head:opacity-100 [@media(pointer:coarse)]:opacity-100">{more}</span>}
              {action}
            </div>
          )}
        </div>
      )}
      {children !== null && children !== undefined && <div role="list" className="flex min-w-0 flex-col gap-y-1">{children}</div>}
    </section>
  );
}

// A click leaves no focus on the row, which would keep its "…" shown over the count.
const NO_FOCUS = (event: { preventDefault: () => void }): void => event.preventDefault();

/** 8 at the panel's side, 16 more a level. */
const indented = (level: number): { paddingLeft: number } => ({ paddingLeft: 8 + 16 * level });

type Drag = HTMLAttributes<HTMLDivElement> & { draggable?: boolean; "data-dragging"?: "" };

/** What `useReorder` moves: one item of a list, which may be a row and what stands under it. */
export function PanelItem({ drag, children }: { drag: Record<string, unknown>; children: ReactNode }): ReactNode {
  return (
    <div role="none" {...drag} className="min-w-0">
      {children}
    </div>
  );
}

/** One row, its text at 40: a 16 place for icon or mark is always kept. The title is one line; `detail` lines use the whole width. */
export function PanelRow({
  icon,
  sign,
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
  onFold,
  drop = false,
  actions,
  add,
  act,
  also,
  title,
  dropId,
  face,
  slim = false,
  drag,
  rowKey,
  labelAria,
  edit,
  hover: pointer,
  onContext,
}: {
  icon?: IconType;
  /** A second 16 place before the title, for what the thing itself wears beside its fold arrow or its status. */
  sign?: ReactNode;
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
  /** The arrow alone folds; the row itself leads on. */
  onFold?: { label: string; press: () => void };
  drop?: boolean;
  /** The row's "…", which positions itself against the row, at the right of the first line. */
  actions?: ReactNode;
  /** The row's "+": the same place as "…", one step left of it. */
  add?: { label: string; onPress: () => void };
  /** One act on hover, in the dot's place and left of "…"; `touch: false` leaves it to the "…" under a finger. */
  act?: { icon: IconType; label: string; onPress: () => void; touch?: boolean };
  /** A second act on hover, left of `act`; a finger has it in the "…". */
  also?: { icon: IconType; label: string; onPress: (at: HTMLElement) => void };
  /** What a cut row says whole, on hover. */
  title?: string;
  /** The row as a place a dragged row may be let go on: its `data-drop`. */
  dropId?: string;
  /** A person or an agent: 32 wide in the place, the text at 56 with its lines beside it. Only a conversation list asks. */
  face?: ReactNode;
  /** The face stands in the glyph's own column (a 20 face over 16), so the words begin where the menu's words do. */
  slim?: boolean;
  drag?: Drag;
  rowKey?: string;
  labelAria?: string;
  /** A name being typed takes the link's place. */
  edit?: ReactNode;
  /** The pointer over the row, for a card at its side. */
  hover?: Pick<HTMLAttributes<HTMLDivElement>, "onPointerDown" | "onPointerMove" | "onPointerLeave">;
  /** The right button on the row: its menu, at the pointer. */
  onContext?: (at: { x: number; y: number }) => void;
}): ReactNode {
  const here: { icon: IconType; label: string; onPress: () => void; touch?: boolean } | undefined = act ?? (add === undefined ? undefined : { icon: Plus, ...add });
  const two = detail !== undefined;
  const tall = two && (face === undefined || slim);
  const folds = expanded !== undefined;
  const apart = folds && onFold !== undefined;
  const place = face ?? (apart ? undefined : folds ? <Icon as={ChevronRight} size={16} /> : icon !== undefined ? <Icon as={icon} size={16} /> : undefined);
  const yields = "group-hover/row:max-w-0 group-hover/row:overflow-hidden group-hover/row:opacity-0 group-focus-within/row:max-w-0 group-focus-within/row:overflow-hidden group-focus-within/row:opacity-0 group-has-[[aria-haspopup][aria-expanded=true]]/row:max-w-0 group-has-[[aria-haspopup][aria-expanded=true]]/row:overflow-hidden group-has-[[aria-haspopup][aria-expanded=true]]/row:opacity-0 [@media(pointer:coarse)]:max-w-none [@media(pointer:coarse)]:opacity-100";
  const still = face !== undefined && !slim;
  const gone = "group-hover/row:opacity-0 group-focus-within/row:opacity-0 group-has-[[aria-haspopup][aria-expanded=true]]/row:opacity-0 [@media(pointer:coarse)]:opacity-100";
  const clear =
    also !== undefined
      ? "group-hover/row:max-w-[calc(100%-5.25rem)] group-focus-within/row:max-w-[calc(100%-5.25rem)] group-has-[[aria-haspopup][aria-expanded=true]]/row:max-w-[calc(100%-5.25rem)] [@media(pointer:coarse)]:max-w-full"
      : here !== undefined
      ? "group-hover/row:max-w-[calc(100%-3.5rem)] group-focus-within/row:max-w-[calc(100%-3.5rem)] group-has-[[aria-haspopup][aria-expanded=true]]/row:max-w-[calc(100%-3.5rem)] [@media(pointer:coarse)]:max-w-full"
      : actions !== undefined
        ? "group-hover/row:max-w-[calc(100%-1.75rem)] group-focus-within/row:max-w-[calc(100%-1.75rem)] group-has-[[aria-haspopup][aria-expanded=true]]/row:max-w-[calc(100%-1.75rem)] [@media(pointer:coarse)]:max-w-full"
        : "";
  const level = face !== undefined && !slim ? "top-1 [@media(pointer:coarse)]:top-1/2 [@media(pointer:coarse)]:-translate-y-1/2" : "top-1/2 -translate-y-1/2";
  const room = here !== undefined && here.touch !== false ? "[@media(pointer:coarse)]:pr-20" : actions !== undefined ? "[@media(pointer:coarse)]:pr-12" : "";
  const body = (
    <>
      <span data-face={face !== undefined ? "" : undefined} className={`flex shrink-0 items-center justify-center text-muted ${face !== undefined && !slim ? "size-8" : "h-[22px] w-4"} ${folds && !apart ? `transition-transform ${expanded ? "rotate-90" : ""}` : ""}`}>{place}</span>
      {sign !== undefined && <span className="flex h-[22px] w-4 shrink-0 items-center justify-center text-muted">{sign}</span>}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-x-2">
          <span data-title className={`min-w-0 flex-1 truncate text-sm ${clear} ${strong ? "font-semibold" : active ? "font-medium" : ""} ${faint ? "text-faint" : ""}`}>{label}</span>
          {(note !== undefined || (!two && (count !== undefined || mark !== undefined))) && (
            <span data-note="" className={`flex shrink-0 items-center gap-x-2 text-2xs whitespace-nowrap text-faint tabular-nums ${actions !== undefined || here !== undefined ? (still ? gone : yields) : ""}`}>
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
              <span className={`flex shrink-0 items-center gap-x-2 text-2xs text-faint tabular-nums ${still ? `h-4 ${actions !== undefined || here !== undefined ? gone : ""}` : "h-5"}`}>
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
  const classes = `tap flex w-full min-w-0 gap-x-2 rounded-md pr-2 text-left ${face !== undefined && !slim ? "items-center py-2" : tall ? "items-start py-2" : "min-h-8 items-center [@media(pointer:coarse)]:min-h-11"} ${room}`;
  const hover = "opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(pointer:coarse)]:opacity-100";
  return (
    <div
      role="listitem"
      data-row={rowKey}
      data-panel-row=""
      data-drop={dropId}
      {...drag}
      {...pointer}
      {...(onContext !== undefined && { onContextMenu: (event: MouseEvent) => (event.preventDefault(), onContext({ x: event.clientX, y: event.clientY })) })}
      className={`group/row relative rounded-md data-[dragging]:bg-surface data-[dragging]:shadow-lg data-[over]:outline-2 data-[over]:outline-edge-strong ${active ? "bg-raised" : "hover:bg-raised"} ${drop ? "outline-2 outline-edge-strong" : ""}`}
    >
      {edit !== undefined ? (
        <div style={indented(indent)} className="flex min-h-8 items-center pr-2 [@media(pointer:coarse)]:min-h-11">{edit}</div>
      ) : to !== undefined ? (
        <a href={to} onMouseDown={apart ? NO_FOCUS : undefined} style={indented(indent)} data-open aria-label={labelAria} title={title} aria-current={active ? "page" : undefined} className={classes}>{body}</a>
      ) : (
        <button type="button" style={indented(indent)} data-open aria-label={labelAria} title={title} onClick={onPress} aria-expanded={open} aria-current={active ? "page" : undefined} className={classes}>{body}</button>
      )}
      {apart && edit === undefined && (
        <button
          type="button"
          aria-label={onFold.label}
          aria-expanded={expanded}
          onClick={onFold.press}
          onMouseDown={NO_FOCUS}
          style={{ left: 16 * indent }}
          className="tap press absolute inset-y-0 flex w-8 items-center justify-center rounded-md text-muted hover:text-fg [@media(pointer:coarse)]:-translate-x-2 [@media(pointer:coarse)]:w-11"
        >
          <span className={`flex transition-transform ${expanded ? "rotate-90" : ""}`}><Icon as={ChevronRight} size={16} /></span>
        </button>
      )}
      {here !== undefined && (
        <button
          type="button"
          aria-label={here.label}
          title={here.label}
          onClick={here.onPress}
          className={`tap press absolute ${level} right-8 flex size-8 items-center justify-center rounded-md text-muted hover:bg-edge hover:text-fg focus-visible:opacity-100 [@media(pointer:coarse)]:size-11 [@media(pointer:coarse)]:right-11 ${here.touch === false ? "[@media(pointer:coarse)]:hidden " : ""}group-data-[dragging]/row:hidden ${hover}`}
        >
          <Icon as={here.icon} size={16} />
        </button>
      )}
      {also !== undefined && (
        <button
          type="button"
          aria-label={also.label}
          title={also.label}
          onClick={(event) => also.onPress(event.currentTarget)}
          className={`tap press absolute ${level} right-16 flex size-8 items-center justify-center rounded-md text-muted hover:bg-edge hover:text-fg focus-visible:opacity-100 [@media(pointer:coarse)]:hidden ${hover}`}
        >
          <Icon as={also.icon} size={16} />
        </button>
      )}
      {actions !== undefined && <div className="pointer-events-none absolute inset-y-0 left-0 right-[min(0px,calc(var(--bar,0px)-4px))] group-data-[dragging]/row:hidden [&>*]:pointer-events-auto">{actions}</div>}
    </div>
  );
}

/** A plain second line of a row: small, muted, one line (or two). */
export function PanelDetail({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "faint" | "danger" | "fg" }): ReactNode {
  const colour = { muted: "text-muted", faint: "text-faint", danger: "text-danger", fg: "text-fg font-medium" }[tone];
  return <span className={`block truncate text-xs ${colour}`}>{children}</span>;
}

/** What a list says when it has nothing, or what stands under it: one small sentence, at the heading's 16; `row` is as high as a row with its words where a row's begin. */
export function PanelNote({ children, role = "status", row = false }: { children: ReactNode; role?: "status" | "alert" | "none"; row?: boolean }): ReactNode {
  return <p role={role === "none" ? undefined : role} className={`text-xs ${row ? "flex min-h-8 items-center pr-2 pl-8 [@media(pointer:coarse)]:min-h-11" : "px-2"} ${role === "alert" ? "text-danger" : "text-faint"}`}>{children}</p>;
}

/** A row that is a name being typed: the same place, the same height. */
export function PanelRename({ value, label, max, onDone, onCancel }: { value: string; label: string; max: number; onDone: (next: string) => void; onCancel: () => void }): ReactNode {
  return (
    <input
      autoFocus
      onFocus={(event) => event.currentTarget.select()}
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
