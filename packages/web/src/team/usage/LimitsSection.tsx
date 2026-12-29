import { FormGroup, FormRow, Input } from "@reemoat/ui";
import { useRef, useState, type ReactNode } from "react";
import { Skeleton } from "../../ui/bits";
import { Retry } from "../automation/Fields";
import { useApp } from "../context";
import { SettingsGroup, useField, useServer, type Report } from "../settings/kit";
import { rightsOf } from "../roles";
import { useLimits } from "./hooks";
import { bytesWords, limitsDraft, limitsInput, type LimitsDraft, type LimitsRead } from "./model";

export function LimitsSection({ report }: { report: Report }): ReactNode {
  const read = useLimits(true);
  // Every write asks again under a new key; the last answer stays drawn meanwhile.
  const last = useRef(read.data);
  last.current = read.data ?? last.current;
  return (
    <SettingsGroup title="Limits">
      {last.current !== null ? <Fields held={last.current} report={report} /> : read.failed !== null ? <Retry onRetry={read.retry}>{read.failed}</Retry> : <Skeleton rows={3} />}
    </SettingsGroup>
  );
}

function Fields({ held, report }: { held: LimitsRead; report: Report }): ReactNode {
  const { store, state } = useApp();
  const server = useServer();
  const owner = rightsOf(state.workspace?.role).owners;
  // What the last write answered is newer than what was read, until that is read again.
  const [written, setWritten] = useState<LimitsRead | null>(null);
  const read = useRef(held);
  const latest = useRef(held);
  if (read.current !== held) {
    read.current = held;
    latest.current = held;
  }
  const now = written !== null && latest.current === written ? written : held;

  const save = (key: keyof LimitsDraft) => async (typed: string): Promise<string | null> => {
    const input = limitsInput({ ...limitsDraft(latest.current), [key]: typed }, latest.current);
    if ("error" in input) return input.error.replace(/^[^:]+: (.)/, (_, first: string) => first.toUpperCase());
    return server(async () => {
      const answer = await store.client.usage.setLimits(state.workspace!.id, input);
      latest.current = answer;
      setWritten(answer);
      store.limitsMoved();
    });
  };
  const shown = limitsDraft(now);
  const atOnce = useField(shown.atOnce, save("atOnce"), report);
  const perDay = useField(shown.perDay, save("perDay"), report);
  const storage = useField(shown.storage, save("storage"), report);

  const field = (held: ReturnType<typeof useField>, label: string, unit: string, used: string): ReactNode => (
    <FormRow
      {...(held.error !== null && { error: held.error })}
      label={
        <span className="flex flex-col">
          <span>{label}</span>
          <span className="text-2xs text-muted tabular-nums">{used}</span>
        </span>
      }
    >
      <span className="flex items-center gap-1">
        <span className="w-24 [&_input]:text-right"><Input bare label={label} value={held.value} disabled={!owner} placeholder="No limit" onChange={held.change} onBlur={held.leave} /></span>
        {unit !== "" && <span className="text-muted">{unit}</span>}
      </span>
    </FormRow>
  );

  return (
    <FormGroup {...(!owner && { note: "Only an owner changes these." })}>
      {field(atOnce, "Runs at once", "", `Running now: ${now.used.atOnce}`)}
      {field(perDay, "Runs in 24 hours", "", `Started in the last 24 hours: ${now.used.perDay}`)}
      {field(storage, "File storage", "GB", `Used: ${bytesWords(now.used.storageBytes)}`)}
    </FormGroup>
  );
}
