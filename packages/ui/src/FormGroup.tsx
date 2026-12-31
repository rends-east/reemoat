import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { CHECKBOX_BOX } from "./Checkbox.js";
import { Chevron } from "./Chevron.js";
import { Text } from "./Text.js";

export function FormGroup({ title, note, lead, wideLabels = false, children }: { title?: string; note?: string; lead?: ReactNode; wideLabels?: boolean; children: ReactNode }): ReactNode {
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

export function FormRow({ label, value, field, note, error, long = false, whole = false, onPress, onChange, checked = false, aside, disabled, kind = "pick", open = false, chosen = false, mark, marker, end, lead, nested = false, children }: { lead?: ReactNode; nested?: boolean; end?: ReactNode; label: ReactNode; value?: ReactNode; field?: ReactNode; note?: string; error?: string; long?: boolean; whole?: boolean; onPress?: () => void; onChange?: (next: boolean) => void; checked?: boolean; aside?: ReactNode; disabled?: boolean; kind?: "pick" | "act" | "disclosure" | "choose" | "check"; open?: boolean; chosen?: boolean; mark?: ReactNode; marker?: string | false; children?: ReactNode }): ReactNode {
  const named = marker === false ? undefined : (marker ?? (typeof label === "string" && kind !== "choose" ? label : undefined));
  const ruled = "relative px-4 after:absolute after:right-0 after:bottom-0 after:left-4 after:h-px after:bg-edge data-lit:bg-raised data-lit:ring-2 data-lit:ring-brand data-lit:ring-inset first:data-lit:rounded-t-sheet last:data-lit:rounded-b-sheet";
  const ink = error === undefined ? "text-fg" : "text-danger";
  if (kind === "check") {
    return <CheckRow checked={checked} onChange={(next) => onChange?.(next)} label={label} {...(end !== undefined && { end })} {...(aside !== undefined && { aside })} {...(disabled !== undefined && { disabled })} {...(named !== undefined && { marker: named })} />;
  }
  if (onPress !== undefined) {
    return (
      <button type="button" data-setting={named} data-dense="" onClick={onPress} {...(kind === "disclosure" && { "aria-expanded": open })} {...(kind === "choose" && { role: "radio", "aria-checked": chosen })} className={`${nested ? ruled.replace("px-4", "pr-4 pl-12").replace("after:left-4", "after:left-12") : ruled} tap flex min-h-11 w-full items-center gap-x-4 py-3 text-left text-sm leading-5 text-fg [@media(hover:hover)]:hover:bg-fill`}>
        {lead !== undefined && <span className="flex size-4 shrink-0 items-center justify-center text-muted">{lead}</span>}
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

export function CheckRow({ checked, onChange, label, aside, end, disabled = false, plain = false, marker }: { checked: boolean; onChange: (next: boolean) => void; label: ReactNode; aside?: ReactNode; end?: ReactNode; disabled?: boolean; plain?: boolean; marker?: string }): ReactNode {
  const card = "relative min-h-11 px-4 py-3 leading-5 after:absolute after:right-0 after:bottom-0 after:left-4 after:h-px after:bg-edge data-lit:bg-raised data-lit:ring-2 data-lit:ring-brand data-lit:ring-inset";
  const flat = "min-h-11 rounded-md px-2 [@media(pointer:fine)]:min-h-8";
  const tick = (
    <>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} className={`${CHECKBOX_BOX}`} />
      <span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
      {aside !== undefined && <span className="flex max-w-2/5 min-w-0 shrink-0 items-center gap-1 text-muted">{aside}</span>}
    </>
  );
  const ink = disabled ? "text-faint" : "text-fg [@media(hover:hover)]:hover:bg-fill";
  if (end !== undefined) {
    return (
      <div data-setting={marker} data-dense="" className={`${plain ? flat : card} flex w-full min-w-0 items-center gap-2 text-sm ${ink}`}>
        <label className="tap flex min-w-0 flex-1 items-center gap-2">{tick}</label>
        {end}
      </div>
    );
  }
  return (
    <label data-setting={marker} data-dense="" className={`${plain ? flat : card} tap flex w-full min-w-0 items-center gap-2 text-sm ${ink}`}>
      {tick}
    </label>
  );
}
