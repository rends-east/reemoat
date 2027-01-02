import { useId, type ReactNode } from "react";
import { CHECKBOX_BOX } from "@reemoat/ui";

export const FIELD_LABEL = "text-xs font-medium text-fg";

export const CHECKBOX = CHECKBOX_BOX;

export function Field({
  label,
  hint,
  error = null,
  className = "",
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  className?: string;
  children: (ids: { id: string; labelledBy: string; describedBy: string | undefined }) => ReactNode;
}): ReactNode {
  const id = useId();
  const labelId = `${id}-label`;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const said = [hint === undefined ? null : hintId, error === null ? null : errorId].filter((one) => one !== null);
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label id={labelId} htmlFor={id} className={FIELD_LABEL}>
        {label}
      </label>
      {children({ id, labelledBy: labelId, describedBy: said.length === 0 ? undefined : said.join(" ") })}
      {hint !== undefined && (
        <p id={hintId} className="text-xs text-muted">
          {hint}
        </p>
      )}
      {error !== null && (
        <p id={errorId} className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
