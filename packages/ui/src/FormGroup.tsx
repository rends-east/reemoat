import { Children, type MouseEvent, type ReactNode } from "react";
import { Check } from "lucide-react";
import { CHECKBOX_BOX } from "./Checkbox.js";
import { Chevron } from "./Chevron.js";
import { useRowLock, type RowLock } from "./Lock.js";
import { Noted } from "./Noted.js";
import { Text } from "./Text.js";

export function FormGroup({ title, aside, note, lead, wideLabels = false, children }: { title?: string; aside?: ReactNode; note?: string; lead?: ReactNode; wideLabels?: boolean; children: ReactNode }): ReactNode {
  const alone = aside === undefined && note === undefined && lead === undefined;
  if (alone && Children.toArray(children).length === 0) return null;
  const card = <div role="group" data-fcard="" data-wide={wideLabels ? "" : undefined} aria-label={title} className="group/form @container flex min-w-0 flex-col empty:hidden [&>:last-child]:after:hidden [&>:last-child>:last-child]:after:hidden">{children}</div>;
  if (title === undefined && note === undefined && lead === undefined) return card;
  return (
    <div {...(title !== undefined && { "data-titled": "" })} className={`flex min-w-0 flex-col ${title === undefined ? "gap-2" : ""} ${alone ? "has-[>[data-fcard]:empty]:hidden" : ""}`}>
      {lead !== undefined && <div className={title === undefined ? "" : "pb-2"}>{lead}</div>}
      {title !== undefined && aside === undefined && <Text role="heading" as="h2">{title}</Text>}
      {title !== undefined && aside !== undefined && (
        <div className="flex min-w-0 items-center justify-between gap-4">
          <Text role="heading" as="h2">{title}</Text>
          <div className="flex h-5 shrink-0 items-center">{aside}</div>
        </div>
      )}
      {card}
      {note !== undefined && (
        <div className={title === undefined ? "" : "pt-2"}>
          <Text role="small" tone="muted" as="p">{note}</Text>
        </div>
      )}
    </div>
  );
}

function intoField(event: MouseEvent<HTMLDivElement>): void {
  const pressed = event.target as Element;
  if (!event.currentTarget.contains(pressed) || pressed.closest("input, textarea, button, a, label, select, [role=button]") !== null) return;
  event.currentTarget.querySelector<HTMLElement>("input[data-bare]:enabled, textarea[data-bare]:enabled")?.focus();
}

type RowProps = { locked?: string; lead?: ReactNode; nested?: boolean; end?: ReactNode; label: ReactNode; value?: ReactNode; field?: ReactNode; note?: string; error?: string; long?: boolean; whole?: boolean; onPress?: () => void; onChange?: (next: boolean) => void; checked?: boolean; aside?: ReactNode; disabled?: boolean; kind?: "pick" | "act" | "disclosure" | "choose" | "check"; open?: boolean; chosen?: boolean; mark?: ReactNode; marker?: string | false; children?: ReactNode };

export function FormRow({ locked, ...props }: RowProps): ReactNode {
  const lock = useRowLock(locked);
  return lock.hold(<Row {...props} lock={lock} />);
}

