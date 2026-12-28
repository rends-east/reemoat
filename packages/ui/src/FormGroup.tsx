import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { Chevron } from "./Chevron.js";
import { Text } from "./Text.js";

/** One card of rows of 44, as iOS draws a settings group: every field of a form stands in it, with no box and no ring of its own, and a hairline between rows. */
export function FormGroup({ title, note, lead, wideLabels = false, children }: { title?: string; note?: string; /** What stands over the title and belongs to this group: a standing Notice. */ lead?: ReactNode; /** Where there is room the labels take what long ones need, one x for all the rows. */ wideLabels?: boolean; children: ReactNode }): ReactNode {
  const card = <div role="group" data-fcard="" data-wide={wideLabels ? "" : undefined} aria-label={title} className="group/form @container flex min-w-0 flex-col overflow-hidden rounded-sheet bg-surface [&>:last-child]:after:hidden [&>:last-child>:last-child]:after:hidden [--field:var(--color-fill)] contrast-more:border contrast-more:border-edge-strong">{children}</div>;
  if (title === undefined && note === undefined && lead === undefined) return card;
  return (
    <div {...(title !== undefined && { "data-titled": "" })} className="flex min-w-0 flex-col gap-2">
      {lead}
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
export function FormRow({ label, value, field, note, error, long = false, whole = false, onPress, kind = "pick", open = false, chosen = false, mark, marker, children }: { label: ReactNode; value?: ReactNode; field?: ReactNode; /** Muted words under a `field`, at its x. */ note?: string; error?: string; long?: boolean; whole?: boolean; onPress?: () => void; kind?: "pick" | "act" | "disclosure" | "choose"; open?: boolean; chosen?: boolean; mark?: ReactNode; /** The name a search finds and lights the row by; a label of words is its own, false for a row that is one of a list. */ marker?: string | false; children?: ReactNode }): ReactNode {
  const named = marker === false ? undefined : (marker ?? (typeof label === "string" && kind !== "choose" ? label : undefined));
  const ruled = "relative px-4 after:absolute after:right-0 after:bottom-0 after:left-4 after:h-px after:bg-edge data-lit:bg-raised data-lit:ring-2 data-lit:ring-brand data-lit:ring-inset first:data-lit:rounded-t-sheet last:data-lit:rounded-b-sheet";
  const ink = error === undefined ? "text-fg" : "text-danger";
  if (onPress !== undefined) {
    return (
      <button type="button" data-setting={named} data-dense="" onClick={onPress} {...(kind === "disclosure" && { "aria-expanded": open })} {...(kind === "choose" && { role: "radio", "aria-checked": chosen })} className={`${ruled} tap flex min-h-11 w-full items-center gap-x-4 py-3 text-left text-sm leading-5 text-fg [@media(hover:hover)]:hover:bg-fill`}>
        <span className={`min-w-0 flex-1 ${kind === "act" ? "font-semibold" : ""}`}>{label}</span>
        {value !== undefined && <span className="min-w-0 truncate text-muted">{value}</span>}
        {mark !== undefined && <span className="flex shrink-0 items-center">{mark}</span>}
        {kind === "choose" && <span className="flex size-5 shrink-0 items-center justify-center">{chosen && <span aria-hidden="true" className="flex size-5 items-center justify-center rounded-full bg-brand text-on-brand"><Check size={12} strokeWidth={3} aria-hidden="true" /></span>}</span>}
        {kind !== "act" && kind !== "choose" && <Chevron open={kind === "disclosure" && open} />}
      </button>
    );
  }
  if (field !== undefined && whole) {
    return (
      <div data-setting={named} data-dense="" className={`${ruled} min-h-11 py-3 text-sm leading-5`}>
        <span className="sr-only">{label}</span>
        {field}
        {error !== undefined && <p className="text-2xs text-danger">{error}</p>}
      </div>
    );
  }
  if (field !== undefined) {
    return (
      <div data-setting={named} data-dense="" className={`${ruled} flex min-h-11 flex-wrap items-baseline gap-x-4 gap-y-0.5 py-3`}>
        <span className={`w-full shrink-0 text-2xs leading-5 @min-[352px]:w-28 @min-[352px]:text-sm @min-[480px]:group-data-[wide]/form:w-44 ${error === undefined ? "text-muted @min-[352px]:text-fg" : "text-danger"}`}>{label}</span>
        <div className="w-full min-w-0 flex-1 text-sm leading-5 @min-[352px]:w-auto @min-[352px]:min-w-48 @min-[352px]:basis-48">
          {children === undefined ? field : (
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">{field}</div>
              <div className="-my-2 flex shrink-0 items-center">{children}</div>
            </div>
          )}
          {note !== undefined && <p className="text-2xs text-muted">{note}</p>}
          {error !== undefined && <p className="text-2xs text-danger">{error}</p>}
        </div>
      </div>
    );
  }
  return (
    <div data-setting={named} data-dense="" className={`${ruled} flex min-h-11 gap-x-4 gap-y-2 py-3 ${error !== undefined ? "flex-wrap" : ""} ${long ? "flex-col justify-center sm:flex-row sm:items-center" : "items-center"}`}>
      <span className={`min-w-0 flex-1 text-sm leading-5 ${ink}`}>{label}</span>
      {(value !== undefined || children !== undefined) && (
        <div className={`-my-2 flex w-max max-w-full shrink-0 items-center justify-end gap-2 text-sm leading-5 text-fg [&>[data-words]:last-child]:-mr-3 [&>[data-words]:last-child]:max-w-none [&>:last-child>[data-words]:last-child]:-mr-3 [&>:last-child>[data-words]:last-child]:max-w-none ${long ? "max-sm:w-full max-sm:justify-start max-sm:has-[[role=radiogroup]]:my-0" : ""}`}>
          {value !== undefined && <span className="max-w-48 truncate text-muted">{value}</span>}
          {children}
        </div>
      )}
      {error !== undefined && <p className="basis-full text-2xs text-danger">{error}</p>}
    </div>
  );
}
