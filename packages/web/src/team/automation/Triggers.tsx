import { Copy, Pencil, Plus, Power, RefreshCw, Trash2, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, DangerButton, FIELD, Icon, IconButton, TwoStep } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { RowActions } from "../../ui/kit/RowActions";
import { useApp } from "../context";
import { wakeWords } from "../inbox";
import { copy, Modal } from "../parts";
import { AREA, Choice, Labelled, Pick, ScheduleFields } from "./Fields";
import { filterBody, filterDrafts, OP_NAME, type FilterDraft } from "./form";
import type { Autopilot, Trigger } from "./types";
import { blankSchedule, fromCron, ownZone, scheduleWords, toCron } from "./words";

const SOURCE_NAME = { generic: "Any service", github: "GitHub" } as const;

export function Triggers({ autopilot, triggers, writes }: { autopilot: Autopilot; triggers: Trigger[]; writes: boolean }): ReactNode {
  const [form, setForm] = useState<{ kind: "schedule" | "webhook"; old: Trigger | null } | null>(null);
  return (
    <div className="flex flex-col">
      {triggers.length === 0 && <p className="text-sm text-muted">No triggers: it runs only when somebody presses “Run now”.</p>}
      {triggers.map((trigger) => (
        <One key={trigger.id} autopilot={autopilot} trigger={trigger} writes={writes} onEdit={() => setForm({ kind: trigger.kind, old: trigger })} />
      ))}
      {writes && (
        <div className="mt-1 flex flex-wrap gap-1">
          <Button size="sm" tone="ghost" onClick={() => setForm({ kind: "schedule", old: null })}>
            <Icon as={Plus} size={13} />
            Schedule
          </Button>
          <Button size="sm" tone="ghost" onClick={() => setForm({ kind: "webhook", old: null })}>
            <Icon as={Plus} size={13} />
            Webhook
          </Button>
        </div>
      )}
      {form !== null && <TriggerForm autopilotId={autopilot.id} kind={form.kind} old={form.old} onClose={() => setForm(null)} />}
    </div>
  );
}

function One({ autopilot, trigger, writes, onEdit }: { autopilot: Autopilot; trigger: Trigger; writes: boolean; onEdit: () => void }): ReactNode {
  const { store } = useApp();
  const [deleting, setDeleting] = useState(false);
  const name = trigger.label || (trigger.kind === "schedule" ? "Schedule" : "Webhook");
  const act = (work: (w: string) => Promise<unknown>): Promise<void> =>
    store.act(work).then((done) => {
      if (done) void store.automation.open(autopilot.id);
    });
  return (
    <div className="group/row relative border-b border-edge py-3 pr-10 last:border-b-0">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">
          {name}
          {!trigger.enabled && <span className="ml-2 text-xs font-normal text-muted">Off</span>}
        </p>
        <p className="text-xs text-muted wrap-anywhere">
          {trigger.kind === "schedule"
            ? scheduleWords(trigger.cron ?? "", trigger.timezone)
            : `${SOURCE_NAME[trigger.source ?? "generic"]} · ${trigger.filters === null ? "every event" : `${trigger.filters.length} ${trigger.filters.length === 1 ? "filter" : "filters"}`}`}
        </p>
        {trigger.kind === "schedule" && trigger.enabled && autopilot.status === "active" && (
          <p className="text-2xs text-faint">{trigger.nextRunAt === null ? "No time within five years" : `Next ${wakeWords(trigger.nextRunAt)}`}</p>
        )}
      </div>
      {writes && (
        <>
          <RowActions
            label={`Actions for ${name}`}
            className="top-5"
            items={[
              { kind: "act", label: "Edit", icon: Pencil, onPick: onEdit },
              { kind: "act", label: trigger.enabled ? "Turn off" : "Turn on", icon: Power, onPick: () => void act((w) => store.client.automation.patchTrigger(w, autopilot.id, trigger.id, { enabled: !trigger.enabled })) },
              { kind: "line" },
              { kind: "act", label: "Delete…", icon: Trash2, danger: true, onPick: () => setDeleting(true) },
            ]}
          />
          {deleting && (
            <Modal
              title={`Delete ${name}?`}
              onClose={() => setDeleting(false)}
              footer={
                <>
                  <Button size="sm" onClick={() => setDeleting(false)}>Cancel</Button>
                  <DangerButton
                    size="sm"
                    icon={Trash2}
                    onClick={() => {
                      setDeleting(false);
                      void act((w) => store.client.automation.deleteTrigger(w, autopilot.id, trigger.id));
                    }}
                  >
                    Delete
                  </DangerButton>
                </>
              }
            >
              <p className="text-sm">{trigger.kind === "webhook" ? "Its address stops working and its deliveries go." : "This schedule fires no more."}</p>
            </Modal>
          )}
        </>
      )}
      {trigger.kind === "webhook" && <Address autopilot={autopilot} trigger={trigger} writes={writes} />}
    </div>
  );
}

