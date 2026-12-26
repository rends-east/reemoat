import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { listNavKey, nextOptionIndex } from "../../keys";
import { Icon, Spinner, menuRow, type DropdownItem } from "../bits";
import { Floating } from "./Floating";
import { searchItems, typeahead } from "./menuModel";

const ROWS = "[role=option]:not(:disabled)";

const LOOK = {
  value: "rounded-md -mx-2 min-h-9 px-2 text-sm hover:bg-raised focus-visible:bg-raised [@media(pointer:coarse)]:min-h-11",
  chip: "rounded-full min-h-8 border border-edge-strong px-3 text-xs hover:bg-raised [@media(pointer:coarse)]:min-h-11",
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
  disabled = false,
  busy = false,
  title,
  align = "left",
  className = "",
  look = "value",
}: {
  label: string;
  value: T | null;
  items: readonly DropdownItem<T>[];
  onChange: (next: T) => void;
  trigger: ReactNode;
  search?: boolean;
  disabled?: boolean;
  busy?: boolean;
  title?: string;
  align?: "left" | "right";
  className?: string;
  look?: "value" | "chip";
}): ReactNode {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const button = useRef<HTMLButtonElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  const typed = useRef({ text: "", at: 0 });

  const found = search ? searchItems(items, query) : { shown: items, take: null };
  const shown = found.shown;
  const take = found.take;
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
        className={`tap press group/quiet inline-flex max-w-[calc(100%+1rem)] items-center gap-1.5 text-left text-fg ${LOOK[look]} ${
          disabled ? "text-muted hover:bg-transparent" : ""
        } ${open ? "bg-raised" : ""} ${className}`}
      >
        <span className="sr-only">{label}: </span>
        <span className="flex min-w-0 items-center gap-1.5 truncate">{trigger}</span>
        {busy ? (
          <Spinner />
        ) : (
          !disabled && (
            <Icon
              as={ChevronDown}
              size={12}
              className={`shrink-0 ${
                look === "chip" ? "text-faint" : `group-hover/quiet:text-faint group-focus-visible/quiet:text-faint ${open ? "text-faint" : "text-transparent"}`
              }`}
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
                className="sticky top-0 mb-1 min-h-9 w-full rounded-md border border-edge-strong bg-surface px-3 text-sm outline-none [@media(pointer:coarse)]:min-h-11"
              />
            )}
            {search && shown.length === 0 && <p className="px-2.5 py-2 text-sm text-faint">No match</p>}
            {shown.map((item, index) => {
              const showGroup = item.group !== null && item.group !== undefined && item.group !== shown[index - 1]?.group;
              const chosen = item.value === value;
              const refused = item.disabled === true;
              return (
                <div key={`${item.group ?? ""}:${item.value}`}>
                  {showGroup && <p className="mt-1 px-2.5 py-0.5 text-2xs text-faint">{item.group}</p>}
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
                      <span className="flex items-center gap-1.5">
                        {item.adornment}
                        <span className={`min-w-0 truncate ${refused ? "text-muted" : ""}`}>{item.label}</span>
                      </span>
                      {item.description !== null && item.description !== undefined && <span className="block text-2xs text-faint">{item.description}</span>}
                    </span>
                    <span className="inline-flex h-[var(--text-sm--line-height)] w-4 shrink-0 items-center justify-center">{chosen && <Icon as={Check} size={14} />}</span>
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
