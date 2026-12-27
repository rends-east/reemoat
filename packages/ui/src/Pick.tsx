import { useEffect, useId, useRef, useState, type ComponentType, type ReactNode } from "react";
import { ChevronDownGlyph, ChevronsUpDownGlyph, TickGlyph } from "./glyphs.js";
import { IconButton } from "./IconButton.js";
import { FIELD_BOX } from "./Input.js";
import { useDismissible } from "./layers.js";
import { useListKeys } from "./listKeys.js";
import { GROUP_ROW, MENU_HEADING, MENU_PANEL, menuPlacement, type DropdownItem } from "./menuBox.js";
import { menuRow } from "./menuRow.js";
import { Spinner } from "./Spinner.js";
import { tapPad } from "./tapGrow.js";

const CONTROL = "min-h-9";

/** FIELD's box at CONTROL's height with a chevron; disabled dims the label and keeps the border, the only mark of a control. */
const FIELD_TRIGGER = `press relative flex ${tapPad(36)} ${CONTROL} w-full items-center gap-2 px-3 text-left hover:bg-raised ${FIELD_BOX}`;

type PickTrigger =
  | {
      /** A form field. Its name is the Field's label, never a heading inside the panel, and the panel is exactly as wide. */
      variant?: "field";
      trigger: ReactNode;
      id?: string;
      labelledBy?: string;
      describedBy?: string;
      heading?: never;
    }
  | {
      /** A toolbar icon. `label` names it, `heading` may head the panel, and `lit` fills it while a choice narrows something. */
      variant: "icon";
      icon: ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>;
      label: string;
      lit?: boolean;
      heading?: string;
    }
  | {
      /** A whole row in a Group: its title on the left, the value and a chevron on the right, the panel from the row's end. */
      variant: "row";
      title: string;
      subline?: string | null;
      trigger: ReactNode;
    }
  | {
      /** A chip on a composer's control row: borderless, its chevron the mark of a control, `label` naming it to a reader. */
      variant: "chip";
      label: string;
      trigger: ReactNode;
    };

export type PickProps<T extends string> = {
    items: readonly DropdownItem<T>[];
    value: T | null;
    onChange: (value: T) => void;
    disabled?: boolean;
    busy?: boolean;
    title?: string;
    align?: "left" | "right";
    /** Where the old call said it by a class; the screens that still do are moved off it. */
    legacyClass?: string;
} & PickTrigger;

