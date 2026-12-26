import { useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, FIELD, Skeleton } from "../../ui/bits";
import { FIELD_LABEL } from "../../ui/kit/Field";
import { toast } from "../../ui/Toast";
import { Retry } from "../automation/Fields";
import { useApp } from "../context";
import { Panel } from "../settings/kit";
import { rightsOf } from "../roles";
import { useLimits } from "./hooks";
import { bytesWords, limitsDraft, limitsInput, type LimitsDraft, type LimitsRead } from "./model";

export function LimitsSection(): ReactNode {
  const read = useLimits(true);
  return (
    <Panel title="Spending limits">
      {read.data !== null ? <Form held={read.data} /> : read.failed !== null ? <Retry onRetry={read.retry}>{read.failed}</Retry> : <Skeleton rows={3} />}
    </Panel>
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

  const field = (key: keyof LimitsDraft, label: string, used: string): ReactNode => (
    <div className="mb-3">
      <label htmlFor={`limit-${key}`} className={FIELD_LABEL}>{label}</label>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
        <input
          id={`limit-${key}`}
          inputMode="decimal"
          value={shown[key]}
          readOnly={!owner}
          placeholder="No limit"
          aria-describedby={`limit-${key}-used`}
          onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
          className={`w-32 ${FIELD}`}
        />
        <span id={`limit-${key}-used`} className="text-xs text-muted tabular-nums">{used}</span>
      </div>
    </div>
  );

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (owner && changed) void save();
      }}
    >
      <p className="mb-3 text-xs text-muted">{owner ? "An empty field is no limit." : "Only an owner changes these. An empty field is no limit."}</p>
      {field("atOnce", "Runs at once", `Running now: ${held.used.atOnce}`)}
      {field("perDay", "Runs in 24 hours", `Started in the last 24 hours: ${held.used.perDay}`)}
      {field("storage", "File storage, GB", `Used: ${bytesWords(held.used.storageBytes)}`)}
      {error !== null && <p role="alert" className="mb-2 text-xs text-danger">{error}</p>}
      {owner && (
        <Button size="sm" type="submit" tone="primary" disabled={!changed}>
          Save limits
        </Button>
      )}
    </form>
  );
}
