import type { ChangeEvent, KeyboardEvent, ReactNode, Ref } from "react";
import { CONTROL_H, useControlSize, type ControlSize } from "./controlSize.js";
import { useFieldName } from "./Field.js";

/** What a lone field looks like, with no height and no padding: a ground, no line and no ring (the caret says where you write); line and ring come back for whoever asks for more contrast. */
export const FIELD_BOX =
  "tap no-focus-ring rounded-field border border-transparent bg-(--field) text-sm leading-5 text-fg caret-focus outline-none placeholder:text-faint disabled:text-faint aria-invalid:text-danger [@media(prefers-contrast:more)]:border-edge-strong [@media(prefers-contrast:more)]:focus:outline-2 [@media(prefers-contrast:more)]:focus:outline-solid [@media(prefers-contrast:more)]:focus:outline-focus";

/** A field that stands in a row of a `FormRow`: no ground, no line, no ring; only its words and the caret. */
export const FIELD_BARE = "tap no-focus-ring border-0 bg-transparent p-0 text-sm leading-5 text-fg caret-focus outline-none placeholder:text-faint disabled:text-faint aria-invalid:text-danger";

export const FIELD_LOOK = `${FIELD_BOX} min-h-9 px-3`;

export const INPUT_BOX = `${FIELD_BOX} w-full min-w-0 px-3`;

export interface InputProps {
  /** Its name, unless a `Field` names it. */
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
  /** Text that is not prose (a name, an address): no spelling help, no capital. */
  verbatim?: boolean;
  /** Inside a `FormRow`: no ground, no line. */
  bare?: boolean;
  /** The name of the thing itself, at the head of its form. */
  large?: boolean;
  ref?: Ref<HTMLInputElement>;
}

export function Input({ label, value, onChange, placeholder, type = "text", size, disabled, invalid, autoFocus, autoComplete, maxLength, name, mono = false, onKeyDown, onBlur, verbatim = false, bare = false, large = false, ref }: InputProps): ReactNode {
  const height = useControlSize(size);
  const named = useFieldName(label);
  const field = (
    <input
      ref={ref}
      {...named}
      aria-invalid={invalid === true ? true : named["aria-invalid"]}
      type={type}
      value={value}
      name={name}
      placeholder={placeholder}
      disabled={disabled}
      autoFocus={autoFocus}
      autoComplete={autoComplete}
      maxLength={maxLength}
      onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value)}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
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
