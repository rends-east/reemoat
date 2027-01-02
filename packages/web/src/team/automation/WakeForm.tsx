import { LockAll, Button as KitButton, DayTime, Dialog, DialogBody, DialogFoot, DialogHead, Form as KitForm, FormGroup, FormRow, Input, QuietPick, Stack, Switch, Text, TextArea } from "@reemoat/ui";
import { useState, type ReactNode } from "react";
import { ApiError } from "../../http";
import { refusedWords } from "../ties";
import { agentItems, AssigneeLabel } from "../board/Assign";
import { useApp } from "../context";
import { ago, useStatuses } from "../parts";
import { liveStatuses, statusName } from "../statuses";
import type { Task } from "../types";
import { ScheduleFields } from "./Fields";
import { HOW_NAME, wakeBlank, wakeBody, wakeDraft, type Unit, type WakeDraft } from "./form";
import type { Wakeup } from "./types";
import { EVENT_NAME } from "./words";
import { rightsOf, WAKE_ONLY } from "../roles";
import { entered } from "../enter";

const UNIT_NAME: Record<Unit, string> = { minutes: "Minutes", hours: "Hours", days: "Days" };
const FIELD_NAME = { status: "Status is", agent: "Assigned to", label: "Has label", children: "Subtasks done", task: "Another task", pr: "Pull requests" } as const;
const PR_NAME = { checks_finished: "Checks finished", merged: "Merged", conflicts: "Has conflicts" } as const;
const IS_NAME = { done: "is done", ended: "is done or cancelled", in_review: "is in review", blocked: "is blocked" } as const;
const AFTER_NAME = { end: "Stop silently", wake: "Wake once to say so" } as const;
const units = Object.entries(UNIT_NAME).map(([value, label]) => ({ value, label }));

