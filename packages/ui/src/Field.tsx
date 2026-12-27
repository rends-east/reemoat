import { createContext, useContext, useId, type ReactNode } from "react";

export interface FieldIds {
  id: string;
  labelledBy: string;
  describedBy: string | undefined;
  invalid: boolean;
}

const Held = createContext<FieldIds | null>(null);

/** What a control inside a `Field` takes: the name, what is said under it and whether it is wrong; or its own `label` outside one. */
export function useFieldName(label: string | undefined): {
  id: string | undefined;
  "aria-label": string | undefined;
  "aria-labelledby": string | undefined;
  "aria-describedby": string | undefined;
  "aria-invalid": true | undefined;
} {
  const field = useContext(Held);
  return {
    id: field?.id,
    "aria-label": field === null ? label : undefined,
    "aria-labelledby": field?.labelledBy,
    "aria-describedby": field?.describedBy,
    "aria-invalid": field?.invalid === true ? true : undefined,
  };
}

/**
 * A name, one control and what is said under it. The name is a sibling of the control and never a wrapper: a `<label>` activates
 * its first labelable descendant, and a picker's trigger is one. Children may be a function that takes the ids, for a control that is not ours.
 */
export function Field({
  label,
  hint,
  error = null,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode | ((ids: FieldIds) => ReactNode);
}): ReactNode {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const said = [hint === undefined ? null : hintId, error === null ? null : errorId].filter((one) => one !== null);
  const ids: FieldIds = { id, labelledBy: `${id}-label`, describedBy: said.length === 0 ? undefined : said.join(" "), invalid: error !== null };
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label id={ids.labelledBy} htmlFor={id} className={`px-3 text-2xs font-medium ${ids.invalid ? "text-danger" : "text-muted"}`}>
        {label}
      </label>
      <Held value={ids}>{typeof children === "function" ? children(ids) : children}</Held>
      {hint !== undefined && (
        <p id={hintId} className="px-3 text-2xs text-muted">
          {hint}
        </p>
      )}
      {error !== null && (
        <p id={errorId} className="px-3 text-2xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
