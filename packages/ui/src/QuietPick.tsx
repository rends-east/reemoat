import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { FIELD_LOOK } from "./Input.js";
import { ListField } from "./ListField.js";
import { tapPad } from "./tapGrow.js";
import { Floating } from "./Floating.js";
import { ChevronDownGlyph, ChevronsUpDownGlyph, TickGlyph } from "./glyphs.js";
import { listNavKey, nextOptionIndex } from "./keys.js";
import { searchItems, typeahead } from "./menuModel.js";
import { type DropdownItem } from "./menuBox.js";
import { menuRow } from "./menuRow.js";
import { Spinner } from "./Spinner.js";

const ROWS = "[role=option]:not(:disabled)";

const LOOK = {
  value: "rounded-md -mx-2 min-h-9 pr-4 pl-2 text-sm hover:bg-raised focus-visible:bg-raised",
  words: "min-h-9 text-sm text-muted",
  mark: "relative size-8 justify-center rounded-md hover:bg-raised focus-visible:bg-raised",
  chip: "rounded-capsule min-h-8 bg-fill px-2 text-xs hover:bg-fill-press contrast-more:border contrast-more:border-edge-strong",
} as const;

function reveal(panel: HTMLElement, row: HTMLElement): void {
  const stuck = panel.querySelector<HTMLElement>("input")?.offsetHeight ?? 0;
  const box = row.getBoundingClientRect();
  const view = panel.getBoundingClientRect();
  if (box.top < view.top + stuck + 4) panel.scrollTop -= view.top + stuck + 4 - box.top;
  else if (box.bottom > view.bottom - 4) panel.scrollTop += box.bottom - view.bottom + 4;
}

