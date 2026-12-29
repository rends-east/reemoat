import type { ChangeEvent, KeyboardEvent, ReactNode, Ref } from "react";
import { useFieldName } from "./Field.js";
import { GrowArea } from "./Grow.js";

/** It grows with its words from two lines to 40% of the window and has no grip; `wide` is for a text that is a page's own business. */
export function TextArea({
  label,
  value,
  onChange,
  placeholder,
  disabled,
  invalid,
  autoFocus,
  maxLength,
  countFrom,
  rows = 2,
  verbatim = false,
  bare = false,
  onBlur,
  onKeyDown,
  ref,
}: {
  label?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  maxLength?: number;
  /** The length the count appears at; four fifths of `maxLength` where unsaid. */
  countFrom?: number;
  /** The fewest lines it shows. */
  rows?: number;
  /** What is typed is kept as it is: no correction, no capital. */
  verbatim?: boolean;
  /** Inside a `FormRow`: no ground, no line; with `maxLength` its count stands at the right under it. */
  bare?: boolean;
  onBlur?: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  ref?: Ref<HTMLTextAreaElement>;
}): ReactNode {
  const named = useFieldName(label);
  const area = (
    <GrowArea
      ref={ref}
      {...named}
      aria-invalid={invalid === true ? true : named["aria-invalid"]}
      value={value}
      look={bare ? "bare" : "field"}
      least={rows}
      most="window"
      {...(verbatim && { spellCheck: false, autoCorrect: "off", autoCapitalize: "off" })}
      onBlur={onBlur}
      placeholder={placeholder}
      disabled={disabled}
      autoFocus={autoFocus}
      maxLength={maxLength}
      onChange={(event: ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value)}
      onKeyDown={onKeyDown}
    />
  );
  if (!bare || maxLength === undefined) return area;
  return (
    <div>
      {area}
      {value.length >= (countFrom ?? maxLength * 0.8) && <p className="text-right text-2xs text-faint tabular-nums">{value.length}/{maxLength}</p>}
    </div>
  );
}
