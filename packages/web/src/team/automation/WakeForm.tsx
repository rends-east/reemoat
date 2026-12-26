import { useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, Dropdown, FIELD } from "../../ui/bits";
import { VERBATIM_FIELD } from "../../ui/composing";
import { CHECKBOX, FIELD_LABEL } from "../../ui/kit/Field";
import { agentItems, AssigneeLabel } from "../board/Assign";
import { useApp } from "../context";
import { ago, Modal, useStatuses } from "../parts";
import { liveStatuses, statusName } from "../statuses";
import type { Task } from "../types";
import { AREA, Choice, Labelled, Pick, ScheduleFields } from "./Fields";
import { HOW_NAME, wakeBody, wakeDraft, type Unit, type WakeDraft } from "./form";
import type { Wakeup } from "./types";
import { EVENT_NAME } from "./words";

const UNIT_NAME: Record<Unit, string> = { minutes: "Minutes", hours: "Hours", days: "Days" };
const FIELD_NAME = { status: "Status is", agent: "Assigned to", label: "Has label", children: "Subtasks done", task: "Another task", pr: "Pull requests" } as const;
const PR_NAME = { checks_finished: "Checks finished", merged: "Merged", conflicts: "Has conflicts" } as const;
const IS_NAME = { done: "is done", ended: "is done or cancelled", in_review: "is in review", blocked: "is blocked" } as const;
const AFTER_NAME = { end: "Stop silently", wake: "Wake once to say so" } as const;
const units = Object.entries(UNIT_NAME).map(([value, label]) => ({ value, label }));

