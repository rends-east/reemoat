import { useId, useState, type ReactNode, type RefObject } from "react";
import type { IconType } from "./Button.js";
import { COARSE, Floating, useMedia } from "./Floating.js";
import { Icon } from "./Icon.js";
import { FIELD_LOOK } from "./Input.js";
import { ListField } from "./ListField.js";
import { menuRow } from "./menuRow.js";

export interface Suggestion {
  label: string;
  /** What the choice comes to, at the right. */
  value?: string;
  icon: IconType;
  onPick: () => void;
}

/** A field over choices that follow what is typed; Enter takes the lit one, and where nothing is understood one faint row says so. */
export function SuggestMenu({
  anchor,
  at,
  label,
  placeholder,
  suggest,
  none,
  onClose,
}: {
  anchor?: RefObject<Element | null>;
  at?: { x: number; y: number };
  label: string;
  placeholder: string;
  /** `understood` is false where the typed words say nothing. */
  suggest: (query: string) => { understood: boolean; rows: Suggestion[] };
  none: string;
  onClose: () => void;
}): ReactNode {
  const [query, setQuery] = useState("");
  const [lit, setLit] = useState(0);
  const list = useId();
  const touch = useMedia(COARSE);
  const { understood, rows } = suggest(query);
  const take = Math.min(lit, rows.length - 1);
  const pick = (row: Suggestion | undefined): void => {
    if (row === undefined) return;
    onClose();
    row.onPick();
  };
  return (
    <Floating
      anchor={anchor}
      at={at}
      role="dialog"
      label={label}
      width="20rem"
      onClose={onClose}
      initialFocus={(panel) => (touch ? panel : panel.querySelector<HTMLElement>("input"))}
    >
      <ListField>
        <input
          type="text"
          role="combobox"
          aria-label={label}
          aria-expanded
          aria-controls={list}
          aria-activedescendant={rows.length > 0 ? `${list}-${take}` : undefined}
          placeholder={placeholder}
          value={query}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => (setQuery(event.target.value), setLit(0))}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setLit((take + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length);
            } else if (event.key === "Enter") {
              event.preventDefault();
              // Words nobody understood take nothing.
              if (understood) pick(rows[take]);
            }
          }}
          className={`${FIELD_LOOK} w-full`}
        />
      </ListField>
      {!understood && <p role="status" className="px-2 py-2 text-sm text-faint">{none}</p>}
      <div id={list} role="listbox" aria-label={label}>
        {rows.map((row, index) => (
          <button
            key={row.label}
            id={`${list}-${index}`}
            type="button"
            role="option"
            aria-selected={understood && index === take}
            data-row=""
            onPointerMove={() => setLit(index)}
            onClick={() => pick(row)}
            className={`${menuRow("start")} tap press text-fg hover:bg-raised ${understood && index === take ? "bg-raised" : ""}`}
          >
            <span className="inline-flex h-[var(--text-sm--line-height)] w-4 shrink-0 items-center justify-center"><Icon as={row.icon} size={16} /></span>
            <span className="min-w-0 flex-1 truncate">{row.label}</span>
            {row.value !== undefined && <span className="shrink-0 text-muted tabular-nums">{row.value}</span>}
          </button>
        ))}
      </div>
    </Floating>
  );
}
