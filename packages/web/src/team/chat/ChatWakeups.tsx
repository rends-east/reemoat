import { Button as KitButton, DayTime, Dialog, DialogBody, DialogFoot, DialogHead, Form as KitForm, FormGroup, FormRow, Input, QuietPick, Stack, Text, TextArea } from "@reemoat/ui";
import { zoneInput, zoneTime } from "../prefs";
import { AlarmClock, Pencil, Plus, Trash2, Zap } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, Icon, IconButton } from "../../ui/bits";
import { ScheduleFields } from "../automation/Fields";
import { blankSchedule, fromCron, ownZone, toCron, untilWords, type Schedule } from "../automation/words";
import { useApp } from "../context";
import { AgentAvatar } from "../parts";
import type { Chat, ChatWakeBody, ChatWakeup } from "./model";
import { chatErrorText, chatWakeState, chatWakeWhen, restorable } from "./words";

export function ChatWakeups({ chat, rules, titled = true }: { chat: Chat; rules: ChatWakeup[]; /** False where the holder has named it. */ titled?: boolean }): ReactNode {
  const { store, state } = useApp();
  const [form, setForm] = useState<{ old: ChatWakeup | null } | null>(null);
  const open = chat.status !== "archived";
  const act = (one: ChatWakeup, what: "cancel" | "restore" | "fire"): void => void store.chat.change(chat.id, (w, api) => api.wakeupAct(w, chat.id, one.id, what));
  const taskName = (id: string): string => state.tasks.find((task) => task.id === id)?.key ?? "a task";
  return (
    <section aria-label="Wake-ups">
      <div className="flex items-center gap-2">
        {titled && <Icon as={AlarmClock} size={14} className="text-muted" />}
        {titled ? <h2 className="min-w-0 flex-1 text-sm font-semibold">Wake-ups</h2> : <span className="flex-1" />}
        {open && (
          <Button size="sm" tone="ghost" onClick={() => setForm({ old: null })}>
            <Icon as={Plus} size={13} />
            Add
          </Button>
        )}
      </div>
      {rules.length > 0 && (
        <ul className="mt-1 divide-y divide-edge rounded-lg bg-surface">
          {rules.map((one) => {
            const on = one.state === "active";
            return (
              <li key={one.id} className="px-3 py-3">
                <div className="flex min-w-0 items-start gap-2">
                  <AgentAvatar agent={state.agents.find((agent) => agent.id === one.agentId)} size={20} dim={!on} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium wrap-anywhere">{chatWakeWhen(one, taskName)}</p>
                    <p className="line-clamp-2 text-xs text-muted wrap-anywhere">{one.instruction}</p>
                    <p className={`text-2xs wrap-anywhere ${one.state === "failed" ? "text-danger" : "text-faint"}`}>
                      {chatWakeState(one)}
                      {on && one.deadline !== null && ` · ${untilWords(one.deadline)}`}
                      {one.byAgent && " · set by the agent"}
                      {one.note !== null && ` · ${one.note}`}
                    </p>
                  </div>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  {on && open && (
                    <Button size="sm" tone="ghost" onClick={() => act(one, "fire")}>
                      <Icon as={Zap} size={13} />
                      Wake now
                    </Button>
                  )}
                  {open && restorable(one, Date.now()) && <Button size="sm" onClick={() => act(one, "restore")}>Undo</Button>}
                  <span className="flex-1" />
                  {on && open && <IconButton icon={Pencil} label="Edit this wake-up" size="sm" onClick={() => setForm({ old: one })} />}
                  {on && <IconButton icon={Trash2} label="Cancel this wake-up" size="sm" onClick={() => act(one, "cancel")} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {form !== null && <ChatWakeForm chat={chat} old={form.old} onClose={() => setForm(null)} />}
    </section>
  );
}

const HOW = { in: "In", at: "At a time", every: "Every", cron: "On a schedule", condition: "When a task…" } as const;
const IS_NAME = { done: "is done", ended: "is done or cancelled", ready: "is ready for review", blocked: "is blocked" } as const;
const UNITS = { minutes: 60, hours: 3_600, days: 86_400 } as const;
const UNIT_ITEMS = [{ value: "minutes", label: "Minutes" }, { value: "hours", label: "Hours" }, { value: "days", label: "Days" }];

type How = keyof typeof HOW;

/** An edit keeps the kind, so it offers only the ways of that kind. */
const KINDS: Record<ChatWakeup["kind"], How[]> = { at: ["in", "at"], check: ["every", "cron"], condition: ["condition"] };

function ChatWakeForm({ chat, old, onClose }: { chat: Chat; old: ChatWakeup | null; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const [instruction, setInstruction] = useState(old?.instruction ?? "");
  const [how, setHow] = useState<How>(old === null ? "in" : old.kind === "at" ? "at" : old.kind === "condition" ? "condition" : old.cron === null ? "every" : "cron");
  const [amount, setAmount] = useState(old?.seconds != null ? String(Math.round(old.seconds / 60)) : "30");
  const [unit, setUnit] = useState<keyof typeof UNITS>("minutes");
  const [at, setAt] = useState(zoneInput(old?.nextAt ?? Date.now() + 3_600_000));
  const [schedule, setSchedule] = useState<Schedule>(old?.cron != null ? fromCron(old.cron) : blankSchedule());
  const [zone, setZone] = useState(old?.timezone ?? ownZone());
  const [task, setTask] = useState(old?.condition?.task ?? "");
  const [is, setIs] = useState(old?.condition?.is ?? "done");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const body = (): ChatWakeBody | string => {
    if (instruction.trim() === "") return "Say what to do when woken.";
    const base = { instruction: instruction.trim() };
    const seconds = Number(amount) * UNITS[unit];
    if (how === "in" || how === "every") {
      if (!Number.isInteger(seconds) || seconds < 1) return "Give a time.";
      if (how === "every" && seconds < 600) return "Every 10 minutes at the most often.";
      return { ...base, ...(how === "in" ? { inSeconds: seconds } : { everySeconds: seconds }) };
    }
    if (how === "at") {
      const when = zoneTime(at);
      return Number.isFinite(when) && when > Date.now() ? { ...base, at: when } : "Pick a time in the future.";
    }
    if (how === "cron") return { ...base, cron: toCron(schedule), timezone: zone };
    if (task === "") return old?.condition == null ? "Pick a task." : base;
    return { ...base, condition: { task, is } };
  };
  const save = async (): Promise<void> => {
    const w = state.workspace?.id;
    const wanted = body();
    if (w === undefined || busy) return;
    if (typeof wanted === "string") return setError(wanted);
    setBusy(true);
    setError(null);
    try {
      if (old === null) await store.client.chat.createWakeup(w, chat.id, wanted);
      else await store.client.chat.changeWakeup(w, chat.id, old.id, wanted);
      void store.chat.refresh(chat.id);
      onClose();
    } catch (cause) {
      setBusy(false);
      setError(chatErrorText(cause));
    }
  };

  const pick = (label: string, items: { value: string; label: string }[], value: string, onChange: (next: string) => void): ReactNode => (
    <FormRow label={label}>
      <QuietPick label={label} value={value} items={items} onChange={onChange} look="words" align="right" trigger={<span>{items.find((one) => one.value === value)?.label ?? "Choose"}</span>} />
    </FormRow>
  );
  const whens = (old === null ? (Object.keys(HOW) as How[]) : KINDS[old.kind]).map((one) => ({ value: one, label: HOW[one] }));
  return (
    <Dialog title={old === null ? "New wake-up" : "Edit wake-up"} width="md" onClose={onClose}>
      <DialogHead />
      <KitForm onSubmit={() => void save()}>
        <DialogBody>
          <Stack gap="s">
            <FormGroup note={(how === "every" || how === "cron" || how === "condition") && old === null ? "It gives up after a day." : undefined}>
              <FormRow label="To do" field={<TextArea bare verbatim label="To do" maxLength={4_000} rows={3} value={instruction} onChange={setInstruction} />} />
              {pick("When", whens, how, (next) => setHow(next as How))}
              {(how === "in" || how === "every") && (
                <>
                  <FormRow label={HOW[how]} field={<Input bare verbatim label={HOW[how]} value={amount} onChange={(next) => setAmount(next.replace(/\D/g, ""))} />} />
                  {pick("Unit", UNIT_ITEMS, unit, (next) => setUnit(next as keyof typeof UNITS))}
                </>
              )}
              {how === "at" && <FormRow label="Time"><DayTime label="Time" value={at} onChange={setAt} /></FormRow>}
              {how === "condition" && (
                <>
                  {pick("Task", state.tasks.map((one) => ({ value: one.id, label: `${one.key} ${one.title}` })), task, setTask)}
                  {pick("Until it", Object.entries(IS_NAME).map(([value, label]) => ({ value, label })), is, setIs)}
                </>
              )}
            </FormGroup>
            {how === "cron" && <ScheduleFields value={schedule} timezone={zone} onChange={setSchedule} onZone={setZone} />}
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
