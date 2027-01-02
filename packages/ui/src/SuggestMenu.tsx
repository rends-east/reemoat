import { useId, useState, type ReactNode, type RefObject } from "react";
import type { IconType } from "./Button.js";
import { COARSE, Floating, useMedia } from "./Floating.js";
import { Icon } from "./Icon.js";
import { MenuSearch } from "./MenuSearch.js";
import { menuRow } from "./menuRow.js";

export interface Suggestion {
  label: string;
  value?: string;
  icon: IconType;
  onPick: () => void;
}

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
      <MenuSearch
        role="combobox"
        aria-label={label}
        aria-expanded
        aria-controls={list}
        aria-activedescendant={rows.length > 0 ? `${list}-${take}` : undefined}
        placeholder={placeholder}
        value={query}
        onChange={(event) => (setQuery(event.target.value), setLit(0))}
        onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setLit((take + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length);
        } else if (event.key === "Enter") {
        event.preventDefault();
        if (understood) pick(rows[take]);
        }
        }}
      />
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
            className={`${menuRow("start")} tap press text-fg hover:bg-hover ${understood && index === take ? "bg-hover" : ""}`}
          >
            <span className="inline-flex h-5 w-4 shrink-0 items-center justify-center"><Icon as={row.icon} size={16} /></span>
            <span className="min-w-0 flex-1 truncate">{row.label}</span>
            {row.value !== undefined && <span className="shrink-0 text-muted tabular-nums">{row.value}</span>}
          </button>
        ))}
      </div>
    </Floating>
  );
}
