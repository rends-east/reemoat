import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { Text } from "./Text.js";

/** One card of rows of 44, as iOS draws a settings group: every field of a form stands in it, with no box and no ring of its own, and a hairline between rows. */
export function FormGroup({ title, note, children }: { title?: string; note?: string; children: ReactNode }): ReactNode {
  const card = <div role="group" data-fcard="" aria-label={title} className="@container flex min-w-0 flex-col overflow-hidden rounded-sheet bg-surface [&>:last-child]:after:hidden [&>:last-child>:last-child]:after:hidden [--field:var(--color-fill)] contrast-more:border contrast-more:border-edge-strong">{children}</div>;
  if (title === undefined && note === undefined) return card;
  return (
    <div data-titled="" className="flex min-w-0 flex-col gap-2">
      {title !== undefined && <div className="px-4"><Text role="heading" as="h2">{title}</Text></div>}
      {card}
      {note !== undefined && <div className="px-4"><Text role="small" tone="muted" as="p">{note}</Text></div>}
    </div>
  );
}

/**
 * A row. The label is at the left in `fg`; a `field` (a bare `Input` or `TextArea`) begins at one x for every text row, and at 390, where a long text does not fit beside its label, drops under it
 * in the same row; `value` is what is shown at rest (muted) and `children` the controls and what was typed (fg). An `error` colours the label and stands in words under the value.
 */
export function FormRow({ label, value, field, error, long = false, whole = false, onPress, kind = "pick", open = false, chosen = false, mark, children }: { label: ReactNode; value?: ReactNode; field?: ReactNode; error?: string; long?: boolean; whole?: boolean; onPress?: () => void; kind?: "pick" | "act" | "disclosure" | "choose"; open?: boolean; chosen?: boolean; mark?: ReactNode; children?: ReactNode }): ReactNode {
  const ruled = "relative px-4 after:absolute after:right-0 after:bottom-0 after:left-4 after:h-px after:bg-edge";
  const ink = error === undefined ? "text-fg" : "text-danger";
  if (onPress !== undefined) {
    return (
      <button type="button" onClick={onPress} {...(kind === "disclosure" && { "aria-expanded": open })} {...(kind === "choose" && { role: "radio", "aria-checked": chosen })} className={`${ruled} tap flex min-h-11 w-full items-center gap-x-4 py-3 text-left text-sm leading-5 text-fg [@media(hover:hover)]:hover:bg-fill`}>
        <span className={`min-w-0 flex-1 ${kind === "act" ? "font-semibold" : ""}`}>{label}</span>
        {value !== undefined && <span className="min-w-0 truncate text-muted">{value}</span>}
        {mark !== undefined && <span className="flex shrink-0 items-center">{mark}</span>}
        {kind === "choose" && <span className="flex size-5 shrink-0 items-center justify-center">{chosen && <span aria-hidden="true" className="flex size-5 items-center justify-center rounded-full bg-brand text-on-brand"><Check size={12} strokeWidth={3} aria-hidden="true" /></span>}</span>}
        {kind !== "act" && kind !== "choose" && <span aria-hidden="true" className={`text-faint transition-transform ${kind === "disclosure" && open ? "rotate-90" : ""}`}>›</span>}
      </button>
    );
  }
  if (field !== undefined && whole) {
    return (
      <div className={`${ruled} min-h-11 py-3 text-sm leading-5`}>
        <span className="sr-only">{label}</span>
        {field}
        {error !== undefined && <p className="text-2xs text-danger">{error}</p>}
      </div>
    );
  }
  if (field !== undefined) {
    return (
      <div className={`${ruled} flex min-h-11 flex-wrap items-baseline gap-x-4 gap-y-0.5 py-3`}>
        <span className={`w-full shrink-0 text-2xs leading-5 @min-[352px]:w-28 @min-[352px]:text-sm ${error === undefined ? "text-muted @min-[352px]:text-fg" : "text-danger"}`}>{label}</span>
        <div className="w-full min-w-0 flex-1 text-sm leading-5 @min-[352px]:w-auto @min-[352px]:min-w-48 @min-[352px]:basis-48">
          {field}
          {error !== undefined && <p className="text-2xs text-danger">{error}</p>}
        </div>
      </div>
    );
  }
  return (
    <div className={`${ruled} flex min-h-11 gap-x-4 gap-y-2 py-3 ${error !== undefined ? "flex-wrap" : ""} ${long ? "flex-col justify-center sm:flex-row sm:items-center" : "items-center"}`}>
      <span className={`min-w-0 flex-1 text-sm leading-5 ${ink}`}>{label}</span>
      {(value !== undefined || children !== undefined) && (
        <div className={`-my-2 flex w-max max-w-full shrink-0 items-center justify-end gap-2 text-sm leading-5 text-fg [&>[data-words]:last-child]:-mr-3 [&>[data-words]:last-child]:max-w-none [&>:last-child>[data-words]:last-child]:-mr-3 [&>:last-child>[data-words]:last-child]:max-w-none ${long ? "max-sm:w-full max-sm:justify-start" : ""}`}>
          {value !== undefined && <span className="max-w-48 truncate text-muted">{value}</span>}
          {children}
        </div>
      )}
      {error !== undefined && <p className="basis-full text-2xs text-danger">{error}</p>}
    </div>
  );
}