/** A value that is text until touched, opening a list on a layer over the page, so no column, cell or popover cuts it. */
export function QuietPick<T extends string>({
  label,
  value,
  items,
  onChange,
  trigger,
  search = false,
  takesTyped = false,
  disabled = false,
  busy = false,
  title,
  align = "left",
  legacyClass = "",
  look = "value",
}: {
  label: string;
  value: T | null;
  items: readonly DropdownItem<T>[];
  onChange: (next: T) => void;
  trigger: ReactNode;
  search?: boolean;
  /** With `search`: what was typed can itself be taken as the value. */
  takesTyped?: boolean;
  disabled?: boolean;
  busy?: boolean;
  title?: string;
  align?: "left" | "right";
  /** Where the old call said it by a class; the screens that still do are moved off it. */
  legacyClass?: string;
  look?: "value" | "chip" | "words" | "mark";
}): ReactNode {
  const Mark = look === "words" ? ChevronsUpDownGlyph : ChevronDownGlyph;
  const ghost = items.find((one) => one.adornment !== undefined)?.adornment;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const button = useRef<HTMLButtonElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  const typed = useRef({ text: "", at: 0 });

  const found = search ? searchItems(items, query) : { shown: items, take: null };
  const typedValue = takesTyped ? query.trim() : "";
  const offers = typedValue !== "" && !items.some((one) => one.value === typedValue || one.label.toLowerCase() === typedValue.toLowerCase());
  const shown = offers ? [...found.shown, { value: typedValue as T, label: `Use “${typedValue}”` }] : found.shown;
  const take = found.take ?? (offers && found.shown.length === 0 ? 0 : null);
  const [inField, setInField] = useState(false);

  const close = (): void => setOpen(false);
  const move = (row: HTMLElement | undefined): void => {
    if (row === undefined) return;
    row.focus({ preventScroll: true });
    const panel = row.closest<HTMLElement>("[role=listbox]");
    if (panel !== null) reveal(panel, row);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const field = event.target instanceof HTMLInputElement;
    if (field && event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (query !== "") setQuery("");
      else close();
      return;
    }
    if (field && event.key === "Enter") {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      event.stopPropagation();
      const first = take === null ? undefined : shown[take];
      if (first !== undefined) {
        close();
        if (first.value !== value) onChange(first.value);
      }
      return;
    }
    const rows = Array.from(list.current?.querySelectorAll<HTMLElement>(ROWS) ?? []);
    const current = rows.findIndex((row) => row === document.activeElement);
    const nav = listNavKey({
      key: event.key,
      shiftKey: event.shiftKey,
      metaKey: event.metaKey,
      ctrlKey: event.ctrlKey,
      altKey: event.altKey,
      isComposing: event.nativeEvent.isComposing,
      keyCode: event.keyCode,
    });
    if (nav !== null && !(field && (nav === "first" || nav === "last"))) {
      const at = nextOptionIndex(nav, current, rows.length);
      if (at === null) return;
      event.preventDefault();
      event.stopPropagation();
      move(rows[at]);
      return;
    }
    const mid = event.key === " " && typed.current.text !== "" && Date.now() - typed.current.at <= 700;
    if (field || event.key.length !== 1 || (event.key === " " && !mid) || event.metaKey || event.ctrlKey || event.altKey) return;
    if (search) {
      list.current?.querySelector<HTMLInputElement>("input")?.focus();
      return;
    }
    const now = Date.now();
    const text = now - typed.current.at > 700 ? event.key : typed.current.text + event.key;
    typed.current = { text, at: now };
    const at = typeahead(rows.map((row) => row.dataset["label"] ?? ""), current, text);
    if (at !== null) {
      event.preventDefault();
      event.stopPropagation();
      move(rows[at]);
    }
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        disabled={disabled}
        title={title}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setQuery("");
          setOpen(!open);
        }}
        className={`tap press group/quiet relative inline-flex ${look === "mark" ? tapPad(32, true) : look === "chip" ? tapPad(32) : tapPad(36)} max-w-[calc(100%+1rem)] items-center gap-1 text-left text-fg ${LOOK[look]} ${
          disabled ? "text-muted hover:bg-transparent" : ""
        } ${open && look !== "words" ? "bg-raised" : ""} ${legacyClass}`}
      >
        <span className="sr-only">{label}: </span>
        <span className="flex min-w-0 items-baseline gap-1 truncate">{trigger}</span>
        {busy ? (
          <Spinner />
        ) : (
          !disabled && look !== "mark" && (
            <Mark
              size={look === "words" ? 14 : 12}
              className={
                look === "chip" || look === "words" ? "text-faint" : `absolute top-1/2 right-0.5 -translate-y-1/2 group-hover/quiet:text-faint group-focus-visible/quiet:text-faint ${open ? "text-faint" : "text-transparent"}`
              }
            />
          )
        )}
      </button>
      {open && (
        <Floating
          anchor={button}
          role="listbox"
          label={label}
          align={align}
          fit
          sizing="w-max min-w-48 max-w-[min(20rem,calc(100vw-1rem))]"
          tab="close"
          onClose={close}
          initialFocus={(panel) => {
            if (search) return panel.querySelector<HTMLElement>("input");
            const chosen = panel.querySelector<HTMLElement>("[role=option][aria-selected=true]:not(:disabled)") ?? panel.querySelector<HTMLElement>(ROWS);
            if (chosen !== null) requestAnimationFrame(() => reveal(panel, chosen));
            return chosen ?? panel;
          }}
        >
          <div ref={list} onKeyDown={onKeyDown}>
            {search && (
              <ListField>
                <input
                type="text"
                role="searchbox"
                aria-label="Search"
                placeholder="Search"
                value={query}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => setQuery(event.target.value)}
                onFocus={() => setInField(true)}
                onBlur={() => setInField(false)}
                className={`${FIELD_LOOK} w-full`}
              />
              </ListField>
            )}
            {search && shown.length === 0 && <p className="px-2 py-2 text-sm text-faint">No match</p>}
            {shown.map((item, index) => {
              const showGroup = item.group !== null && item.group !== undefined && item.group !== shown[index - 1]?.group;
              const chosen = item.value === value;
              const refused = item.disabled === true;
              return (
                <div key={`${item.group ?? ""}:${item.value}`}>
                  {item.line === true && index > 0 && <div role="separator" className="mx-2 my-1 h-px bg-edge" />}
                  {showGroup && <p className="px-2 pt-4 pb-1 text-2xs text-faint">{item.group}</p>}
                  <button
                    type="button"
                    role="option"
                    data-row=""
                    data-label={item.label}
                    aria-selected={chosen}
                    disabled={refused}
                    onClick={() => {
                      close();
                      if (!chosen) onChange(item.value);
                    }}
                    className={`${menuRow("start")} tap text-fg ${refused ? "" : "hover:bg-raised focus-visible:bg-raised"} ${inField && index === take ? "bg-raised" : ""}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1">
                        {item.adornment ?? (ghost === undefined ? null : <span aria-hidden="true" className="invisible">{ghost}</span>)}
                        <span className={`min-w-0 truncate ${refused ? "text-muted" : ""}`}>{item.label}</span>
                        {item.end}
                      </span>
                      {item.description !== null && item.description !== undefined && <span className="block text-2xs text-faint">{item.description}</span>}
                    </span>
                    <span className="inline-flex h-[var(--text-sm--line-height)] w-4 shrink-0 items-center justify-center">{chosen && <TickGlyph size={14} />}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </Floating>
      )}
    </>
  );
}
