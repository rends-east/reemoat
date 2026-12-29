import { FormGroup, FormRow, Input, QuietPick, Segments, Stack, Text, TimeField, Toggles } from "@reemoat/ui";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button } from "../../ui/bits";
import { useApp } from "../context";
import { wakeWords } from "../inbox";
import { DAY_NAMES, inWords, scheduleWords, toCron, WEEK_ORDER, type Schedule } from "./words";

export function Choice<T extends string>({ label, names, value, onChange }: { label: string; names: Record<T, string>; value: T; onChange: (next: T) => void }): ReactNode {
  return (
    <Segments<T> label={label} items={(Object.keys(names) as T[]).map((one) => ({ value: one, label: names[one] }))} value={value} onChange={onChange} />
  );
}

export const ZONES: readonly string[] = ["UTC", ...Intl.supportedValuesOf("timeZone").filter((one) => one !== "UTC")];

const WAIT_MS = 400;

type Preview = { times: number[] } | { error: string } | null;

/** The server's next times for a line, asked a moment after the last key. */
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

const two = (value: number): string => String(value).padStart(2, "0");
const HOURS = Array.from({ length: 24 }, (_, hour) => ({ value: String(hour), label: `${two(hour)}:00` }));
const DATES = Array.from({ length: 31 }, (_, at) => ({ value: String(at + 1), label: String(at + 1) }));
const DAYS_NAME = { every: "Every day", week: "Days of the week", month: "A day of the month" } as const;
const UNIT_NAME = { minutes: "Minutes", hours: "Hours" } as const;
const MOST = { minutes: 59, hours: 23 } as const;

function Row<T extends string>({ label, value, items, onChange, search = false }: { label: string; value: T; items: readonly { value: T; label: string }[]; onChange: (next: T) => void; search?: boolean }): ReactNode {
  return (
    <FormRow label={label}>
      <QuietPick label={label} search={search} value={value} items={items} onChange={onChange} look="words" align="right" trigger={<span>{items.find((one) => one.value === value)?.label ?? value}</span>} />
    </FormRow>
  );
}

const named = <T extends string>(names: Record<T, string>): { value: T; label: string }[] => (Object.keys(names) as T[]).map((value) => ({ value, label: names[value] }));

export function ScheduleFields({ value, timezone, onChange, onZone }: { value: Schedule; timezone: string; onChange: (next: Schedule) => void; onZone: (next: string) => void }): ReactNode {
  const set = (patch: Partial<Schedule>): void => onChange({ ...value, ...patch });
  const cron = toCron(value);
  const preview = usePreview(cron, timezone.trim());
  const interval = value.mode === "interval";
  const times = preview !== null && "times" in preview ? preview.times : [];
  return (
    <Stack gap="s">
      <Segments<Schedule["mode"]>
        label="Runs"
        fill
        items={[{ value: "time", label: "At a time" }, { value: "interval", label: "At an interval" }]}
        value={value.mode}
        onChange={(mode) => set({ mode })}
      />
      {value.mode !== "cron" && (
        <FormGroup>
          {value.mode === "time" && <FormRow label="At"><TimeField label="At" value={value.time} onChange={(time) => set({ time })} /></FormRow>}
          {interval && (
            <FormRow label="Every" field={<Input bare verbatim label="Every" value={value.every === 0 ? "" : String(value.every)} onChange={(next) => set({ every: Math.min(MOST[value.unit], Number(next.replace(/\D/g, ""))) })} onBlur={() => set({ every: Math.max(1, value.every) })} />} />
          )}
          {interval && <Row label="Unit" value={value.unit} items={named(UNIT_NAME)} onChange={(unit) => set({ unit, every: Math.min(MOST[unit], Math.max(1, value.every)) })} />}
          {interval && <Row label="From" value={String(value.from)} items={HOURS} onChange={(from) => set({ from: Number(from), to: Math.max(Number(from), value.to) })} />}
          {interval && <Row label="To" value={String(value.to)} items={HOURS} onChange={(to) => set({ to: Number(to), from: Math.min(Number(to), value.from) })} />}
          <Row label="Days" value={value.days} items={named(DAYS_NAME)} onChange={(days) => set({ days })} />
          {value.days === "week" && (
            <FormRow
              label="Which days"
              whole
              field={
                <Toggles
                  label="Which days"
                  items={WEEK_ORDER.map((day) => ({ value: String(day), label: DAY_NAMES[day]!.slice(0, 3), name: DAY_NAMES[day]! }))}
                  on={value.week.map(String)}
                  // The last day stays: a week with none would read as every day.
                  onToggle={(day) => {
                    const next = value.week.includes(Number(day)) ? value.week.filter((one) => one !== Number(day)) : [...value.week, Number(day)];
                    if (next.length > 0) set({ week: next });
                  }}
                />
              }
            />
          )}
          {value.days === "month" && <Row label="Day of the month" value={String(value.date)} items={DATES} onChange={(date) => set({ date: Number(date) })} />}
        </FormGroup>
      )}
      <FormGroup>
        <Row label="Time zone" search value={timezone} items={ZONES.map((one) => ({ value: one, label: one }))} onChange={onZone} />
        <FormRow label={<Text weight={600}>{value.mode === "cron" ? "Own cron line" : scheduleWords(cron, timezone, timezone)}</Text>} />
        {value.mode === "cron" ? (
          <FormRow label="Cron line" field={<Input bare verbatim mono autoFocus label="Cron line" value={value.cron} onChange={(next) => set({ cron: next })} />} />
        ) : (
          <FormRow label="Cron line" value={cron} onPress={() => set({ mode: "cron", cron })} />
        )}
      </FormGroup>
      <FormGroup title="Next runs">
        {preview !== null && "error" in preview ? (
          <FormRow label={<Text tone="danger" wrap>{preview.error}</Text>} />
        ) : preview !== null && times.length === 0 ? (
          <FormRow label={<Text tone="muted">It never comes within five years.</Text>} />
        ) : (
          // Three rows from the start, so nothing moves when the answer comes.
          [0, 1, 2].map((at) => <FormRow key={at} label={times[at] === undefined ? <Text tone="faint">…</Text> : wakeWords(times[at]!)} {...(times[at] !== undefined && { value: inWords(times[at]!) })} />)
        )}
      </FormGroup>
    </Stack>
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
