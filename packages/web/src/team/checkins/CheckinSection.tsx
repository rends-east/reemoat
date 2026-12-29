import { FormGroup, FormRow } from "@reemoat/ui";
import { currentZone } from "../prefs";
import { Play } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { Button, Dropdown, FIELD, Icon, LINK, Skeleton } from "../../ui/bits";
import { CHECKBOX } from "../../ui/kit/Field";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { wakeWords } from "../inbox";
import { Section } from "../people/TeamPage";
import { Field } from "../projects/fields";
import { href } from "../route";
import type { Project } from "../types";
import { checkinRefusal, EVERY_NAME, NOT_YOURS, outcomeWords, pausedWords, skipped } from "./model";
import type { CheckinPatch, CheckinView } from "./types";

export function CheckinSection({ project, onPickLead }: { project: Project; onPickLead: (() => void) | null }): ReactNode {
  return (
    <Section title="Check-ins" note="The lead looks at the project on a schedule and writes in a chat only when something needs a person.">
      {project.leadType === "agent" && project.leadId !== null ? (
        <Schedule key={project.id} projectId={project.id} />
      ) : (
        <FormGroup>
          <FormRow label={<span className="text-muted">Check-ins need an agent as the project's lead.</span>} />
          {onPickLead !== null && <FormRow kind="act" label="Choose a lead agent" onPress={onPickLead} />}
        </FormGroup>
      )}
    </Section>
  );
}

function Schedule({ projectId }: { projectId: string }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [view, setView] = useState<CheckinView | "forbidden" | "failed" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    let live = true;
    store.client.checkins.read(w, projectId).then(
      (read) => live && setView(read),
      (cause) => {
        if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
        else if (live) setView(ApiError.isApiError(cause) && cause.status === 403 ? "forbidden" : "failed");
      },
    );
    return () => {
      live = false;
    };
  }, [store, w, projectId, turn, state.checkinTick]);

  if (view === null) return <Skeleton rows={3} />;
  if (view === "forbidden") return <FormGroup><FormRow label={<span className="text-muted">{NOT_YOURS}</span>} /></FormGroup>;
  if (view === "failed") return <FormGroup><FormRow label={<span className="text-muted">The check-ins did not load.</span>} /><FormRow kind="act" label="Retry" onPress={() => setTurn(turn + 1)} /></FormGroup>;
  const { checkin } = view;

  const act = async (work: () => Promise<CheckinView>): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      setView(await work());
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(checkinRefusal(cause));
    }
    setBusy(false);
  };
  const change = (patch: CheckinPatch): Promise<void> => act(() => store.client.checkins.change(w, projectId, patch));
  const now = async (): Promise<void> => {
    await act(async () => {
      const read = await store.client.checkins.run(w, projectId);
      toast("ok", "Checking in");
      return read;
    });
  };

  return (
    <div className="rounded-lg bg-surface p-3">
      <Field name="Check-ins">
        <label className="flex min-h-9 items-center gap-2">
          <input type="checkbox" className={CHECKBOX} checked={checkin.enabled} disabled={busy} onChange={(event) => void change({ enabled: event.target.checked })} />
          <span>{checkin.enabled ? "On" : "Off"}</span>
        </label>
      </Field>
      {checkin.state === "paused" && (
        <div role="status" className="my-1 flex flex-wrap items-center gap-2 rounded-md bg-raised px-3 py-2">
          <span className="min-w-0 flex-1 basis-48 text-xs">{pausedWords(checkin.pauseReason)}</span>
          <Button size="sm" disabled={busy} onClick={() => void change({ enabled: true })}>Resume</Button>
        </div>
      )}
      <Field name="How often">
        <Dropdown
          title="How often"
          items={Object.entries(EVERY_NAME).map(([value, label]) => ({ value, label }))}
          value={String(checkin.seconds)}
          disabled={busy}
          onChange={(value) => void change({ seconds: Number(value) })}
          trigger={<span className="truncate">{EVERY_NAME[checkin.seconds]}</span>}
        />
      </Field>
      {checkin.seconds === 86_400 && (
        <Field name="At">
          <Hour key={checkin.daily?.time ?? ""} daily={checkin.daily} onChange={(daily) => void change({ daily })} />
        </Field>
      )}
      <Field name="Chat">
        {checkin.chatId === null ? (
          <span className="text-muted">A new chat with the lead, once turned on</span>
        ) : (
          <a href={href.chat(checkin.chatId)} className={`tap inline-flex ${LINK}`}>Open the chat</a>
        )}
      </Field>
      <Field name="Last">
        <span className="flex flex-col py-0.5">
          {checkin.lastAt !== null && !skipped(checkin.lastOutcome) && <span className="tabular-nums">{wakeWords(checkin.lastAt)}</span>}
          <span role="status" className="text-xs text-muted wrap-anywhere">{outcomeWords(view)}</span>
          {view.status === "reported" && view.summary !== undefined && <span className="mt-0.5 line-clamp-3 text-xs text-faint wrap-anywhere">{view.summary}</span>}
        </span>
      </Field>
      <Field name="Next">
        {checkin.nextAt === null ? <span className="text-muted">Not planned</span> : <span className="tabular-nums">{wakeWords(checkin.nextAt)}</span>}
      </Field>
      {checkin.chatId !== null && (
        <Button className="mt-2" size="sm" disabled={busy || view.status === "running"} onClick={() => void now()}>
          <Icon as={Play} size={13} />
          Check in now
        </Button>
      )}
      {error !== null && <p role="alert" className="mt-2 text-xs text-danger">{error}</p>}
    </div>
  );
}

function Hour({ daily, onChange }: { daily: CheckinView["checkin"]["daily"]; onChange: (next: NonNullable<CheckinView["checkin"]["daily"]>) => void }): ReactNode {
  const [time, setTime] = useState(daily?.time ?? "");
  const timezone = daily?.timezone ?? currentZone();
  return (
    <span className="flex flex-wrap items-center gap-2">
      <input
        type="time"
        aria-label="Time of day"
        value={time}
        onChange={(event) => setTime(event.target.value)}
        onBlur={() => time !== "" && time !== daily?.time && onChange({ time, timezone })}
        className={`${FIELD} min-w-0`}
      />
      <span className="text-xs text-faint">{daily === null ? "Any hour until one is set" : timezone}</span>
    </span>
  );
}