export function WakeForm({ task, old, onClose, readOnly = false }: { task: Task; old: Wakeup | null; onClose: () => void; readOnly?: boolean }): ReactNode {
  const statuses = useStatuses();
  const { store, state } = useApp();
  const [draft, setDraft] = useState<WakeDraft>(() => wakeDraft(old, task.agentId ?? "", Date.now()));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<WakeDraft>): void => setDraft((held) => ({ ...held, ...patch }));
  const agents = agentItems(state.agents.filter((one) => !one.archived), false, true, state).slice(1);
  const waits = draft.how === "event" || draft.how === "condition";
  const theirs = old !== null && !(rightsOf(state.workspace?.role).write && old.may.change);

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
      else setError(refusedWords(cause));
    }
  };

  const pick = (label: string, items: { value: string; label: string }[], value: string, onChange: (next: string) => void, shown?: string, search = false): ReactNode => (
    <FormRow label={label}>
      <QuietPick label={label} search={search} value={value} items={items} onChange={onChange} look="words" align="right" trigger={<span>{shown ?? items.find((one) => one.value === value)?.label ?? "Choose"}</span>} />
    </FormRow>
  );
  const span = (label: string, amount: string, unit: Unit, onAmount: (next: string) => void, onUnit: (next: Unit) => void): ReactNode => (
    <>
      <FormRow label={label} field={<Input bare verbatim type="text" label={label} placeholder="How many…" value={amount} onChange={(next) => onAmount(next.replace(/\D/g, ""))} />} />
      {pick("Unit", units, unit, (next) => onUnit(next as Unit))}
    </>
  );
  const agent = state.agents.find((one) => one.id === draft.agentId);
  const live = liveStatuses(statuses);
  const whens = (Object.keys(HOW_NAME) as (keyof typeof HOW_NAME)[]).map((one) => ({ value: one, label: HOW_NAME[one] }));
  const byItems = [
    { value: "", label: "Anyone" },
    ...state.members.map((one) => ({ value: `actor:${one.userId}`, label: one.name })),
    ...state.agents.map((one) => ({ value: one.id, label: one.name })),
    ...(state.runs.get(task.id) ?? []).map((run) => ({ value: `run:${run.id}`, label: `The run of ${state.agents.find((one) => one.id === run.agentId)?.name ?? "an agent"}, ${ago(run.queuedAt)}` })),
  ];
  const deadlines = [
    ...(draft.how === "every" || draft.how === "cron" ? [] : [{ value: "none", label: "None" }]),
    ...(old?.deadline != null && old.deadline > Date.now() ? [{ value: "keep", label: "As it was set" }] : []),
    { value: "after", label: "Give up after…" },
  ];

  return (
    <Dialog title={old === null ? "New wake-up" : readOnly ? "Wake-up" : "Edit wake-up"} width="md" onClose={onClose}>
      <DialogHead />
      <KitForm onSubmit={() => void (readOnly || save())}>
        <DialogBody>
          <fieldset data-under="" disabled={readOnly} className="contents" onKeyDown={entered}>
          <LockAll words={theirs ? WAKE_ONLY : undefined}>
          <Stack gap="s">
            <FormGroup note={old !== null && !readOnly ? "Saving starts it afresh: its count goes back to zero and a run still waiting is stopped." : undefined}>
              <FormRow label="Wake">
                <QuietPick label="Agent" search value={draft.agentId} items={agents} onChange={(agentId) => set({ agentId })} look="words" align="right" trigger={<AssigneeLabel agent={agent} />} />
              </FormRow>
            </FormGroup>
            <FormGroup title="To do">
              <FormRow whole label="To do" field={<TextArea bare verbatim label="To do" placeholder="What to do…" value={draft.instruction} onChange={(instruction) => set({ instruction })} />} />
            </FormGroup>
            <FormGroup>
              {pick("When", whens, draft.how, (how) => set({ how: how as WakeDraft["how"] }))}
              {(draft.how === "in" || draft.how === "every") && span(draft.how === "in" ? "In" : "Every", draft.amount, draft.unit, (amount) => set({ amount }), (unit) => set({ unit }))}
              {draft.how === "at" && <FormRow label="Time"><DayTime label="Time" value={draft.at} onChange={(at) => set({ at })} /></FormRow>}
              {draft.how === "event" &&
                Object.entries(EVENT_NAME).map(([event, name]) => (
                  <FormRow key={event} kind="check" marker={false} label={name} checked={draft.events.includes(event)} onChange={(on) => set({ events: on ? [...draft.events, event] : draft.events.filter((one) => one !== event) })} />
                ))}
              {draft.how === "event" && pick("Done by", byItems, draft.by, (by) => set({ by }), undefined, true)}
              {draft.how === "condition" && (
                <>
                  {pick("Condition", Object.entries(FIELD_NAME).map(([value, label]) => ({ value, label })), draft.field, (field) => set({ field: field as WakeDraft["field"], equals: field === "status" ? "in_review" : field === "pr" ? "checks_finished" : "" }))}
                  {draft.field === "status" && pick("Status", [...live.map((one) => ({ value: one.key, label: one.name })), ...(live.some((one) => one.key === draft.equals) ? [] : [{ value: draft.equals, label: statusName(statuses, draft.equals) }])], draft.equals, (equals) => set({ equals }))}
                  {draft.field === "pr" && pick("Any linked one", Object.entries(PR_NAME).map(([value, label]) => ({ value, label })), draft.equals, (equals) => set({ equals }))}
                  {draft.field === "agent" && pick("Agent", state.agents.map((one) => ({ value: one.id, label: one.name })), draft.equals, (equals) => set({ equals }), undefined, true)}
                  {draft.field === "label" && pick("Label", state.labels.map((one) => ({ value: one.id, label: one.name })), draft.equals, (equals) => set({ equals }), undefined, true)}
                  {draft.field === "children" && <FormRow label="Up to stage" field={<Input bare verbatim label="Up to stage" placeholder="All of them" value={draft.stage} onChange={(next) => set({ stage: next.replace(/\D/g, "") })} />} />}
                  {draft.field === "task" && pick("Task", state.tasks.filter((one) => one.id !== task.id).map((one) => ({ value: one.id, label: `${one.key} ${one.title}` })), draft.task, (one) => set({ task: one }), undefined, true)}
                  {draft.field === "task" && pick("Until it", Object.entries(IS_NAME).map(([value, label]) => ({ value, label })), draft.is, (is) => set({ is: is as WakeDraft["is"] }))}
                </>
              )}
              {waits && (
                <FormRow label="Every time, not just once">
                  <Switch label="Every time, not just once" on={draft.repeat} onChange={(repeat) => set({ repeat })} />
                </FormRow>
              )}
            </FormGroup>
            {draft.how === "cron" && <ScheduleFields value={draft.schedule} timezone={draft.timezone} onChange={(schedule) => set({ schedule })} onZone={(timezone) => set({ timezone })} />}
            {draft.how !== "in" && draft.how !== "at" && (
              <FormGroup>
                {pick("Deadline", deadlines, draft.deadline, (deadline) => set({ deadline: deadline as WakeDraft["deadline"] }), deadlines.find((one) => one.value === draft.deadline)?.label ?? "None")}
                {draft.deadline === "after" && span("After", draft.giveUp, draft.giveUpUnit, (giveUp) => set({ giveUp }), (giveUpUnit) => set({ giveUpUnit }))}
                {draft.deadline !== "none" && pick("At the deadline", Object.entries(AFTER_NAME).map(([value, label]) => ({ value, label })), draft.onDeadline, (onDeadline) => set({ onDeadline: onDeadline as WakeDraft["onDeadline"] }))}
                <FormRow label="Times at most" field={<Input bare verbatim label="Times at most" placeholder={waits ? "20" : "No limit"} value={draft.maxFires} onChange={(next) => set({ maxFires: next.replace(/\D/g, "") })} />} />
              </FormGroup>
            )}
            {error !== null && <Text role="small" tone="danger" as="p">{error}</Text>}
          </Stack>
          </LockAll>
          </fieldset>
        </DialogBody>
        {!readOnly && (
          <DialogFoot>
            <KitButton kind="finish" type="submit" disabled={wakeBlank(draft)} busy={busy}>Save</KitButton>
          </DialogFoot>
        )}
      </KitForm>
    </Dialog>
  );
}