function Row({ lock, label, value, field, note, error, long = false, whole = false, onPress, onChange, checked = false, aside, disabled, kind = "pick", open = false, chosen = false, mark, marker, end, lead, nested = false, children }: Omit<RowProps, "locked"> & { lock: RowLock }): ReactNode {
  const named = marker === false ? undefined : (marker ?? (typeof label === "string" && kind !== "choose" ? label : undefined));
  const ruled = "relative -mx-2 rounded-md px-2 after:absolute after:inset-x-2 after:bottom-0 after:h-px after:bg-edge data-lit:bg-chosen data-lit:ring-2 data-lit:ring-brand data-lit:ring-inset";
  const ink = error === undefined ? "text-fg" : "text-danger";
  if (kind === "check") {
    return <CheckRow checked={checked} onChange={(next) => onChange?.(next)} label={label} {...(end !== undefined && { end })} {...(aside !== undefined && { aside })} {...(disabled !== undefined && { disabled })} {...(named !== undefined && { marker: named })} />;
  }
  const sign = <span className="flex size-5 shrink-0 items-center justify-center">{chosen && <span aria-hidden="true" className="flex size-5 items-center justify-center rounded-full bg-brand text-on-brand"><Check size={12} strokeWidth={3} aria-hidden="true" /></span>}</span>;
  const noted = kind === "choose" && note !== undefined ? <Noted sign={sign} title={label} note={<Text role="small" tone="muted">{note}</Text>} /> : null;
  if (noted !== null && onPress === undefined) {
    return (
      <div data-setting={named} data-dense="" className={`${ruled} flex min-h-11 items-center py-3 text-sm leading-5 text-fg`}>
        {noted}
        {chosen && <span className="sr-only">Chosen</span>}
      </div>
    );
  }
  if (onPress !== undefined) {
    return (
      <button type="button" data-setting={named} data-dense="" onClick={onPress} {...(kind === "disclosure" && { "aria-expanded": open })} {...(kind === "choose" && { role: "radio", "aria-checked": chosen })} className={`${nested ? ruled.replace("px-2", "pr-2 pl-10").replace("after:inset-x-2", "after:right-2 after:left-10") : ruled} tap flex min-h-11 w-[calc(100%+1rem)] items-center gap-x-4 py-3 text-left text-sm leading-5 text-fg [@media(hover:hover)]:hover:bg-hover`}>
        {lead !== undefined && <span className="flex size-4 shrink-0 items-center justify-center text-muted">{lead}</span>}
        {noted ?? <span className={`min-w-0 flex-1 ${kind === "act" ? "font-semibold" : ""}`}>{label}</span>}
        {value !== undefined && <span className="min-w-0 truncate text-muted">{value}</span>}
        {mark !== undefined && <span className="flex shrink-0 items-center">{mark}</span>}
        {kind === "choose" && noted === null && sign}
        {kind !== "act" && kind !== "choose" && <Chevron open={kind === "disclosure" && open} />}
      </button>
    );
  }
  if (field !== undefined && whole) {
    return (
      <div {...lock.attrs} data-setting={named} data-dense="" data-whole="" onClick={intoField} className={`${ruled} ${lock.look} min-h-11 py-3 text-sm leading-5`}>
        <span className="sr-only">{label}</span>
        {field}
        {lock.note}
        {error !== undefined && <p className="text-2xs text-danger">{error}</p>}
      </div>
    );
  }
  if (field !== undefined) {
    return (
      <div {...lock.attrs} data-setting={named} data-dense="" onClick={intoField} className={`${ruled} ${lock.look} flex min-h-11 flex-wrap items-baseline gap-x-4 gap-y-0.5 py-3`}>
        {lock.note}
        <span className={`w-full shrink-0 text-2xs leading-5 @min-[352px]:w-28 @min-[352px]:text-sm @min-[480px]:group-data-[wide]/form:w-44 ${error === undefined ? "text-muted @min-[352px]:text-fg" : "text-danger"} ${lock.ink}`}>{label}</span>
        <div data-row-field="" className="w-full min-w-0 flex-1 text-sm leading-5 @min-[352px]:ml-auto @min-[352px]:w-auto @min-[352px]:max-w-80 @min-[352px]:min-w-48 @min-[352px]:basis-48 [[role=dialog]_&]:max-w-none">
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
    <div {...lock.attrs} data-setting={named} data-dense="" className={`${ruled} ${lock.look} flex min-h-11 gap-x-4 gap-y-2 py-3 ${error !== undefined ? "flex-wrap" : ""} ${long ? "flex-col justify-center sm:flex-row sm:items-center" : "items-center"}`}>
      {lead !== undefined && <span className="flex size-4 shrink-0 items-center justify-center text-muted">{lead}</span>}
      <span className={`min-w-0 flex-1 text-sm leading-5 [&>button]:-my-2 ${ink}`}>{label}</span>
      {(value !== undefined || children !== undefined) && (
        <div className={`-my-2 flex w-max max-w-full shrink-0 items-center justify-end gap-2 text-sm leading-5 text-fg [&>[data-words]:last-child]:-mr-3 [&>[data-words]:last-child]:max-w-none [&>:last-child>[data-words]:last-child]:-mr-3 [&>:last-child>[data-words]:last-child]:max-w-none ${long ? "max-sm:w-full max-sm:justify-start" : ""}`}>
          {value !== undefined && <span className="max-w-48 truncate text-muted">{value}</span>}
          {children}
        </div>
      )}
      {error !== undefined && <p className="basis-full text-2xs text-danger">{error}</p>}
      {lock.note}
    </div>
  );
}

export function CheckRow({ checked, onChange, label, aside, end, disabled: off = false, plain = false, marker }: { checked: boolean; onChange: (next: boolean) => void; label: ReactNode; aside?: ReactNode; end?: ReactNode; disabled?: boolean; plain?: boolean; marker?: string }): ReactNode {
  const lock = useRowLock();
  const disabled = off || lock.on;
  const card = "relative -mx-2 min-h-11 rounded-md px-2 py-3 leading-5 after:absolute after:inset-x-2 after:bottom-0 after:h-px after:bg-edge data-lit:bg-chosen data-lit:ring-2 data-lit:ring-brand data-lit:ring-inset";
  const flat = "min-h-11 rounded-md px-2 [@media(pointer:fine)]:min-h-8";
  const tick = (
    <>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} className={`${CHECKBOX_BOX}`} />
      <span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
      {aside !== undefined && <span className="flex max-w-2/5 min-w-0 shrink-0 items-center gap-1 text-muted">{aside}</span>}
    </>
  );
  const ink = disabled ? "text-faint" : "text-fg [@media(hover:hover)]:hover:bg-hover";
  if (end !== undefined) {
    return (
      <div {...lock.attrs} data-setting={marker} data-dense="" className={`${plain ? `${flat} w-full` : card} flex min-w-0 items-center gap-2 text-sm ${ink} ${lock.look}`}>
        <label className="tap flex min-w-0 flex-1 items-center gap-2">{tick}</label>
        {end}
        {lock.note}
      </div>
    );
  }
  return (
    <label {...lock.attrs} data-setting={marker} data-dense="" className={`${plain ? `${flat} w-full` : card} tap flex min-w-0 items-center gap-2 text-sm ${ink} ${lock.look}`}>
      {tick}
      {lock.note}
    </label>
  );
}
