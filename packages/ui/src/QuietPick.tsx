import { useLockId } from "./Lock.js";
import { shortcutAttrs } from "./shortcut.js";
import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { MenuSearch } from "./MenuSearch.js";
import { tapPad } from "./tapGrow.js";
import { CHIP_LOOK } from "./chipLook.js";
import { MenuNothing, type Nothing } from "./MenuNothing.js";
import { Floating } from "./Floating.js";
import { ChevronDownGlyph, EndChevronsUpDownGlyph, TickGlyph } from "./glyphs.js";
import { listNavKey, nextOptionIndex } from "./keys.js";
import { searchItems, typeahead } from "./menuModel.js";
import { type DropdownItem } from "./menuBox.js";
import { menuRow } from "./menuRow.js";
import { Spinner } from "./Spinner.js";

const ROWS = "[role=option]:not(:disabled)";
const NONE: Nothing = { note: "Nothing here yet…" };

const LOOK = {
  value: "max-w-[calc(100%+1rem)] rounded-md -mx-2 min-h-9 pr-4 pl-2 text-sm hover:bg-hover focus-visible:bg-hover",
  words: "max-w-[calc(100%+1rem)] rounded-md -mx-2 min-h-9 px-2 text-sm text-muted",
  mark: "relative max-w-full size-8 justify-center rounded-md hover:bg-hover focus-visible:bg-hover",
  face: "relative shrink-0 h-7 min-w-7 justify-center rounded-full hover:bg-hover focus-visible:bg-hover has-[[data-unset]]:bg-transparent!",
  chip: CHIP_LOOK,
  head: "max-w-full min-h-8 rounded-md px-2 text-sm font-medium hover:bg-hover focus-visible:bg-hover aria-expanded:bg-chosen [&_.lucide]:text-muted",
  plain: "max-w-full min-h-7 rounded-capsule px-2 text-sm hover:bg-hover focus-visible:bg-hover",
} as const;

const ARROW = { value: 12, words: 14, mark: 12, face: 12, chip: 10, head: 12, plain: 12 } as const;

function reveal(panel: HTMLElement, row: HTMLElement): void {
  const stuck = panel.querySelector<HTMLElement>("input")?.offsetHeight ?? 0;
  const box = row.getBoundingClientRect();
  const view = panel.getBoundingClientRect();
  if (box.top < view.top + stuck + 4) panel.scrollTop -= view.top + stuck + 4 - box.top;
  else if (box.bottom > view.bottom - 4) panel.scrollTop += box.bottom - view.bottom + 4;
}

function rest(panel: HTMLElement): void {
  const row = panel.querySelector<HTMLElement>("[role=option][aria-selected=true]");
  if (row === null) return;
  const box = row.getBoundingClientRect();
  const view = panel.getBoundingClientRect();
  if (box.bottom > view.bottom) panel.scrollTop += box.top - view.top - (view.height - box.height) / 2;
}

