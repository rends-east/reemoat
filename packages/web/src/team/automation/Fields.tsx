import { FormGroup, FormRow, Input, QuietPick, Segments, TimeField } from "@reemoat/ui";
import { useEffect, useId, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, Dropdown, FIELD } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { FIELD_LABEL } from "../../ui/kit/Field";
import { useApp } from "../context";
import { wakeWords } from "../inbox";
import type { QuietDraft } from "./form";
import { DAY_NAMES, SCHEDULE_NAME, toCron, type Schedule, type ScheduleKind } from "./words";

export const AREA = "w-full resize-y rounded-md bg-(--field) p-3 text-sm outline-none [field-sizing:content]";

export function Labelled({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }): ReactNode {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className={FIELD_LABEL}>{label}</label>
      {children(id)}
      {hint !== undefined && <p className="text-xs text-faint">{hint}</p>}
    </div>
  );
}

export function Choice<T extends string>({ label, names, value, onChange }: { label: string; names: Record<T, string>; value: T; onChange: (next: T) => void }): ReactNode {
  return (
    <Segments<T> label={label} items={(Object.keys(names) as T[]).map((one) => ({ value: one, label: names[one] }))} value={value} onChange={onChange} />
  );
}

export function Pick({ label, items, value, onChange, empty }: { label: string; items: { value: string; label: string }[]; value: string; onChange: (next: string) => void; empty?: string }): ReactNode {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className={FIELD_LABEL}>{label}</span>
      <Dropdown title={label} items={items} value={value} onChange={onChange} trigger={<span className="truncate">{items.find((one) => one.value === value)?.label ?? empty ?? "Choose…"}</span>} />
    </div>
  );
}

export const ZONES: readonly string[] = ["UTC", ...Intl.supportedValuesOf("timeZone").filter((one) => one !== "UTC")];

export function ZoneField({ value, onChange }: { value: string; onChange: (next: string) => void }): ReactNode {
  const list = useId();
  return (
    <Labelled label="Time zone">
      {(id) => (
        <>
          <input {...VERBATIM_FIELD} id={id} list={list} value={value} onChange={(event) => onChange(event.target.value)} className={`w-full min-w-0 ${FIELD}`} />
          <datalist id={list}>
            {ZONES.map((one) => (
              <option key={one} value={one} />
            ))}
          </datalist>
        </>
      )}
    </Labelled>
  );
}

const WAIT_MS = 400;

/** The server's next times for a line, asked a moment after the last key. */
function usePreview(cron: string, timezone: string): string {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [answer, setAnswer] = useState<{ times: number[] } | { error: string } | null>(null);
  useEffect(() => {
    setAnswer(null);
    if (cron === "" || timezone === "") return;
    let live = true;
    const timer = window.setTimeout(() => {
      store.client.automation.cronPreview(w, cron, timezone).then(
        (times) => live && setAnswer({ times }),
        (cause) => {
          if (ApiError.isApiError(cause) && cause.status === 401) return store.signedOut();
          if (live) setAnswer({ error: errorText(cause) });
        },
      );
    }, WAIT_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [store, w, cron, timezone]);
  if (answer === null) return cron === "" ? "Write a cron line." : "Working out the next times…";
  if ("error" in answer) return answer.error;
  return answer.times.length === 0 ? "This never comes within five years." : `Next, your time: ${answer.times.map(wakeWords).join("; ")}.`;
}

export function ScheduleFields({ value, timezone, onChange, onZone, lead, note: own }: { lead?: ReactNode; note?: string; value: Schedule; timezone: string; onChange: (next: Schedule) => void; onZone: (next: string) => void }): ReactNode {
  const set = (patch: Partial<Schedule>): void => onChange({ ...value, ...patch });
  const pick = (kind: ScheduleKind): void => set({ kind, ...(kind === "custom" && value.kind !== "custom" && { cron: toCron(value) }) });
  const note = usePreview(toCron(value), timezone.trim());
  const minute = String(Number(value.time.slice(3)));
  return (
    <FormGroup note={[note, own ?? ""].filter((one) => one !== "").join(" ")}>
      {lead}
      <FormRow label="Repeats">
        <QuietPick label="Repeats" value={value.kind} items={(Object.keys(SCHEDULE_NAME) as ScheduleKind[]).map((one) => ({ value: one, label: SCHEDULE_NAME[one] }))} onChange={pick} trigger={<span>{SCHEDULE_NAME[value.kind]}</span>} align="right" look="words" />
      </FormRow>
      {value.kind === "weekly" && (
        <FormRow label="Day">
          <QuietPick label="Day" value={String(value.day)} items={DAY_NAMES.map((name, day) => ({ value: String(day), label: name }))} onChange={(day) => set({ day: Number(day) })} trigger={<span>{DAY_NAMES[value.day]}</span>} align="right" look="words" />
        </FormRow>
      )}
      {value.kind === "hourly" && (
        <FormRow
          label="Minute of the hour"
          field={<Input bare label="Minute of the hour" value={minute} onChange={(next) => set({ time: `00:${String(Math.min(59, Math.max(0, Math.trunc(Number(next) || 0)))).padStart(2, "0")}` })} />}
        />
      )}
      {(value.kind === "daily" || value.kind === "weekdays" || value.kind === "weekly") && (
        <FormRow label="Time"><TimeField label="Time" value={value.time} onChange={(time) => set({ time })} /></FormRow>
      )}
      {value.kind === "custom" && <FormRow label="Cron line" field={<Input bare verbatim mono label="Cron line" value={value.cron} onChange={(cron) => set({ cron })} />} />}
      <FormRow label="Time zone">
        <QuietPick label="Time zone" search value={timezone} items={ZONES.map((one) => ({ value: one, label: one }))} onChange={onZone} trigger={<span>{timezone}</span>} align="right" look="words" />
      </FormRow>
    </FormGroup>
  );
}

export function QuietFields({ value, onChange, inherit }: { value: QuietDraft; onChange: (next: QuietDraft) => void; inherit: string | null }): ReactNode {
  const set = (patch: Partial<QuietDraft>): void => onChange({ ...value, ...patch });
  const names: Record<string, string> = inherit === null ? { workspace: "None", own: "Set hours" } : { workspace: "As the workspace", off: "None", own: "Own hours" };
  return (
    <div className="flex flex-col gap-2">
      <Choice label="Quiet hours" names={names as Record<QuietDraft["use"], string>} value={value.use} onChange={(use) => set({ use })} />
      {value.use === "workspace" && inherit !== null && <p className="text-xs text-faint">The workspace's: {inherit}.</p>}
      {value.use === "own" && (
        <div className="grid grid-cols-2 gap-2">
          <Labelled label="From">{(id) => <input id={id} type="time" value={value.start} onChange={(event) => set({ start: event.target.value })} className={`w-full min-w-0 ${FIELD}`} />}</Labelled>
          <Labelled label="To">{(id) => <input id={id} type="time" value={value.end} onChange={(event) => set({ end: event.target.value })} className={`w-full min-w-0 ${FIELD}`} />}</Labelled>
          <div className="col-span-2">
            <ZoneField value={value.timezone} onChange={(timezone) => set({ timezone })} />
          </div>
        </div>
      )}
    </div>
  );
}

export function Retry({ onRetry, children }: { onRetry: () => void; children: ReactNode }): ReactNode {
  return (
    <p role="alert" className="flex flex-wrap items-center gap-2 text-sm text-muted">
      {children}
      <Button size="sm" onClick={onRetry}>Retry</Button>
    </p>
  );
}
