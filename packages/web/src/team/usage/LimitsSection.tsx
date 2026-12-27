import { Button as KitButton, Foot, Form as KitForm, FormGroup, FormRow, Input } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Skeleton } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import { Retry } from "../automation/Fields";
import { useApp } from "../context";
import { SettingsGroup } from "../settings/kit";
import { rightsOf } from "../roles";
import { useLimits } from "./hooks";
import { bytesWords, limitsDraft, limitsInput, type LimitsDraft, type LimitsRead } from "./model";

export function LimitsSection(): ReactNode {
  const read = useLimits(true);
  return (
    <SettingsGroup title="Spending limits">
      {read.data !== null ? <Form held={read.data} /> : read.failed !== null ? <Retry onRetry={read.retry}>{read.failed}</Retry> : <Skeleton rows={3} />}
    </SettingsGroup>
  );
}

function Form({ held }: { held: LimitsRead }): ReactNode {
  const { store, state } = useApp();
  const owner = rightsOf(state.workspace?.role).owners;
  const [draft, setDraft] = useState<Partial<LimitsDraft>>({});
  const [error, setError] = useState<string | null>(null);
  const shown = { ...limitsDraft(held), ...draft };
  const changed = Object.entries(draft).some(([key, value]) => value !== limitsDraft(held)[key as keyof LimitsDraft]);

  const save = async (): Promise<void> => {
    const input = limitsInput(shown, held);
    if ("error" in input) return setError(input.error);
    setError(null);
    try {
      await store.client.usage.setLimits(state.workspace!.id, input);
      setDraft({});
      store.limitsMoved();
      toast("ok", "Saved");
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(errorText(cause));
    }
  };

  const field = (key: keyof LimitsDraft, label: string, unit: string, used: string): ReactNode => (
    <FormRow
      label={
        <span className="flex flex-col">
          <span>{label}</span>
          <span className="text-2xs text-muted tabular-nums">{used}</span>
        </span>
      }
    >
      <span className="flex items-center gap-1">
        <span className="w-24 [&_input]:text-right"><Input bare label={label} value={shown[key]} disabled={!owner} placeholder="No limit" onChange={(next) => setDraft({ ...draft, [key]: next })} /></span>
        {unit !== "" && <span className="text-muted">{unit}</span>}
      </span>
    </FormRow>
  );

  return (
    <KitForm onSubmit={() => { if (owner && changed) void save(); }}>
      <FormGroup note={owner ? "An empty field is no limit." : "Only an owner changes these. An empty field is no limit."}>
        {field("atOnce", "Runs at once", "", `Running now: ${held.used.atOnce}`)}
        {field("perDay", "Runs in 24 hours", "", `Started in the last 24 hours: ${held.used.perDay}`)}
        {field("storage", "File storage", "GB", `Used: ${bytesWords(held.used.storageBytes)}`)}
      </FormGroup>
      {error !== null && <p role="alert" className="mt-2 text-xs text-danger">{error}</p>}
      {owner && (
        <Foot>
          <KitButton wide kind="finish" type="submit" disabled={!changed}>Save limits</KitButton>
        </Foot>
      )}
    </KitForm>
  );
}
