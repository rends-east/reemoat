import { Button as KitButton, Dialog, DialogBody, DialogFoot, DialogHead, Form as KitForm, FormGroup, FormRow, Input, QuietPick, Stack, Text, TextArea } from "@reemoat/ui";
import { Copy, Pencil, Power, RefreshCw, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, DangerButton, FIELD, Icon, IconButton, TwoStep } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { RowActions } from "../../ui/kit/RowActions";
import { useApp } from "../context";
import { wakeWords } from "../inbox";
import { copy, Modal } from "../parts";
import { ScheduleFields } from "./Fields";
import { filterBody, filterDrafts, OP_NAME, type FilterDraft } from "./form";
import type { Autopilot, Trigger } from "./types";
import { blankSchedule, fromCron, ownZone, scheduleWords, toCron } from "./words";

const SOURCE_NAME = { generic: "Any service", github: "GitHub" } as const;

export function Triggers({ autopilot, triggers, writes }: { autopilot: Autopilot; triggers: Trigger[]; writes: boolean }): ReactNode {
  const [form, setForm] = useState<{ kind: "schedule" | "webhook"; old: Trigger | null } | null>(null);
  return (
    <>
      <FormGroup title="Triggers">
        {triggers.length === 0 && <FormRow label={<Text tone="muted" wrap>No triggers: it runs only when somebody presses “Run now”.</Text>} />}
        {triggers.map((trigger) => (
          <One key={trigger.id} autopilot={autopilot} trigger={trigger} writes={writes} onEdit={() => setForm({ kind: trigger.kind, old: trigger })} />
        ))}
        {writes && <FormRow kind="act" label="Add a schedule" onPress={() => setForm({ kind: "schedule", old: null })} />}
        {writes && <FormRow kind="act" label="Add a webhook" onPress={() => setForm({ kind: "webhook", old: null })} />}
      </FormGroup>
      {form !== null && <TriggerForm autopilotId={autopilot.id} kind={form.kind} old={form.old} onClose={() => setForm(null)} />}
    </>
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
    <FormRow
      label={
    <div className="min-w-0 pr-8">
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
      {trigger.kind === "webhook" && <Address autopilot={autopilot} trigger={trigger} writes={writes} />}
    </div>
      }
    >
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
    </FormRow>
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
    <Dialog title={`${old === null ? "New" : "Edit"} ${kind}`} width="md" onClose={onClose}>
      <DialogHead />
      <KitForm onSubmit={() => void save()}>
        <DialogBody>
          <Stack gap="s">
            <FormGroup>
              <FormRow label="Name" field={<TextArea bare verbatim rows={1} label="Name" placeholder="Optional" maxLength={200} value={label} onChange={(next) => setLabel(next.replace(/\s+/g, " "))} />} />
              {kind === "webhook" && (
                <FormRow label="Sender">
                  {old === null ? (
                    <QuietPick label="Sender" value={source} items={(Object.keys(SOURCE_NAME) as (keyof typeof SOURCE_NAME)[]).map((one) => ({ value: one, label: SOURCE_NAME[one] }))} onChange={setSource} look="words" align="right" trigger={<span>{SOURCE_NAME[source]}</span>} />
                  ) : (
                    <span className="text-muted">{SOURCE_NAME[source]}</span>
                  )}
                </FormRow>
              )}
            </FormGroup>
            {kind === "schedule" ? <ScheduleFields value={schedule} timezone={zone} onChange={setSchedule} onZone={setZone} /> : <Filters value={filters} onChange={setFilters} />}
            {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
          </Stack>
        </DialogBody>
        <DialogFoot>
          <KitButton kind="quiet" onClick={onClose}>Cancel</KitButton>
          <KitButton kind="finish" type="submit" busy={busy}>Save</KitButton>
        </DialogFoot>
      </KitForm>
    </Dialog>
  );
}

function Filters({ value, onChange }: { value: FilterDraft[]; onChange: (next: FilterDraft[]) => void }): ReactNode {
  const [open, setOpen] = useState<number | null>(null);
  const change = (at: number, patch: Partial<FilterDraft>): void => onChange(value.map((one, index) => (index === at ? { ...one, ...patch } : one)));
  const rule = open === null ? undefined : value[open];
  return (
    <FormGroup title="Filters" note="With none, every event starts it. With some, an event must match one of them.">
      {value.map((one, at) => (
        <FormRow
          key={at}
          label={one.event === "" ? "New filter" : one.event}
          value={[one.action, one.conditions.length > 0 ? `${one.conditions.length} ${one.conditions.length === 1 ? "condition" : "conditions"}` : ""].filter((word) => word !== "").join(" · ") || undefined}
          onPress={() => setOpen(at)}
        />
      ))}
      <FormRow
        kind="act"
        label="Add a filter"
        onPress={() => {
          onChange([...value, { event: "", action: "", conditions: [] }]);
          setOpen(value.length);
        }}
      />
      {rule !== undefined && open !== null && (
        <Dialog title={rule.event === "" ? "New filter" : rule.event} width="md" onClose={() => setOpen(null)}>
          <DialogHead />
          <DialogBody>
            <Stack gap="s">
              <FormGroup>
                <FormRow label="Event" field={<TextArea bare verbatim autoFocus rows={1} label="Event" placeholder="Required" value={rule.event} onChange={(event) => change(open, { event: event.replace(/\s+/g, "") })} />} />
                <FormRow label="Action" field={<Input bare verbatim label="Action" placeholder="Optional" value={rule.action} onChange={(action) => change(open, { action })} />} />
              </FormGroup>
              {rule.conditions.map((condition, inner) => {
                const set = (patch: Partial<FilterDraft["conditions"][number]>): void => change(open, { conditions: rule.conditions.map((each, index) => (index === inner ? { ...each, ...patch } : each)) });
                return (
                  <FormGroup key={inner} title={`Condition ${inner + 1}`}>
                    <FormRow label="Path" field={<TextArea bare verbatim rows={1} label="Path, such as repository.name" placeholder="repository.name" value={condition.path} onChange={(path) => set({ path: path.replace(/\s+/g, "") })} />} />
                    <FormRow label="Test">
                      <QuietPick label="Test" value={condition.op} items={Object.entries(OP_NAME).map(([op, name]) => ({ value: op, label: name }))} onChange={(op) => set({ op })} look="words" align="right" trigger={<span>{OP_NAME[condition.op]}</span>} />
                    </FormRow>
                    {condition.op !== "exists" && <FormRow label="Values" field={<TextArea bare verbatim label="Values, one a line" placeholder="One a line" value={condition.values} onChange={(values) => set({ values })} />} />}
                    <FormRow kind="act" label="Remove this condition" onPress={() => change(open, { conditions: rule.conditions.filter((_, index) => index !== inner) })} />
                  </FormGroup>
                );
              })}
              <FormGroup>
                <FormRow kind="act" label="Add a condition" onPress={() => change(open, { conditions: [...rule.conditions, { path: "", op: "equals", values: "" }] })} />
                <FormRow kind="act" label="Remove this filter" onPress={() => (onChange(value.filter((_, index) => index !== open)), setOpen(null))} />
              </FormGroup>
            </Stack>
          </DialogBody>
          <DialogFoot>
            <KitButton kind="primary" onClick={() => setOpen(null)}>Done</KitButton>
          </DialogFoot>
        </Dialog>
      )}
    </FormGroup>
  );
}
