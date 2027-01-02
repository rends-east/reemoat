import { useId, useRef, useState, type ComponentType, type ReactNode } from "react";
import { ChevronDownGlyph, ChevronsUpDownGlyph, TickGlyph } from "./glyphs.js";
import { IconButton } from "./IconButton.js";
import { FIELD_BOX } from "./Input.js";
import { Floating } from "./Floating.js";
import { useListKeys } from "./listKeys.js";
import { GROUP_ROW, MENU_HEADING, MENU_MAX_PX, type DropdownItem } from "./menuBox.js";
import { menuRow } from "./menuRow.js";
import { Spinner } from "./Spinner.js";
import { tapPad } from "./tapGrow.js";

const CONTROL = "min-h-9";

const FIELD_TRIGGER = `press relative flex ${tapPad(36)} ${CONTROL} w-full items-center gap-2 px-3 text-left hover:bg-fill-hover ${FIELD_BOX}`;

type PickTrigger =
  | {
      variant?: "field";
      trigger: ReactNode;
      id?: string;
      labelledBy?: string;
      describedBy?: string;
      heading?: never;
    }
  | {
      variant: "icon";
      icon: ComponentType<{ size?: number | string; className?: string; "aria-hidden"?: boolean }>;
      label: string;
      lit?: boolean;
      heading?: string;
    }
  | {
      variant: "row";
      title: string;
      subline?: string | null;
      trigger: ReactNode;
    }
  | {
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
    legacyClass?: string;
} & PickTrigger;

export function LegacyPick<T extends string>(props: PickProps<T>): ReactNode {
  const { items, value, onChange, disabled = false, busy = false, title, align = "left", legacyClass = "" } = props;
  const ghost = items.find((one) => one.adornment !== undefined)?.adornment;
  const [open, setOpen] = useState(false);
  const [fieldWidth, setFieldWidth] = useState(0);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const ownId = useId();
  const { initialFocus, onKeyDown } = useListKeys();

  const toggle = (): void => {
    if (!open) setFieldWidth(triggerRef.current?.offsetWidth ?? 0);
    setOpen(!open);
  };
  const triggerId = props.variant === "field" || props.variant === undefined ? (props.id ?? ownId) : ownId;
  const labelledBy = props.variant === "field" || props.variant === undefined ? props.labelledBy : undefined;
  const heading = props.variant === "icon" ? props.heading : undefined;
  const field = props.variant === "field" || props.variant === undefined;

  const box = props.variant === "row" ? "first:[&>button]:rounded-t-lg last:[&>button]:rounded-b-lg" : "";
  return (
    <div className={`${box} ${legacyClass}`}>
      {props.variant === "row" ? (
        <button
          ref={triggerRef}
          type="button"
          onClick={toggle}
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          className={`tap ${GROUP_ROW} ${disabled ? "" : "hover:bg-hover"}`}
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
            disabled ? "text-faint" : "hover:bg-hover hover:text-fg active:bg-chosen"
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
        <Floating
          anchor={triggerRef}
          role="listbox"
          label={props.variant === "icon" || props.variant === "chip" ? props.label : props.variant === "row" ? props.title : ""}
          labelledBy={labelledBy}
          align={props.variant === "row" ? "right" : align}
          tab="close"
          cap={MENU_MAX_PX}
          {...(field ? { width: `${fieldWidth}px`, exact: true, sizing: "border border-edge" } : { sizing: "w-max min-w-40 max-w-[min(20rem,calc(100vw-2rem))] border border-edge" })}
          onClose={() => setOpen(false)}
          onKeyDown={onKeyDown}
          initialFocus={initialFocus}
        >
          {heading !== undefined && <p className={MENU_HEADING}>{heading}</p>}
          {items.map((item, index) => {
            const showGroup =
              item.group !== null && item.group !== undefined && item.group !== items[index - 1]?.group;
            const selected = item.value === value;
            const unavailable = item.disabled === true;
            return (
              <div key={`${item.group ?? ""}:${item.value}`}>
                {showGroup && <p data-lead={index === 0 && heading === undefined ? "" : undefined} className="px-2 pt-4 pb-1 text-2xs text-faint">{item.group}</p>}
                <button
                  type="button"
                  role="option"
                  data-row=""
                  aria-selected={selected}
                  disabled={unavailable}
                  onClick={() => {
                    setOpen(false);
                    if (!selected) onChange(item.value);
                  }}
                  className={`${menuRow("start")} text-fg ${unavailable ? "" : "hover:bg-hover"}`}
                >
                  <span className="min-w-0 flex-1" data-note={item.description == null ? undefined : ""}>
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
                  <span className="inline-flex h-5 w-4 shrink-0 items-center justify-center">
                    {selected && <TickGlyph size={14} />}
                  </span>
                </button>
              </div>
            );
          })}
        </Floating>
      )}
    </div>
  );
}

export function Pick<T extends string>(props: Omit<PickProps<T>, "legacyClass"> & PickTrigger): ReactNode {
  return <LegacyPick {...(props as PickProps<T>)} />;
}
