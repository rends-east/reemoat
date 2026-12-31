import { useId, type ReactNode } from "react";

export const CHECKBOX_BOX = "kit-box size-4 shrink-0 rounded-sm accent-brand [&[type=radio]]:rounded-full [&:not(:checked)]:outline [&:not(:checked)]:outline-1 [&:not(:checked)]:-outline-offset-1 [&:not(:checked)]:outline-edge-strong";

export function Checkbox({
  label,
  checked,
  onChange,
  mixed = false,
  disabled = false,
  hideLabel = false,
  tight = false,
  note,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  mixed?: boolean;
  disabled?: boolean;
  hideLabel?: boolean;
  tight?: boolean;
  note?: string;
}): ReactNode {
  const id = useId();
  if (note !== undefined && !hideLabel) {
    return (
      <span className="inline-flex min-h-9 items-start gap-2 py-2 [@media(pointer:coarse)]:min-h-11">
        <span className="flex h-5 items-center">{box(id, checked, onChange, mixed, disabled, `${id}-note`)}</span>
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
    <span className={`items-center gap-2 ${tight ? "flex h-5" : "inline-flex min-h-9 [@media(pointer:coarse)]:min-h-11"}`}>
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={hideLabel ? label : undefined}
        ref={(node) => {
          if (node !== null) node.indeterminate = mixed && !checked;
        }}
        onChange={(event) => onChange(event.target.checked)}
        className={`tap ${CHECKBOX_BOX}`}
      />
      {!hideLabel && (
        <label htmlFor={id} className={`text-sm ${disabled ? "text-faint" : "text-fg"}`}>
          {label}
        </label>
      )}
    </span>
  );
}

function box(id: string, checked: boolean, onChange: (next: boolean) => void, mixed: boolean, disabled: boolean, describedBy: string): ReactNode {
  return (
    <input
      id={id}
      type="checkbox"
      checked={checked}
      disabled={disabled}
      aria-describedby={describedBy}
      ref={(node) => {
        if (node !== null) node.indeterminate = mixed && !checked;
      }}
      onChange={(event) => onChange(event.target.checked)}
      className={`tap ${CHECKBOX_BOX}`}
    />
  );
}
