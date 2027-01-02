import type { Pressable } from "./reorder.js";
import { hushRing } from "./modality.js";
import { shortcutAttrs } from "./shortcut.js";
import { tapPad } from "./tapGrow.js";
import { ChevronRight, Eye, EyeClosed, GripVertical, Plus, Search, X } from "lucide-react";
import { useContext, createContext, useId, useLayoutEffect, useRef, useState, type ComponentType, type HTMLAttributes, type KeyboardEventHandler, type MouseEvent, type ReactNode } from "react";
import { ControlLine } from "./controlSize.js";
import { Icon } from "./Icon.js";
import { SIGNS } from "./Signs.js";

type IconType = ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>;

export function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }): ReactNode {
  return (
    <ControlLine size="sm">
    <div className="flex min-h-0 flex-1 flex-col bg-panel">
      <div className="flex h-12 shrink-0 items-center gap-x-2 border-b border-transparent pr-2 pl-4">
        <h2 className="min-w-0 flex-1 truncate text-base font-semibold">{title}</h2>
        <div className="flex shrink-0 items-center">{action}</div>
      </div>
      <PanelScroll>
        <div data-panel-body className="flex flex-col gap-y-3 [@media(pointer:coarse)]:gap-y-6">{children}</div>
      </PanelScroll>
    </div>
    </ControlLine>
  );
}

export function PanelScroll({ children }: { children: ReactNode }): ReactNode {
  return <div className="relative min-h-0 flex-1 overflow-y-auto px-bar-2 pt-1 pb-2 [@media(pointer:coarse)]:pt-4">{children}</div>;
}

export function PanelBody({ children }: { children: ReactNode }): ReactNode {
  return (
    <ControlLine size="sm">
      <div data-panel-body className="flex min-w-0 flex-col gap-y-3 [@media(pointer:coarse)]:gap-y-6">{children}</div>
    </ControlLine>
  );
}

const Headed = createContext(false);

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
  lead?: ReactNode;
  count?: number | string;
  action?: ReactNode;
  more?: ReactNode;
  to?: string;
  active?: boolean;
  label?: string;
  dropId?: string;
  headDrag?: Drag;
  over?: boolean;
  children?: ReactNode;
}): ReactNode {
  return (
    <section aria-label={label ?? title} data-strip-alone={lead !== undefined && (children === null || children === undefined) ? "" : undefined} className={`flex min-w-0 flex-col ${lead === undefined ? "gap-y-0.5 [@media(pointer:coarse)]:gap-y-1" : "gap-y-2"}`}>
      {lead !== undefined && <div className="flex h-7 items-center [&>*]:flex-1 [&>*]:gap-x-0 [&_div:has(>[role=tablist])]:min-w-0 [@media(pointer:coarse)]:h-auto">{lead}</div>}
      {title !== undefined && lead === undefined && (
        <div {...headDrag} data-panel-head="" data-drop={dropId} className={`group/head [@media(pointer:fine)]:[[data-panel-body]>section:first-child>&]:h-[23px] [@media(pointer:fine)]:[[data-panel-body]>section:first-child>&]:items-end [@media(pointer:fine)]:[[data-panel-body]>.contents:first-child>section:first-child>&]:h-[23px] [@media(pointer:fine)]:[[data-panel-body]>.contents:first-child>section:first-child>&]:items-end relative flex h-[18px] items-center leading-[18px] gap-x-2 rounded-md px-2 data-[over]:outline-2 data-[over]:outline-edge-strong [[data-strip-alone]+section>&]:h-6 [[data-strip-alone]+section>&]:items-center [@media(pointer:coarse)]:[[data-strip-alone]+section>&]:h-4 ${over ? "outline-2 outline-edge-strong" : ""}`}>
          <h3 className="min-w-0 truncate text-2xs leading-[18px] font-semibold text-faint">
            {to === undefined ? title : (
              <a href={to} aria-current={active ? "page" : undefined} className={`tap block hover:text-fg ${active ? "text-fg" : ""}`}><span className="block truncate">{title}</span></a>
            )}
          </h3>
          {count !== undefined && <span className="text-2xs text-faint tabular-nums">{count}</span>}
          {(action !== undefined || more !== undefined) && (
            <div className={`absolute right-0 -bottom-px z-10 flex h-[18px] items-center [&>*]:shrink-0 ${SIGNS}`}>
              {more !== undefined && <span className="flex opacity-0 group-hover/head:opacity-100 group-focus-within/head:opacity-100 group-has-[[aria-expanded=true]]/head:opacity-100 [@media(pointer:coarse)]:opacity-100">{more}</span>}
              {action}
            </div>
          )}
        </div>
      )}
      {children !== null && children !== undefined && (
        <Headed value={lead !== undefined}>
          <div role="list" className={`flex min-w-0 flex-col gap-y-0.5 [@media(pointer:coarse)]:gap-y-1 ${lead === undefined ? "" : "pt-0.5"}`}>{children}</div>
        </Headed>
      )}
    </section>
  );
}

