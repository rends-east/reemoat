import { useId, type ReactNode } from "react";
import { CHECKBOX_BOX } from "./Checkbox.js";

/** Pick one of a few that are all shown; `name` ties the group together for the keyboard. */
export function Radio({
  label,
  name,
  checked,
  onChange,
  disabled = false,
  note,
}: {
  label: string;
  name: string;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  /** What is to be known of this choice; it stands under its name, bound to the button. */
  note?: string;
}): ReactNode {
  const id = useId();
  if (note !== undefined) {
    return (
      <span className="inline-flex min-h-9 items-start gap-2 py-2 [@media(pointer:coarse)]:min-h-11">
        <span className="flex h-5 items-center">
          <input id={id} type="radio" name={name} checked={checked} disabled={disabled} onChange={onChange} aria-describedby={`${id}-note`} className={`tap ${CHECKBOX_BOX} disabled:opacity-40`} />
        </span>
        <span className="flex min-w-0 flex-col">
          <label htmlFor={id} className={`text-sm ${disabled ? "text-faint" : "text-fg"}`}>
            {label}
          </label>
          <span id={`${id}-note`} className="text-xs text-muted">{note}</span>
        </span>
      </span>
    );
  }
  return (
    <span className="inline-flex min-h-9 items-center gap-2 [@media(pointer:coarse)]:min-h-11">
      <input id={id} type="radio" name={name} checked={checked} disabled={disabled} onChange={onChange} className={`tap ${CHECKBOX_BOX} disabled:opacity-40`} />
      <label htmlFor={id} className={`text-sm ${disabled ? "text-faint" : "text-fg"}`}>
        {label}
      </label>
    </span>
  );
}