export function WakeForm({ task, old, onClose }: { task: Task; old: Wakeup | null; onClose: () => void }): ReactNode {
  const statuses = useStatuses();
  const { store, state } = useApp();
  const [draft, setDraft] = useState<WakeDraft>(() => wakeDraft(old, task.agentId ?? "", Date.now()));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<WakeDraft>): void => setDraft((held) => ({ ...held, ...patch }));
  const agents = agentItems(state.agents.filter((one) => !one.archived), false).slice(1);
  const waits = draft.how === "event" || draft.how === "condition";
  const repeats = draft.how === "every" || draft.how === "cron" || (waits && draft.repeat);

  const save = async (): Promise<void> => {
    const w = state.workspace?.id;
    if (w === undefined || busy) return;
    const body = wakeBody(draft, old);
    if (typeof body === "string") return setError(body);
    setBusy(true);
    setError(null);
    try {
      if (old === null) await store.client.automation.createWakeup(w, task.id, body);
      else await store.client.automation.replaceWakeup(w, old.id, body);
      void store.automation.loadWakeups(task.id);
      onClose();
    } catch (cause) {
      setBusy(false);
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(errorText(cause));
    }
  };

  const span = (label: string, amount: string, unit: Unit, onAmount: (next: string) => void, onUnit: (next: Unit) => void): ReactNode => (
    <div className="grid grid-cols-2 gap-2">
      <Labelled label={label}>{(id) => <input id={id} type="number" min={1} value={amount} onChange={(event) => onAmount(event.target.value)} className={`w-full min-w-0 ${FIELD}`} />}</Labelled>
      <Pick label="Unit" items={units} value={unit} onChange={(next) => onUnit(next as Unit)} />
    </div>
  );

  return (
    <Modal
      title={old === null ? "New wake-up" : "Edit wake-up"}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone="primary" disabled={busy} onClick={() => void save()}>Save</Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {old !== null && <p className="text-xs text-muted">Saving starts it afresh: its count goes back to zero and a run still waiting is stopped.</p>}
        <div className="flex min-w-0 flex-col gap-1">
          <span className={FIELD_LABEL}>Wake</span>
          <Dropdown title="Agent" items={agents} value={draft.agentId} onChange={(agentId) => set({ agentId })} trigger={<AssigneeLabel agent={state.agents.find((one) => one.id === draft.agentId)} person={null} />} />
        </div>
        <Labelled label="To do">
          {(id) => <textarea {...VERBATIM_FIELD} id={id} rows={3} value={draft.instruction} onChange={(event) => set({ instruction: event.target.value })} className={`min-h-20 ${AREA}`} />}
        </Labelled>
        <Choice label="When" names={HOW_NAME} value={draft.how} onChange={(how) => set({ how })} />
        {(draft.how === "in" || draft.how === "every") && span(draft.how === "in" ? "In" : "Every", draft.amount, draft.unit, (amount) => set({ amount }), (unit) => set({ unit }))}
        {draft.how === "at" && (
          <Labelled label="Time">{(id) => <input id={id} type="datetime-local" value={draft.at} onChange={(event) => set({ at: event.target.value })} className={`w-full min-w-0 ${FIELD}`} />}</Labelled>
        )}
        {draft.how === "cron" && <ScheduleFields value={draft.schedule} timezone={draft.timezone} onChange={(schedule) => set({ schedule })} onZone={(timezone) => set({ timezone })} />}
        {draft.how === "event" && (
          <>
            <fieldset className="grid min-w-0 sm:grid-cols-2">
              <legend className={FIELD_LABEL}>Any of</legend>
              {Object.entries(EVENT_NAME).map(([event, name]) => (
                <label key={event} className="flex min-h-9 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className={CHECKBOX}
                    checked={draft.events.includes(event)}
                    onChange={(change) => set({ events: change.target.checked ? [...draft.events, event] : draft.events.filter((one) => one !== event) })}
                  />
                  <span className="min-w-0">{name}</span>
                </label>
              ))}
            </fieldset>
            <Pick
              label="Done by"
              items={[
                { value: "", label: "Anyone" },
                ...state.members.map((one) => ({ value: `actor:${one.userId}`, label: one.name })),
                ...state.agents.map((one) => ({ value: one.id, label: one.name })),
                ...(state.runs.get(task.id) ?? []).map((run) => ({ value: `run:${run.id}`, label: `The run of ${state.agents.find((one) => one.id === run.agentId)?.name ?? "an agent"}, ${ago(run.queuedAt)}` })),
              ]}
              value={draft.by}
              onChange={(by) => set({ by })}
            />
          </>
        )}
        {draft.how === "condition" && (
          <div className="grid gap-2 sm:grid-cols-2">
            <Pick
              label="Condition"
              items={Object.entries(FIELD_NAME).map(([value, label]) => ({ value, label }))}
              value={draft.field}
              onChange={(field) => set({ field: field as WakeDraft["field"], equals: field === "status" ? "in_review" : field === "pr" ? "checks_finished" : "" })}
            />
            {draft.field === "status" && <Pick label="Status" items={[...liveStatuses(statuses).map((one) => ({ value: one.key, label: one.name })), ...(liveStatuses(statuses).some((one) => one.key === draft.equals) ? [] : [{ value: draft.equals, label: statusName(statuses, draft.equals) }])]} value={draft.equals} onChange={(equals) => set({ equals })} />}
            {draft.field === "pr" && <Pick label="Any linked one" items={Object.entries(PR_NAME).map(([value, label]) => ({ value, label }))} value={draft.equals} onChange={(equals) => set({ equals })} />}
            {draft.field === "agent" && <Pick label="Agent" items={state.agents.map((one) => ({ value: one.id, label: one.name }))} value={draft.equals} onChange={(equals) => set({ equals })} />}
            {draft.field === "label" && <Pick label="Label" items={state.labels.map((one) => ({ value: one.id, label: one.name }))} value={draft.equals} onChange={(equals) => set({ equals })} />}
            {draft.field === "children" && (
              <Labelled label="Up to stage" hint="Empty for all of them.">
                {(id) => <input id={id} type="number" min={1} value={draft.stage} onChange={(event) => set({ stage: event.target.value })} className={`w-full min-w-0 ${FIELD}`} />}
              </Labelled>
            )}
            {draft.field === "task" && (
              <>
                <Pick label="Task" items={state.tasks.filter((one) => one.id !== task.id).map((one) => ({ value: one.id, label: `${one.key} ${one.title}` }))} value={draft.task} onChange={(one) => set({ task: one })} />
                <Pick label="Until it" items={Object.entries(IS_NAME).map(([value, label]) => ({ value, label }))} value={draft.is} onChange={(is) => set({ is: is as WakeDraft["is"] })} />
              </>
            )}
          </div>
        )}
        {waits && (
          <label className="flex min-h-9 items-center gap-2 text-sm">
            <input type="checkbox" className={CHECKBOX} checked={draft.repeat} onChange={(event) => set({ repeat: event.target.checked })} />
            <span>Every time, not just once</span>
          </label>
        )}
        {draft.how !== "in" && draft.how !== "at" && (
          <>
            <Pick
              label="Deadline"
              items={[...(draft.how === "every" || draft.how === "cron" ? [] : [{ value: "none", label: "None" }]), ...(old?.deadline != null && old.deadline > Date.now() ? [{ value: "keep", label: "As it was set" }] : []), { value: "after", label: "Give up after…" }]}
              value={draft.deadline}
              onChange={(deadline) => set({ deadline: deadline as WakeDraft["deadline"] })}
            />
            {draft.deadline === "after" && span("After", draft.giveUp, draft.giveUpUnit, (giveUp) => set({ giveUp }), (giveUpUnit) => set({ giveUpUnit }))}
            {draft.deadline !== "none" && <Choice label="At the deadline" names={AFTER_NAME} value={draft.onDeadline} onChange={(onDeadline) => set({ onDeadline })} />}
            <Labelled label="Times at most" hint={waits ? "Empty for 20." : repeats ? "Empty for no limit." : undefined}>
              {(id) => <input id={id} type="number" min={1} max={1000} value={draft.maxFires} onChange={(event) => set({ maxFires: event.target.value })} className={`w-full min-w-0 ${FIELD}`} />}
            </Labelled>
          </>
        )}
        {error !== null && <p role="alert" className="text-xs text-danger">{error}</p>}
      </div>
    </Modal>
  );
}