/** The boxed picker's body, with the one class a screen that has not moved yet still says its place by. */
export function LegacyPick<T extends string>(props: PickProps<T>): ReactNode {
  const { items, value, onChange, disabled = false, busy = false, title, align = "left", legacyClass = "" } = props;
  // One row with an adornment keeps the place in all of them: the others hold it with an unseen copy.
  const ghost = items.find((one) => one.adornment !== undefined)?.adornment;
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<"up" | "down">("down");
  const boxRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const ownId = useId();
  const { panelRef, onKeyDown } = useListKeys(open, boxRef);

  // Escape goes through overlay.ts; only the outside press is handled here.
  useDismissible("menu", () => setOpen(false), open);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event): void => {
      if (boxRef.current?.contains(event.target as Node) !== true) setOpen(false);
    };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);

  const toggle = (): void => {
    if (!open) setPlacement(menuPlacement(triggerRef.current));
    setOpen(!open);
  };
  const triggerId = props.variant === "field" || props.variant === undefined ? (props.id ?? ownId) : ownId;
  const labelledBy = props.variant === "field" || props.variant === undefined ? props.labelledBy : undefined;
  const heading = props.variant === "icon" ? props.heading : undefined;
  // A field's panel is its trigger's width; an icon's or a row's grows to its longest row from 10rem, from the trigger's end.
  const width =
    props.variant === "icon" || props.variant === "chip"
      ? `w-max min-w-40 max-w-[min(20rem,calc(100vw-2rem))] ${align === "right" ? "right-0" : "left-0"}`
      : props.variant === "row"
        ? "right-2 w-max min-w-40 max-w-[min(20rem,calc(100vw-2rem))]"
        : "inset-x-0";

  // A row's wrapper is the Group's child, so the corner rounding its own button would take is handed down to it.
  const box = props.variant === "row" ? "first:[&>button]:rounded-t-lg last:[&>button]:rounded-b-lg" : "";
  return (
    <div ref={boxRef} className={`relative ${box} ${legacyClass}`}>
      {props.variant === "row" ? (
        <button
          ref={triggerRef}
          type="button"
          onClick={toggle}
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          className={`tap ${GROUP_ROW} ${disabled ? "" : "hover:bg-raised"}`}
        >
          <span className="min-w-0 flex-1">
            <span className={`block truncate text-sm ${disabled ? "text-muted" : ""}`}>{props.title}</span>
            {props.subline !== undefined && props.subline !== null && (
              <span className="block text-2xs text-faint">{props.subline}</span>
            )}
          </span>
          <span className="flex min-w-0 max-w-[55%] items-center gap-1 truncate text-sm text-muted">{props.trigger}</span>
          {busy ? <Spinner /> : <ChevronsUpDownGlyph size={16} className="text-faint" />}
        </button>
      ) : props.variant === "chip" ? (
        <button
          ref={triggerRef}
          type="button"
          onClick={toggle}
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          className={`tap press relative inline-flex min-h-8 max-w-full items-center gap-1 rounded-md px-2 text-2xs text-muted ${tapPad(32)} ${
            disabled ? "text-faint" : "hover:bg-raised hover:text-fg active:bg-raised"
          }`}
        >
          <span className="sr-only">{props.label}: </span>
          <span className="flex min-w-0 items-center gap-1 truncate">{props.trigger}</span>
          {busy ? <Spinner /> : <ChevronDownGlyph size={12} className="text-faint" />}
        </button>
      ) : props.variant === "icon" ? (
        <IconButton
          ref={triggerRef}
          icon={props.icon}
          label={props.label}
          size="sm"
          expanded={open}
          haspopup="listbox"
          disabled={disabled}
          onClick={toggle}
          lit={props.lit === true}
        />
      ) : (
        <button
          ref={triggerRef}
          type="button"
          id={triggerId}
          // The label, then the trigger itself, so the name carries the value as well.
          aria-labelledby={labelledBy === undefined ? undefined : `${labelledBy} ${triggerId}`}
          aria-describedby={props.describedBy}
          onClick={toggle}
          disabled={disabled}
          title={title}
          aria-haspopup="listbox"
          aria-expanded={open}
          className={FIELD_TRIGGER}
        >
          <span className="flex min-w-0 flex-1 items-center gap-2">{props.trigger}</span>
          {busy ? <Spinner /> : <ChevronsUpDownGlyph size={14} className="text-faint" />}
        </button>
      )}

      {open && (
        <div className={`absolute ${width} ${placement === "up" ? "bottom-full pb-1" : "top-full pt-1"}`}>
        <div
          ref={panelRef}
          onKeyDown={onKeyDown}
          tabIndex={-1}
          role="listbox"
          aria-labelledby={labelledBy}
          aria-label={props.variant === "icon" || props.variant === "chip" ? props.label : props.variant === "row" ? props.title : undefined}
          className={MENU_PANEL}
        >
          {heading !== undefined && <p className={MENU_HEADING}>{heading}</p>}
          {items.map((item, index) => {
            const showGroup =
              item.group !== null && item.group !== undefined && item.group !== items[index - 1]?.group;
            const selected = item.value === value;
            const unavailable = item.disabled === true;
            return (
              <div key={`${item.group ?? ""}:${item.value}`}>
                {showGroup && <p className="px-2 pt-4 pb-1 text-2xs text-faint">{item.group}</p>}
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  disabled={unavailable}
                  onClick={() => {
                    setOpen(false);
                    if (!selected) onChange(item.value);
                  }}
                  // No opacity when disabled: the description is the refusal and must stay legible, and hover is granted by state.
                  // The check alone marks the choice: a weight change rewraps a row's description (Q3.421).
                  className={`${menuRow("start")} text-fg ${unavailable ? "" : "hover:bg-raised"}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1">
                      {item.adornment ?? (ghost === undefined ? null : <span aria-hidden="true" className="invisible">{ghost}</span>)}
                      <span className={`min-w-0 truncate ${unavailable ? "text-muted" : ""}`}>
                        {item.label}
                      </span>
                    </span>
                    {item.description !== null && item.description !== undefined && (
                      <span className="block text-2xs text-faint">{item.description}</span>
                    )}
                  </span>
                  {/* The check sits on the label's first line, whose height is the scale's and grows under a finger. */}
                  <span className="inline-flex h-[var(--text-sm--line-height)] w-4 shrink-0 items-center justify-center">
                    {selected && <TickGlyph size={14} />}
                  </span>
                </button>
              </div>
            );
          })}
        </div>
        </div>
      )}
    </div>
  );
}

/** The boxed picker, for a screen: no class, no second look. */
export function Pick<T extends string>(props: Omit<PickProps<T>, "legacyClass"> & PickTrigger): ReactNode {
  return <LegacyPick {...(props as PickProps<T>)} />;
}
