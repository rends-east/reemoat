import type { ChangeEvent, KeyboardEvent, ReactNode, Ref } from "react";
import { useFieldName } from "./Field.js";
import { GrowArea } from "./Grow.js";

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
  countFrom?: number;
  rows?: number;
  verbatim?: boolean;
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
