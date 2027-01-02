import type { ChangeEvent, KeyboardEvent, ReactNode, Ref } from "react";
import { useLockId } from "./Lock.js";
import { CONTROL_H, useControlSize, type ControlSize } from "./controlSize.js";
import { useFieldName } from "./Field.js";

export const FIELD_BOX =
  "tap no-focus-ring rounded-field border border-transparent bg-(--field) text-sm leading-5 text-fg caret-focus outline-none placeholder:text-faint disabled:text-faint aria-invalid:text-danger [@media(prefers-contrast:more)]:border-edge-strong [@media(prefers-contrast:more)]:focus:outline-2 [@media(prefers-contrast:more)]:focus:outline-solid [@media(prefers-contrast:more)]:focus:outline-focus";

export const FIELD_BARE = "tap no-focus-ring border-0 bg-transparent p-0 text-sm leading-5 text-fg caret-focus outline-none placeholder:text-faint disabled:text-faint aria-invalid:text-danger";

export const FIELD_LOOK = `${FIELD_BOX} min-h-9 px-3`;

export const INPUT_BOX = `${FIELD_BOX} w-full min-w-0 px-3`;

export interface InputProps {
  label?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  type?: "text" | "email" | "password" | "url" | "tel" | "search";
  size?: ControlSize;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  autoComplete?: string;
  maxLength?: number;
  name?: string;
  mono?: boolean;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  onBlur?: () => void;
  verbatim?: boolean;
  bare?: boolean;
  large?: boolean;
  ref?: Ref<HTMLInputElement>;
}

function seen(node: HTMLInputElement): void {
  if (node.ownerDocument.activeElement !== node) node.scrollLeft = 0;
  node.toggleAttribute("data-over", node.scrollWidth > node.clientWidth + 1);
}

export function Input({ label, value, onChange, placeholder, type = "text", size, disabled: off, invalid, autoFocus, autoComplete, maxLength, name, mono = false, onKeyDown, onBlur, verbatim = false, bare = false, large = false, ref }: InputProps): ReactNode {
  const height = useControlSize(size);
  const named = useFieldName(label);
  const lockId = useLockId();
  const disabled = off === true || lockId !== undefined;
  const held = (node: HTMLInputElement | null): void => {
    if (typeof ref === "function") ref(node);
    else if (ref) ref.current = node;
    if (bare && node !== null) seen(node);
  };
  const field = (
    <input
      ref={held}
      {...named}
      data-bare={bare ? "" : undefined}
      aria-invalid={invalid === true ? true : named["aria-invalid"]}
      type={type}
      value={value}
      name={name}
      placeholder={placeholder}
      disabled={disabled}
      {...(lockId !== undefined && { "aria-describedby": lockId })}
      autoFocus={autoFocus}
      autoComplete={autoComplete}
      maxLength={maxLength}
      onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value)}
      onKeyDown={onKeyDown}
      onBlur={(event) => {
        if (bare) seen(event.currentTarget);
        onBlur?.();
      }}
      {...(verbatim && { spellCheck: false, autoCorrect: "off", autoCapitalize: "off" })}
      className={`${bare ? `${FIELD_BARE} w-full min-w-0` : `${INPUT_BOX} ${CONTROL_H[height]} ${large ? "text-lg! font-semibold" : ""}`} ${mono ? "font-mono" : ""}`}
    />
  );
  if (!bare || maxLength === undefined) return field;
  return (
    <div>
      {field}
      {value.length >= maxLength * 0.8 && <p className="text-right text-2xs text-faint tabular-nums">{value.length}/{maxLength}</p>}
    </div>
  );
}
