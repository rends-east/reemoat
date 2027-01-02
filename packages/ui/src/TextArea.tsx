import type { ChangeEvent, KeyboardEvent, ReactNode, Ref } from "react";
import { useLockId } from "./Lock.js";
import { useFieldName } from "./Field.js";
import { GrowArea } from "./Grow.js";

export function TextArea({
  label,
  value,
  onChange,
  placeholder,
  disabled: off,
  invalid,
  autoFocus,
  maxLength,
  countFrom,
  rows = 2,
  tall = false,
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
  tall?: boolean;
  verbatim?: boolean;
  bare?: boolean;
  onBlur?: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  ref?: Ref<HTMLTextAreaElement>;
}): ReactNode {
  const named = useFieldName(label);
  const lockId = useLockId();
  const disabled = off === true || lockId !== undefined;
  const held = (node: HTMLTextAreaElement | null): void => {
    if (typeof ref === "function") ref(node);
    else if (ref) ref.current = node;
    if (bare && node !== null) node.toggleAttribute("data-over", node.clientHeight > 30);
  };
  const area = (
    <GrowArea
      ref={held}
      {...named}
      data-bare={bare ? "" : undefined}
      aria-invalid={invalid === true ? true : named["aria-invalid"]}
      value={value}
      look={bare ? "bare" : "field"}
      least={bare && !tall ? 1 : rows}
      most={bare && !tall ? "page" : "window"}
      {...(verbatim && { spellCheck: false, autoCorrect: "off", autoCapitalize: "off" })}
      onBlur={onBlur}
      placeholder={placeholder}
      disabled={disabled}
      {...(lockId !== undefined && { "aria-describedby": lockId })}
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
