import { clockText, FormGroup, FormRow, Input, QuietPick, TimeField, Toggles } from "@reemoat/ui";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button } from "../../ui/bits";
import { useApp } from "../context";
import { wakeWords } from "../inbox";
import { DAY_NAMES, inWords, toCron, WEEK_ORDER, type Schedule } from "./words";
import { namedItems } from "../options";
import { ZonePick } from "../zones";

export function Choice<T extends string>({ label, names, value, onChange }: { label: string; names: Record<T, string>; value: T; onChange: (next: T) => void }): ReactNode {
  return (
    <FormGroup>
      <Row label={label} value={value} items={namedItems(names)} onChange={onChange} />
    </FormGroup>
  );
}


const WAIT_MS = 400;

type Preview = { times: number[] } | { error: string } | null;

function usePreview(cron: string, timezone: string): Preview {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [answer, setAnswer] = useState<Preview>(null);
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
  return answer;
}

const hourItems = (): { value: string; label: string }[] => Array.from({ length: 24 }, (_, hour) => ({ value: String(hour), label: clockText(hour, 0) }));
const DATES = Array.from({ length: 31 }, (_, at) => ({ value: String(at + 1), label: String(at + 1) }));
const DAYS_NAME = { every: "Every day", week: "Days of the week", month: "A day of the month" } as const;
const UNIT_NAME = { minutes: "Minutes", hours: "Hours" } as const;
const MOST = { minutes: 59, hours: 23 } as const;

function Row<T extends string>({ label, value, items, onChange }: { label: string; value: T; items: readonly { value: T; label: string }[]; onChange: (next: T) => void }): ReactNode {
  return (
    <FormRow label={label}>
      <QuietPick label={label} value={value} items={items} onChange={onChange} look="words" align="right" trigger={<span>{items.find((one) => one.value === value)?.label ?? value}</span>} />
    </FormRow>
  );
}

export function ScheduleFields({ value, timezone, onChange, onZone, before, more }: { value: Schedule; timezone: string; onChange: (next: Schedule) => void; onZone: (next: string) => void; before?: ReactNode; more?: ReactNode }): ReactNode {
  const set = (patch: Partial<Schedule>): void => onChange({ ...value, ...patch });
  const cron = toCron(value);
  const preview = usePreview(cron, timezone.trim());
  const interval = value.mode === "interval";
  const own = value.mode === "cron";
  const times = preview !== null && "times" in preview ? preview.times : [];
  const [later, setLater] = useState(false);
  const [advanced, setAdvanced] = useState(own);
  const first = times[0];
  const modes: { value: Schedule["mode"]; label: string }[] = [{ value: "time", label: "At a time" }, { value: "interval", label: "At an interval" }, ...(own ? [{ value: "cron" as const, label: "Own cron line" }] : [])];
  return (
    <FormGroup title="When it runs">
      {before}
      <Row<Schedule["mode"]> label="Runs" value={value.mode} items={modes} onChange={(mode) => set({ mode })} />
      {!own && (
        <>
          {value.mode === "time" && <FormRow label="At"><TimeField label="At" value={value.time} onChange={(time) => set({ time })} /></FormRow>}
          {interval && (
            <FormRow label="Every" field={<Input bare verbatim label="Every" placeholder="How many…" value={value.every === 0 ? "" : String(value.every)} onChange={(next) => set({ every: Math.min(MOST[value.unit], Number(next.replace(/\D/g, ""))) })} onBlur={() => set({ every: Math.max(1, value.every) })} />} />
          )}
          {interval && <Row label="Unit" value={value.unit} items={namedItems(UNIT_NAME)} onChange={(unit) => set({ unit, every: Math.min(MOST[unit], Math.max(1, value.every)) })} />}
          {interval && <Row label="From" value={String(value.from)} items={hourItems()} onChange={(from) => set({ from: Number(from), to: Math.max(Number(from), value.to) })} />}
          {interval && <Row label="To" value={String(value.to)} items={hourItems()} onChange={(to) => set({ to: Number(to), from: Math.min(Number(to), value.from) })} />}
          <Row label="Days" value={value.days} items={namedItems(DAYS_NAME)} onChange={(days) => set({ days })} />
          {value.days === "week" && (
            <FormRow label="On">
              <Toggles
                label="Which days"
                items={WEEK_ORDER.map((day) => ({ value: String(day), label: DAY_NAMES[day]!.slice(0, 1), name: DAY_NAMES[day]! }))}
                on={value.week.map(String)}
                onToggle={(day) => {
                  const next = value.week.includes(Number(day)) ? value.week.filter((one) => one !== Number(day)) : [...value.week, Number(day)];
                  if (next.length > 0) set({ week: next });
                }}
              />
            </FormRow>
          )}
          {value.days === "month" && <Row label="Day of the month" value={String(value.date)} items={DATES} onChange={(date) => set({ date: Number(date) })} />}
        </>
      )}
      <FormRow label="Time zone">
        <ZonePick value={timezone} onChange={onZone} />
      </FormRow>
      {preview !== null && "error" in preview ? (
        <FormRow label="Next run" error={preview.error} />
      ) : preview !== null && first === undefined ? (
        <FormRow label="Next run" value="Never within five years" />
      ) : first === undefined ? (
        <FormRow label="Next run" value="…" />
      ) : (
        <FormRow kind="disclosure" label="Next run" value={`${wakeWords(first)} · ${inWords(first)}`} open={later} onPress={() => setLater(!later)} />
      )}
      {later && times.slice(1, 3).map((time) => <FormRow key={time} nested label={wakeWords(time)} value={inWords(time)} />)}
      <FormRow kind="disclosure" label="Advanced" open={advanced} onPress={() => setAdvanced(!advanced)} />
      {advanced &&
        (own ? (
          <FormRow label="Cron line" field={<Input bare verbatim mono autoFocus label="Cron line" placeholder="0 9 * * 1-5" value={value.cron} onChange={(next) => set({ cron: next })} />} />
        ) : (
          <FormRow label="Cron line" value={cron} onPress={() => set({ mode: "cron", cron })} />
        ))}
      {advanced && more}
    </FormGroup>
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