const NO_FOCUS = (event: { preventDefault: () => void }): void => event.preventDefault();

const indented = (level: number): { paddingLeft: number } => ({ paddingLeft: 8 + 16 * level });

type Drag = HTMLAttributes<HTMLDivElement> & { draggable?: boolean; "data-dragging"?: "" };

export function PanelItem({ drag, children }: { drag: Record<string, unknown>; children: ReactNode }): ReactNode {
  return (
    <div role="none" {...drag} className="flex min-w-0 flex-col gap-y-0.5 [@media(pointer:coarse)]:gap-y-1">
      {children}
    </div>
  );
}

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
  shortcut,
  dropId,
  face,
  slim = false,
  drag,
  rowKey,
  labelAria,
  edit,
  hover: pointer,
  onContext,
  grip,
  eye,
}: {
  icon?: IconType;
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
  expanded?: boolean;
  open?: boolean;
  onFold?: { label: string; press: () => void };
  drop?: boolean;
  actions?: ReactNode;
  add?: { label: string; onPress: () => void };
  act?: { icon: IconType; label: string; onPress: () => void; touch?: boolean };
  also?: { icon: IconType; label: string; onPress: (at: HTMLElement) => void };
  title?: string;
  shortcut?: string;
  dropId?: string;
  face?: ReactNode;
  slim?: boolean;
  drag?: Drag;
  rowKey?: string;
  labelAria?: string;
  edit?: ReactNode;
  hover?: Pick<HTMLAttributes<HTMLDivElement>, "onPointerDown" | "onPointerMove" | "onPointerLeave">;
  onContext?: (at: { x: number; y: number }) => void;
  grip?: { label: string; press: Omit<Pressable, "data-dragging">; onStep: (by: -1 | 1) => void };
  eye?: { shown: boolean; label: string; onPress: () => void };
}): ReactNode {
  const here: { icon: IconType; label: string; onPress: () => void; touch?: boolean } | undefined = act ?? (add === undefined ? undefined : { icon: Plus, ...add });
  const two = detail !== undefined;
  const tall = two && (face === undefined || slim);
  const folds = expanded !== undefined;
  const writing = edit !== undefined;
  const apart = folds && onFold !== undefined;
  const tucked = apart && grip === undefined && icon !== undefined && sign === undefined && face === undefined;
  const resting = expanded === true ? "opacity-0" : "group-hover/row:opacity-0 group-focus-within/row:opacity-0 [@media(pointer:coarse)]:opacity-0";
  const raised = expanded === true ? "" : "opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 focus-visible:opacity-100 [@media(pointer:coarse)]:opacity-100";
  const place = grip !== undefined ? undefined : tucked ? <span className={`flex ${resting}`}><Icon as={icon} size={16} /></span> : face ?? (apart ? undefined : folds ? <Icon as={ChevronRight} size={16} /> : icon !== undefined ? <Icon as={icon} size={16} /> : undefined);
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
  const level = face !== undefined && !slim ? "top-0 [@media(pointer:coarse)]:top-1/2 [@media(pointer:coarse)]:-translate-y-1/2" : "top-1/2 -translate-y-1/2";
  const room = eye !== undefined ? "pr-8 [@media(pointer:coarse)]:pr-12" : here !== undefined && here.touch !== false ? "[@media(pointer:coarse)]:pr-20" : actions !== undefined ? "[@media(pointer:coarse)]:pr-12" : "";
  const body = (
    <>
      <span data-face={face !== undefined ? "" : undefined} className={`flex shrink-0 items-center justify-center text-muted ${face !== undefined && !slim ? "size-8" : "h-[22px] w-4"} ${folds && !apart ? `transition-transform ${expanded ? "rotate-90" : ""}` : ""}`}>{place}</span>
      {sign !== undefined && <span className="flex h-[22px] w-4 shrink-0 items-center justify-center text-muted">{sign}</span>}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-x-2">
          <span data-title className={`min-w-0 flex-1 text-sm ${writing ? "" : `truncate ${clear}`} ${strong ? "font-semibold" : active ? "font-medium" : ""} ${faint ? "text-faint" : eye?.shown ? "text-link" : ""}`}>{writing ? edit : label}</span>
          {writing && !two && mark !== undefined && <span data-note="" className="flex shrink-0 items-center">{mark}</span>}
          {!writing && (note !== undefined || (!two && (count !== undefined || mark !== undefined))) && (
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
  const classes = `tap flex w-full min-w-0 gap-x-2 rounded-md pr-2 text-left ${face !== undefined && !slim ? "items-center py-1 [@media(pointer:coarse)]:py-2" : tall ? "items-start py-1 [@media(pointer:coarse)]:py-2" : "min-h-7 items-center [@media(pointer:coarse)]:min-h-11"} ${room}`;
  const writingClasses = `flex w-full min-w-0 gap-x-2 rounded-md pr-2 text-left ${face !== undefined && !slim ? "items-center py-1 [@media(pointer:coarse)]:py-2" : tall ? "items-start py-1 [@media(pointer:coarse)]:py-2" : "min-h-7 items-center [@media(pointer:coarse)]:min-h-11"}`;
  const hover = "opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(pointer:coarse)]:opacity-100";
  return (
    <div
      role="listitem"
      data-row={rowKey}
      data-panel-row=""
      data-drop={dropId}
      {...(!writing && { ...drag, ...pointer })}
      {...(onContext !== undefined && !writing && { onContextMenu: (event: MouseEvent) => (event.preventDefault(), onContext({ x: event.clientX, y: event.clientY })) })}
      className={`group/row relative rounded-md data-[dragging]:bg-surface data-[dragging]:shadow-lg data-[over]:outline-2 data-[over]:outline-edge-strong ${active ? "bg-chosen" : writing ? "bg-hover" : "hover:bg-hover"} ${drop ? "outline-2 outline-edge-strong" : ""}`}
    >
      {writing ? (
        <div style={indented(indent)} className={writingClasses}>{body}</div>
      ) : to !== undefined ? (
        <a {...shortcutAttrs(shortcut)} href={to} onMouseDown={apart ? NO_FOCUS : undefined} style={indented(indent)} data-open aria-label={labelAria} title={title} aria-current={active ? "page" : undefined} className={classes}>{body}</a>
      ) : (
        <button {...shortcutAttrs(shortcut)} type="button" style={indented(indent)} data-open aria-label={labelAria} title={title} onClick={onPress} aria-expanded={open} aria-current={active ? "page" : undefined} className={classes}>{body}</button>
      )}
      {apart && (
        <button
          type="button"
          aria-label={onFold.label}
          aria-expanded={expanded}
          onClick={onFold.press}
          onMouseDown={NO_FOCUS}
          style={{ left: 16 * indent }}
          className={`tap press absolute inset-y-0 flex w-8 items-center justify-center rounded-md text-muted hover:text-fg [@media(pointer:coarse)]:-translate-x-2 [@media(pointer:coarse)]:w-11 ${tucked ? raised : ""}`}
        >
          <span className={`flex transition-transform ${expanded ? "rotate-90" : ""}`}><Icon as={ChevronRight} size={16} /></span>
        </button>
      )}
      {grip !== undefined && !writing && (
        <button
          type="button"
          aria-label={grip.label}
          {...grip.press}
          onKeyDown={(event) => {
            const by = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
            if (by === 0) return;
            event.preventDefault();
            event.stopPropagation();
            const button = event.currentTarget;
            grip.onStep(by);
            requestAnimationFrame(() => button.focus());
          }}
          data-swap=""
          style={{ ...grip.press.style, left: 16 * indent }}
          className="tap absolute inset-y-0 flex w-8 cursor-grab touch-none items-center justify-center rounded-md text-finish [@media(pointer:coarse)]:w-11 [@media(pointer:coarse)]:-translate-x-1.5"
        >
          <Icon as={GripVertical} size={16} />
        </button>
      )}
      {eye !== undefined && !writing && (
        <button
          type="button"
          aria-label={eye.label}
          title={eye.label}
          onClick={eye.onPress}
          data-swap=""
          className={`tap press absolute inset-y-0 right-0 flex w-8 items-center justify-center rounded-md hover:bg-hover [@media(pointer:coarse)]:w-11 [@media(pointer:coarse)]:translate-x-1.5 ${eye.shown ? "text-link" : "text-faint"}`}
        >
          <Icon as={eye.shown ? Eye : EyeClosed} size={16} />
        </button>
      )}
      {here !== undefined && !writing && (
        <button
          type="button"
          aria-label={here.label}
          title={here.label}
          onClick={here.onPress}
          className={`tap press absolute ${level} right-8 flex size-7 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-fg focus-visible:opacity-100 [@media(pointer:coarse)]:size-11 [@media(pointer:coarse)]:right-11 ${here.touch === false ? "[@media(pointer:coarse)]:hidden " : ""}group-data-[dragging]/row:hidden ${hover}`}
        >
          <Icon as={here.icon} size={16} />
        </button>
      )}
      {also !== undefined && !writing && (
        <button
          type="button"
          aria-label={also.label}
          title={also.label}
          onClick={(event) => also.onPress(event.currentTarget)}
          className={`tap press absolute ${level} right-15 flex size-7 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-fg focus-visible:opacity-100 [@media(pointer:coarse)]:hidden ${hover}`}
        >
          <Icon as={also.icon} size={16} />
        </button>
      )}
      {actions !== undefined && !writing && <div className="pointer-events-none absolute inset-y-0 left-0 right-[min(0px,calc(var(--bar,0px)-4px))] group-data-[dragging]/row:hidden [&>*]:pointer-events-auto">{actions}</div>}
    </div>
  );
}

export function PanelDetail({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "faint" | "danger" | "fg" }): ReactNode {
  const colour = { muted: "text-muted", faint: "text-faint", danger: "text-danger", fg: "text-fg font-medium" }[tone];
  return <span className={`block truncate text-xs ${colour}`}>{children}</span>;
}

export function PanelNote({ children, role = "status", lone = false }: { children: ReactNode; role?: "status" | "alert" | "none"; lone?: boolean | "row" }): ReactNode {
  const headed = useContext(Headed);
  const place = headed ? "min-h-7 items-center pl-2 leading-4 [@media(pointer:coarse)]:min-h-11" : lone === "row" ? "pb-1 pl-2 leading-4" : lone ? "min-h-12 items-center pl-2 [@media(pointer:coarse)]:min-h-15" : "min-h-7 items-center pl-8 [@media(pointer:coarse)]:min-h-11";
  return <p role={role === "none" ? undefined : role} className={`flex pr-2 text-xs ${place} ${role === "alert" ? "text-danger" : "text-faint"}`}>{children}</p>;
}

function melt(field: HTMLInputElement): void {
  const head = field.scrollLeft > 1 ? "transparent, #000 20px" : "#000 0";
  const tail = field.scrollWidth - field.scrollLeft - field.clientWidth > 1 ? "#000 calc(100% - 20px), transparent" : "#000 100%";
  field.style.maskImage = `linear-gradient(to right, ${head}, ${tail})`;
}

export function PanelRename({ value, label, max, hug = false, allowEmpty = false, typed, refuse, onType, onDone, onCancel }: {
  value: string;
  label: string;
  max: number;
  hug?: boolean;
  allowEmpty?: boolean;
  typed?: string;
  refuse?: (next: string) => boolean;
  onType?: (next: string) => void;
  onDone: (next: string) => void;
  onCancel: () => void;
}): ReactNode {
  const field = useRef<HTMLInputElement>(null);
  const ended = useRef(false);
  const [text, setText] = useState(typed ?? value);
  useLayoutEffect(() => {
    const one = field.current!;
    const fit = parseFloat(getComputedStyle(one.parentElement!).fontSize) / parseFloat(getComputedStyle(one).fontSize);
    if (fit < 1) Object.assign(one.style, { width: `${100 / fit}%`, transform: `scale(${fit})`, transformOrigin: "0 50%" });
    one.focus();
    if (typed === undefined) {
      one.setSelectionRange(0, one.value.length, "backward");
      one.scrollLeft = 0;
    } else one.setSelectionRange(one.value.length, one.value.length);
    melt(one);
  }, []);
  const end = (keep: boolean): void => {
    if (ended.current) return;
    ended.current = true;
    const next = field.current?.value.trim() ?? "";
    if (keep && (allowEmpty || next !== "") && next !== value && refuse?.(next) !== true) onDone(next);
    else onCancel();
  };
  const input = (
    <input
      ref={field}
      size={1}
      defaultValue={typed ?? value}
      maxLength={max}
      aria-label={label}
      spellCheck={false}
      onInput={(event) => {
        setText(event.currentTarget.value);
        onType?.(event.currentTarget.value);
        melt(event.currentTarget);
      }}
      onScroll={(event) => melt(event.currentTarget)}
      onSelect={(event) => melt(event.currentTarget)}
      onKeyUp={(event) => melt(event.currentTarget)}
      onBlur={() => end(true)}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
        event.preventDefault();
        if (event.key === "Enter" && refuse?.(event.currentTarget.value.trim()) === true) return;
        const home = event.currentTarget.closest("[data-panel-row], [data-rename-home]");
        end(event.key === "Enter");
        requestAnimationFrame(() => {
          hushRing();
          (home?.querySelector<HTMLElement>("[data-open]") ?? home?.querySelector("button"))?.focus();
        });
      }}
      className={`no-focus-ring block h-[1lh] w-full min-w-0 appearance-none border-0 bg-transparent p-0 text-left caret-focus outline-none [color:inherit] [font:inherit]! [letter-spacing:inherit] contrast-more:[mask-image:none]! contrast-more:[box-shadow:0_1px_0_var(--color-edge-strong)] ${hug ? "[grid-area:1/1]" : ""}`}
    />
  );
  if (!hug) return input;
  return (
    <span className="inline-grid max-w-full min-w-0 grid-cols-[minmax(0,auto)]">
      <span aria-hidden="true" className="invisible h-0 overflow-hidden whitespace-pre [grid-area:1/1]">{`${text} `}</span>
      {input}
    </span>
  );
}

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
        className="h-7 w-full rounded-capsule bg-fill pr-8 pl-8 text-sm text-fg outline-none placeholder:text-muted contrast-more:border contrast-more:border-edge-strong [@media(pointer:coarse)]:h-9 [&::-webkit-search-cancel-button]:hidden"
      />
      {value !== "" && (
        <button type="button" aria-label={clearLabel} onClick={() => onChange("")} className={`tap absolute top-1/2 right-0 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:text-fg ${tapPad(32, true)}`}>
          <Icon as={X} size={16} />
        </button>
      )}
    </div>
  );
}