export function QuietPick<T extends string>({
  label,
  value,
  items,
  onChange,
  trigger,
  search = false,
  takesTyped = false,
  disabled: off = false,
  busy = false,
  title,
  shortcut,
  align = "left",
  legacyClass = "",
  look = "value",
  arrow = true,
  several = false,
  ticked,
  mixed,
  tickable,
  nothing = NONE,
  find,
  wide = false,
}: {
  label: string;
  value: T | null;
  items: readonly DropdownItem<T>[];
  onChange: (next: T) => void;
  trigger: ReactNode;
  search?: boolean;
  takesTyped?: boolean;
  disabled?: boolean;
  busy?: boolean;
  title?: string;
  shortcut?: string;
  align?: "left" | "right";
  legacyClass?: string;
  look?: "value" | "chip" | "words" | "mark" | "face" | "plain" | "head";
  arrow?: boolean;
  several?: boolean;
  ticked?: readonly T[];
  mixed?: readonly T[];
  tickable?: (value: T) => boolean;
  nothing?: Nothing;
  find?: (query: string) => readonly DropdownItem<T>[];
  wide?: boolean;
}): ReactNode {
  const lockId = useLockId();
  const disabled = off || lockId !== undefined;
  const Mark = look === "words" ? EndChevronsUpDownGlyph : ChevronDownGlyph;
  const ghost = items.find((one) => one.adornment !== undefined)?.adornment;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const button = useRef<HTMLButtonElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  const typed = useRef({ text: "", at: 0 });

  const sought = search && find !== undefined && query.trim() !== "" ? find(query) : null;
  const found = sought !== null ? { shown: sought, take: sought.length === 0 ? null : 0 } : search ? searchItems(items, query) : { shown: items, take: null };
  const typedValue = takesTyped ? query.trim() : "";
  const offers = typedValue !== "" && !items.some((one) => one.value === typedValue || one.label.toLowerCase() === typedValue.toLowerCase());
  const shown = offers ? [...found.shown, { value: typedValue as T, label: `Use “${typedValue}”` }] : found.shown;
  const take = found.take ?? (offers && found.shown.length === 0 ? 0 : null);
  const [inField, setInField] = useState(false);

  const close = (): void => setOpen(false);
  const choose = (next: T): void => {
    if (tickable?.(next) === true) {
      onChange(next);
      setQuery("");
      requestAnimationFrame(() => {
        if (list.current?.contains(document.activeElement) !== true) (list.current?.querySelector<HTMLElement>("input") ?? list.current?.querySelector<HTMLElement>(ROWS))?.focus({ preventScroll: true });
      });
      return;
    }
    if (!several) {
      close();
      if (next !== value) onChange(next);
      return;
    }
    onChange(next);
    setQuery("");
    requestAnimationFrame(() => (list.current?.querySelector<HTMLElement>("input") ?? list.current?.querySelector<HTMLElement>(ROWS))?.focus({ preventScroll: true }));
  };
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
      if (first !== undefined) choose(first.value);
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
        {...shortcutAttrs(shortcut)}
        ref={button}
        type="button"
        disabled={disabled}
        aria-describedby={lockId}
        title={title}
        aria-haspopup="listbox"
        data-look={look}
        aria-expanded={open}
        onClick={() => {
          setQuery("");
          setOpen(!open);
        }}
        className={`tap press group/quiet relative inline-flex ${look === "mark" ? tapPad(32, true) : look === "face" ? tapPad(24, true) : look === "chip" || look === "head" ? tapPad(32) : tapPad(36)} items-center gap-1 text-left text-fg ${LOOK[look]} ${
          disabled ? (look === "chip" ? "text-muted hover:bg-fill" : "text-muted hover:bg-transparent") : ""
        } ${open && (look === "value" || look === "mark" || look === "face") ? "bg-chosen!" : ""} ${legacyClass}`}
      >
        <span className="sr-only">{label}: </span>
        <span className={`flex min-w-0 items-center gap-1 ${look === "face" ? "" : "truncate"}`}>{trigger}</span>
        {busy ? (
          <Spinner />
        ) : (
          !disabled && arrow && look !== "mark" && look !== "face" && (
            <span className={look === "chip" ? "flex w-1.5 shrink-0 justify-center" : "contents"}>
              <Mark
                size={ARROW[look]}
                className={
                  look !== "value" ? "text-faint" : `absolute top-1/2 right-0.5 -translate-y-1/2 group-hover/quiet:text-faint group-focus-visible/quiet:text-faint ${open ? "text-faint" : "text-transparent"}`
                }
              />
            </span>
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
          multi={tickable !== undefined}
          sizing={wide ? "w-[min(21.25rem,calc(100vw-1rem))]" : "w-max min-w-48 max-w-[min(20rem,calc(100vw-1rem))]"}
          tab="close"
          onClose={close}
          initialFocus={(panel) => {
            if (items.length === 0) return panel.querySelector<HTMLElement>("[data-nothing] button") ?? panel;
            if (search) {
              requestAnimationFrame(() => rest(panel));
              return panel.querySelector<HTMLElement>("input");
            }
            const chosen = panel.querySelector<HTMLElement>("[role=option][aria-selected=true]:not(:disabled)") ?? panel.querySelector<HTMLElement>(ROWS);
            if (chosen !== null) requestAnimationFrame(() => reveal(panel, chosen));
            return chosen ?? panel;
          }}
        >
          <div ref={list} onKeyDown={onKeyDown}>
            {items.length === 0 && <MenuNothing note={nothing.note} act={nothing.act && { ...nothing.act, onPress: () => (close(), nothing.act!.onPress()) }} />}
            {search && items.length > 0 && (
              <MenuSearch
                role="searchbox"
                aria-label="Search"
                placeholder="Search"
                value={query}
                onChange={(event) => {
                  const panel = event.target.closest<HTMLElement>("[role=listbox]");
                  if (panel !== null) panel.scrollTop = 0;
                  setQuery(event.target.value);
                }}
                onFocus={() => setInField(true)}
                onBlur={() => setInField(false)}
              />
            )}
            {search && items.length > 0 && shown.length === 0 && <p className="px-2 py-2 text-sm text-faint">No match</p>}
            {shown.map((item, index) => {
              const showGroup = item.group !== null && item.group !== undefined && item.group !== shown[index - 1]?.group;
              const some = mixed?.includes(item.value) === true;
              const chosen = item.value === value || ticked?.includes(item.value) === true;
              const refused = item.disabled === true;
              return (
                <div key={`${item.group ?? ""}:${item.value}`}>
                  {item.line === true && index > 0 && <div role="separator" className="mx-2 my-1 h-px bg-edge" />}
                  {showGroup && <p data-lead={index === 0 ? "" : undefined} className="px-2 pt-4 pb-1 text-2xs text-faint">{item.group}</p>}
                  <button
                    type="button"
                    role="option"
                    data-row=""
                    data-label={item.label}
                    aria-selected={chosen}
                    disabled={refused}
                    onClick={() => choose(item.value)}
                    className={`${menuRow("start")} tap text-fg ${refused ? "" : "hover:bg-hover focus-visible:bg-hover"} ${inField && index === take ? "bg-hover" : ""}`}
                  >
                    <span className="min-w-0 flex-1" data-note={item.description == null ? undefined : ""}>
                      <span className="flex items-center gap-2">
                        {item.adornment ?? (ghost === undefined ? null : <span aria-hidden="true" className="invisible">{ghost}</span>)}
                        <span className={`min-w-0 truncate ${refused ? "text-muted" : ""}`}>{item.label}</span>
                        {item.end}
                        {item.figure !== undefined && <span className="ml-auto w-16 shrink-0 pl-1 text-2xs text-faint tabular-nums">{item.figure}</span>}
                      </span>
                      {item.description !== null && item.description !== undefined && <span className="block text-2xs text-faint">{item.description}</span>}
                    </span>
                    <span className="inline-flex h-5 w-4 shrink-0 items-center justify-center">{chosen ? <TickGlyph size={14} /> : some && <span aria-hidden="true" className="h-0.5 w-2.5 rounded-full bg-fg" />}</span>
                    {some && <span className="sr-only">Some of them</span>}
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
