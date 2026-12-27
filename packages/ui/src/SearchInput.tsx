import type { KeyboardEvent, ReactNode, Ref } from "react";
import { tapPad } from "./tapGrow.js";
import { CONTROL_H, useControlSize, type ControlSize } from "./controlSize.js";
import { CloseGlyph } from "./glyphs.js";
import { Icon } from "./Icon.js";
import { FIELD_BOX } from "./Input.js";

function Lens(): ReactNode {
  return (
    <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}

/** A field with a lens at its left and, once there is text, a clear at its right; the clear is a button of its own. */
export function SearchInput({
  label,
  value,
  onChange,
  placeholder = "Search",
  size,
  autoFocus,
  onKeyDown,
  ref,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  size?: ControlSize;
  autoFocus?: boolean;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  ref?: Ref<HTMLInputElement>;
}): ReactNode {
  const height = useControlSize(size);
  return (
    <div className="relative min-w-0">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted">
        <Lens />
      </span>
      <input
        ref={ref}
        type="search"
        aria-label={label}
        value={value}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        className={`${FIELD_BOX} rounded-capsule! w-full min-w-0 bg-fill! placeholder:text-muted ${CONTROL_H[height]} pr-8 pl-8 [&::-webkit-search-cancel-button]:hidden`}
      />
      {value !== "" && (
        <button
          type="button"
          aria-label={`Clear ${label.toLowerCase()}`}
          onClick={() => onChange("")}
          className={`tap absolute inset-y-0 right-0 flex w-8 items-center justify-center rounded-md text-faint hover:text-fg ${tapPad(32, true)}`}
        >
          <Icon as={CloseGlyph} size={14} />
        </button>
      )}
    </div>
  );
}