function Address({ autopilot, trigger, writes }: { autopilot: Autopilot; trigger: Trigger; writes: boolean }): ReactNode {
  const { store } = useApp();
  const [renewing, setRenewing] = useState(false);
  const [secret, setSecret] = useState("");
  const address = trigger.path === null ? null : `${window.location.origin}${trigger.path}`;
  const act = (work: (w: string) => Promise<unknown>): Promise<void> =>
    store.act(work).then((done) => {
      if (!done) return;
      setSecret("");
      void store.automation.open(autopilot.id);
    });
  const signed = trigger.signed ? `Signed requests only; the secret ends in ${trigger.secretLast4}.` : "No secret: whoever has the address can call it.";
  if (address === null || !writes) return <p className="mt-2 text-xs text-faint">{signed} The address is shown to who may change the autopilot.</p>;
  return (
    <div className="mt-2 flex flex-col gap-2">
      <div className="flex gap-1">
        <input {...VERBATIM_FIELD} readOnly value={address} aria-label="Webhook address" onFocus={(event) => event.target.select()} className={`min-w-0 flex-1 font-mono ${FIELD}`} />
        <IconButton icon={Copy} label="Copy the address" size="nav" onClick={() => copy(address, "Address")} />
      </div>
      <TwoStep
        armed={renewing}
        onArm={setRenewing}
        question="The old address stops working at once."
        act={{ label: "New address", danger: true, icon: RefreshCw }}
        onAct={() => act((w) => store.client.automation.rotateKey(w, autopilot.id, trigger.id))}
        rest={
          <Button size="sm" tone="ghost" onClick={() => setRenewing(true)}>
            <Icon as={RefreshCw} size={13} />
            New address
          </Button>
        }
      />
      <p className="text-xs text-faint">{signed} The sender signs the body with HMAC SHA-256 in X-Hub-Signature-256.</p>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void act((w) => store.client.automation.setSecret(w, autopilot.id, trigger.id, secret));
        }}
      >
        <input
          {...VERBATIM_FIELD}
          type="password"
          autoComplete="new-password"
          value={secret}
          maxLength={256}
          onChange={(event) => setSecret(event.target.value)}
          aria-label="Secret"
          placeholder={trigger.signed ? "New secret, 16 or more" : "Secret, 16 or more"}
          className={`min-w-0 flex-1 basis-40 ${FIELD}`}
        />
        <Button type="submit" size="sm" disabled={secret.length < 16}>Set secret</Button>
        {trigger.signed && <Button size="sm" tone="ghost" onClick={() => void act((w) => store.client.automation.setSecret(w, autopilot.id, trigger.id, ""))}>Remove secret</Button>}
      </form>
    </div>
  );
}

