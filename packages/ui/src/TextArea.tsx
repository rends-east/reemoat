import { useLayoutEffect, useRef, type ChangeEvent, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { useFieldName } from "./Field.js";
import { FIELD_BARE, FIELD_BOX } from "./Input.js";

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
  const own = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => {
    const box = own.current;
    if (box === null) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
  }, [value]);
  const area = (
    <textarea
      ref={(node) => {
        own.current = node;
        if (typeof ref === "function") ref(node);
        else if (ref !== undefined && ref !== null) ref.current = node;
      }}
      {...named}
      aria-invalid={invalid === true ? true : named["aria-invalid"]}
      value={value}
      rows={rows}
      {...(verbatim && { spellCheck: false, autoCorrect: "off", autoCapitalize: "off" })}
      onBlur={onBlur}
      placeholder={placeholder}
      disabled={disabled}
      autoFocus={autoFocus}
      maxLength={maxLength}
      onChange={(event: ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value)}
      onKeyDown={onKeyDown}
      className={`${bare ? FIELD_BARE : `${FIELD_BOX} px-3 py-2`} block max-h-[40dvh] w-full min-w-0 resize-none`}
    />
  );
  if (!bare || maxLength === undefined) return area;
  return (
    <div>
      {area}
      {value.length >= maxLength * 0.8 && <p className="text-right text-2xs text-faint tabular-nums">{value.length}/{maxLength}</p>}
    </div>
  );
}