function TriggerForm({ autopilotId, kind, old, onClose }: { autopilotId: string; kind: "schedule" | "webhook"; old: Trigger | null; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const [label, setLabel] = useState(old?.label ?? "");
  const [schedule, setSchedule] = useState(() => (old?.cron == null ? blankSchedule() : fromCron(old.cron)));
  const [zone, setZone] = useState(() => old?.timezone ?? ownZone());
  const [source, setSource] = useState<"generic" | "github">(old?.source ?? "generic");
  const [filters, setFilters] = useState(() => filterDrafts(old?.filters ?? null));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined) return;
    const rules = kind === "webhook" ? filterBody(filters) : [];
    if (typeof rules === "string") return setError(rules);
    const body = {
      label: label.trim(),
      ...(kind === "schedule" ? { cron: toCron(schedule), timezone: zone.trim() } : { filters: rules }),
      ...(old === null && { kind, ...(kind === "webhook" && { source }) }),
    };
    setBusy(true);
    setError(null);
    try {
      if (old === null) await store.client.automation.createTrigger(w, autopilotId, body);
      else await store.client.automation.patchTrigger(w, autopilotId, old.id, body);
      void store.automation.open(autopilotId);
      void store.automation.load();
      onClose();
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(errorText(cause));
    }
  };

  return (
    <Modal
      title={`${old === null ? "New" : "Edit"} ${kind}`}
      onClose={onClose}
      footer={
        <>
          <Button size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" tone="primary" disabled={busy} onClick={() => void save()}>Save</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Labelled label="Name" hint="Optional.">
          {(id) => <input id={id} maxLength={200} value={label} onChange={(event) => setLabel(event.target.value)} className={`w-full min-w-0 ${FIELD}`} />}
        </Labelled>
        {kind === "schedule" ? (
          <ScheduleFields value={schedule} timezone={zone} onChange={setSchedule} onZone={setZone} />
        ) : (
          <>
            {old === null ? <Choice label="Sender" names={SOURCE_NAME} value={source} onChange={setSource} /> : <p className="text-xs text-muted">Sender: {SOURCE_NAME[source]}</p>}
            <Filters value={filters} onChange={setFilters} />
          </>
        )}
        {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
      </div>
    </Modal>
  );
}

function Filters({ value, onChange }: { value: FilterDraft[]; onChange: (next: FilterDraft[]) => void }): ReactNode {
  const change = (at: number, patch: Partial<FilterDraft>): void => onChange(value.map((one, index) => (index === at ? { ...one, ...patch } : one)));
  const input = (label: string, text: string, set: (next: string) => void): ReactNode => (
    <input {...VERBATIM_FIELD} value={text} onChange={(event) => set(event.target.value)} aria-label={label} placeholder={label} className={`min-w-0 flex-1 basis-32 ${FIELD}`} />
  );
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="text-xs font-medium">Filters</legend>
      <p className="text-xs text-faint">With none, every event starts it. With some, an event must match one of them.</p>
      {value.map((rule, at) => (
        <div key={at} className="flex flex-col gap-2 rounded-lg border border-edge p-2">
          <div className="flex flex-wrap items-center gap-2">
            {input("Event", rule.event, (event) => change(at, { event }))}
            {input("Action (optional)", rule.action, (action) => change(at, { action }))}
            <IconButton icon={X} label="Remove this filter" size="sm" onClick={() => onChange(value.filter((_, index) => index !== at))} />
          </div>
          {rule.conditions.map((condition, inner) => {
            const set = (patch: Partial<FilterDraft["conditions"][number]>): void => change(at, { conditions: rule.conditions.map((one, index) => (index === inner ? { ...one, ...patch } : one)) });
            return (
              <div key={inner} className="flex flex-col gap-1 border-l border-edge pl-2">
                <div className="flex flex-wrap items-end gap-2">
                  {input("Path, such as repository.name", condition.path, (path) => set({ path }))}
                  <Pick label="Test" items={Object.entries(OP_NAME).map(([op, name]) => ({ value: op, label: name }))} value={condition.op} onChange={(op) => set({ op })} />
                  <IconButton icon={Trash2} label="Remove this condition" size="sm" onClick={() => change(at, { conditions: rule.conditions.filter((_, index) => index !== inner) })} />
                </div>
                {condition.op !== "exists" && (
                  <textarea {...VERBATIM_FIELD} rows={1} value={condition.values} onChange={(event) => set({ values: event.target.value })} aria-label="Values, one a line" placeholder="Values, one a line" className={AREA} />
                )}
              </div>
            );
          })}
          <Button size="sm" tone="ghost" className="self-start" onClick={() => change(at, { conditions: [...rule.conditions, { path: "", op: "equals", values: "" }] })}>Add a condition</Button>
        </div>
      ))}
      <Button size="sm" className="self-start" onClick={() => onChange([...value, { event: "", action: "", conditions: [] }])}>
        <Icon as={Plus} size={13} />
        Add a filter
      </Button>
    </fieldset>
  );
}
