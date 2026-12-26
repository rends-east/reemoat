import { CalendarDays, Play, Tag, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, DangerButton, Dropdown, FIELD, Icon, type DropdownItem } from "../../ui/bits";
import { CHECKBOX } from "../../ui/kit/Field";
import { toast } from "../../ui/Toast";
import type { BatchChange, BatchInput } from "../api";
import { useApp } from "../context";
import { allowedForAll } from "../processes/model";
import { mayDeleteTask } from "../DeleteTask";
import { LabelDot, Modal, PRIORITY_NAME, PriorityMark, taskKey, useStatusItems } from "../parts";
import type { Priority, Task } from "../types";
import { assigneeItems, assigneePatch } from "./Assign";
import { BATCH_MAX, count, reasonWords, summaryWords, tally, triedFirst, type Tally } from "./select";

type Dialog =
  | { kind: "labels" }
  | { kind: "dates" }
  | { kind: "ask"; input: BatchInput; would: Tally; started: number }
  | { kind: "report"; done: Tally; started: number }
  | { kind: "delete"; ids: string[]; chosen: number };

/** What is done to the tasks chosen on the board. */
export function SelectBar({ chosen, shown, onAll, onDone }: { chosen: Task[]; shown: number; onAll: () => void; onDone: () => void }): ReactNode {
  const { store, state } = useApp();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState(false);
  const n = chosen.length;
  const statusItems = useStatusItems(allowedForAll(state.statuses, state.processes, state.projects, chosen.map((task) => task.projectId)));
  const off = busy || n === 0 || n > BATCH_MAX;
  const deletable = chosen.filter((task) => mayDeleteTask(task, state.workspace?.role, state.me?.id)).length;
  const close = (): void => setDialog(null);

  const commit = async (input: BatchInput): Promise<void> => {
    setBusy(true);
    const answer = await store.batchTasks(input);
    setBusy(false);
    if (answer === null) return;
    const done = tally(answer.results);
    if (done.skipped > 0) setDialog({ kind: "report", done, started: answer.started });
    else toast("ok", summaryWords(done, answer.started));
  };

  const send = async (change: BatchChange, addLabelIds: string[] = [], removeLabelIds: string[] = []): Promise<void> => {
    close();
    const input: BatchInput = { ids: chosen.map((task) => task.id), change, ...(addLabelIds.length > 0 && { addLabelIds }), ...(removeLabelIds.length > 0 && { removeLabelIds }) };
    if (!triedFirst(change)) return commit(input);
    setBusy(true);
    const tried = await store.batchTasks({ ...input, dryRun: true });
    setBusy(false);
    if (tried === null) return;
    const would = tally(tried.results);
    if (tried.started > 0 || would.skipped > 0) setDialog({ kind: "ask", input, would, started: tried.started });
    else await commit(input);
  };

  const askDelete = async (): Promise<void> => {
    setBusy(true);
    const ids = await store.batchDelete(chosen.map((task) => task.id), true);
    setBusy(false);
    if (ids === null) return;
    if (ids.length === 0) return toast("error", "None of these tasks are there any more.");
    setDialog({ kind: "delete", ids, chosen: n });
  };

  const remove = async (ids: string[]): Promise<void> => {
    close();
    setBusy(true);
    const deleted = await store.batchDelete(ids, false);
    setBusy(false);
    if (deleted !== null) toast("ok", `Deleted ${count(deleted.length)}.`);
  };

  // On a phone the two columns open their lists inwards.
  const pick = <T extends string>(label: string, items: readonly DropdownItem<T>[], onPick: (value: T) => void, align: "left" | "right"): ReactNode => (
    <Dropdown<T> variant="chip" label={label} align={align} items={items} value={null} disabled={off} onChange={onPick} className="rounded-md border border-edge [&>button]:w-full sm:[&>button]:w-auto" trigger={<span className="flex-1 text-left text-xs">{label}</span>} />
  );

  return (
    <section aria-label="Selected tasks" aria-busy={busy} className="pb-safe shrink-0 border-t border-edge bg-surface">
      <div className="flex flex-col gap-1.5 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="mr-auto text-sm font-semibold tabular-nums">{n} selected</p>
          {shown > n && <Button size="sm" tone="ghost" onClick={onAll}>Select all shown</Button>}
          <Button size="sm" onClick={onDone}>Done</Button>
        </div>
        {n > BATCH_MAX && <p role="alert" className="text-xs text-danger">Up to {BATCH_MAX} tasks can be changed at once. Take {n - BATCH_MAX} off the selection.</p>}
        <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap sm:items-center">
          {pick("Status", statusItems, (status) => void send({ status }), "left")}
          {pick("Priority", (Object.keys(PRIORITY_NAME) as Priority[]).map((value) => ({ value, label: PRIORITY_NAME[value], adornment: <PriorityMark priority={value} /> })), (priority) => void send({ priority }), "right")}
          {pick("Assignee", assigneeItems(state.agents, state.members, false, true, state.squads), (value) => void send(assigneePatch(value)), "left")}
          {pick("Project", [{ value: "", label: "No project" }, ...state.projects.filter((one) => !one.archived).map((one) => ({ value: one.id, label: one.name }))], (id) => void send({ projectId: id === "" ? null : id }), "right")}
          <Button size="sm" disabled={off} onClick={() => setDialog({ kind: "labels" })}>
            <Icon as={Tag} size={13} />
            Labels…
          </Button>
          <Button size="sm" disabled={off} onClick={() => setDialog({ kind: "dates" })}>
            <Icon as={CalendarDays} size={13} />
            Dates…
          </Button>
          {(n === 0 || deletable > 0) && (
            <DangerButton size="sm" icon={Trash2} disabled={off || deletable < n} onClick={() => void askDelete()}>
              Delete…
            </DangerButton>
          )}
        </div>
        {deletable > 0 && deletable < n && <p className="text-xs text-muted">You may delete only tasks you made: {n - deletable} of these are not yours.</p>}
      </div>

      {dialog?.kind === "labels" && <LabelsDialog n={n} onClose={close} onApply={(add, drop) => void send({}, add, drop)} />}
      {dialog?.kind === "dates" && <DatesDialog n={n} onClose={close} onApply={(change) => void send(change)} />}
      {dialog?.kind === "ask" && <Ask dialog={dialog} onClose={close} onSend={(input) => { close(); void commit(input); }} />}
      {dialog?.kind === "report" && (
        <Modal title="Done" onClose={close} footer={<Button tone="primary" onClick={close}>Close</Button>}>
          <p className="text-sm">{summaryWords(dialog.done, dialog.started)}</p>
          <Skipped why={dialog.done.why} />
        </Modal>
      )}
      {dialog?.kind === "delete" && (
        <Modal
          title={`Delete ${count(dialog.ids.length)}?`}
          onClose={close}
          footer={
            <>
              <Button onClick={close}>Cancel</Button>
              <DangerButton icon={Trash2} onClick={() => void remove(dialog.ids)}>Delete</DangerButton>
            </>
          }
        >
          <p className="text-sm">They go with their comments, files and history. Runs on them are stopped. This cannot be undone.</p>
          {dialog.chosen > dialog.ids.length && <p className="mt-2 text-sm text-muted">{dialog.chosen - dialog.ids.length} of those selected are no longer there and are left out.</p>}
        </Modal>
      )}
    </section>
  );
}

function Skipped({ why }: { why: Tally["why"] }): ReactNode {
  const { state } = useApp();
  if (why.length === 0) return null;
  const byId = new Map(state.tasks.map((task) => [task.id, task]));
  return (
    <div className="mt-3 flex flex-col gap-2">
      {why.map(({ reason, ids }) => (
        <div key={reason}>
          <h3 className="text-xs font-semibold">
            {reasonWords(reason)} ({ids.length})
          </h3>
          <ul className="mt-0.5">
            {ids.map((id) => {
              const task = byId.get(id);
              return (
                <li key={id} className="truncate text-xs text-muted">
                  {task === undefined ? "A task that is no longer visible" : `${taskKey(task)} ${task.title}`}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

function Ask({ dialog, onClose, onSend }: { dialog: Extract<Dialog, { kind: "ask" }>; onClose: () => void; onSend: (input: BatchInput) => void }): ReactNode {
  const { input, would, started } = dialog;
  const nothing = would.changed === 0;
  return (
    <Modal
      title={nothing ? "Nothing would change" : started > 0 ? `Start ${count(started, "run")}?` : `Change ${count(would.changed)}?`}
      onClose={onClose}
      footer={
        nothing ? (
          <Button onClick={onClose}>Close</Button>
        ) : (
          <>
            <Button onClick={onClose}>Cancel</Button>
            {started > 0 ? (
              <>
                <Button onClick={() => onSend({ ...input, start: false })}>Without starting</Button>
                <Button tone="primary" onClick={() => onSend(input)}>
                  <Icon as={Play} size={14} />
                  Start
                </Button>
              </>
            ) : (
              <Button tone="primary" onClick={() => onSend(input)}>Change</Button>
            )}
          </>
        )
      }
    >
      <p className="text-sm">
        {count(would.changed)} will change{would.same > 0 && `, ${would.same} already so`}{would.skipped > 0 && `, ${would.skipped} will be skipped`}.
        {started > 0 && ` Agents will start ${count(started, "run")}; a run on an offline machine waits in the queue.`}
      </p>
      <Skipped why={would.why} />
    </Modal>
  );
}

type Mark = "add" | "remove";

function LabelsDialog({ n, onClose, onApply }: { n: number; onClose: () => void; onApply: (add: string[], remove: string[]) => void }): ReactNode {
  const { state } = useApp();
  const [marks, setMarks] = useState<ReadonlyMap<string, Mark>>(new Map());
  const set = (id: string, mark: Mark, on: boolean): void => {
    const next = new Map(marks);
    if (on) next.set(id, mark);
    else next.delete(id);
    setMarks(next);
  };
  const of = (mark: Mark): string[] => state.labels.filter((label) => marks.get(label.id) === mark).map((label) => label.id);
  return (
    <Modal
      title={`Labels of ${count(n)}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone="primary" disabled={of("add").length + of("remove").length === 0} onClick={() => onApply(of("add"), of("remove"))}>Apply</Button>
        </>
      }
    >
      {state.labels.length === 0 && <p className="text-sm text-muted">There are no labels yet. Make one on a task or in the settings.</p>}
      <ul>
        {state.labels.map((label) => (
          <li key={label.id} className="flex min-h-9 items-center gap-2 text-sm">
            <LabelDot color={label.color} />
            <bdi className="min-w-0 flex-1 truncate">{label.name}</bdi>
            {(["add", "remove"] as const).map((mark) => (
              <label key={mark} className="tap flex min-h-8 items-center gap-1.5 px-1 text-xs">
                <input type="checkbox" className={CHECKBOX} checked={marks.get(label.id) === mark} onChange={(event) => set(label.id, mark, event.target.checked)} />
                {mark === "add" ? "Add" : "Remove"}
                <span className="sr-only"> {label.name}</span>
              </label>
            ))}
          </li>
        ))}
      </ul>
    </Modal>
  );
}

const DATES = [["startOn", "Start date"], ["dueOn", "Due date"]] as const;

function DatesDialog({ n, onClose, onApply }: { n: number; onClose: () => void; onApply: (change: BatchChange) => void }): ReactNode {
  const [days, setDays] = useState({ startOn: "", dueOn: "" });
  const [clear, setClear] = useState({ startOn: false, dueOn: false });
  const change: BatchChange = {};
  for (const [key] of DATES) {
    if (clear[key]) change[key] = null;
    else if (days[key] !== "") change[key] = days[key];
  }
  return (
    <Modal
      title={`Dates of ${count(n)}`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone="primary" disabled={Object.keys(change).length === 0} onClick={() => onApply(change)}>Apply</Button>
        </>
      }
    >
      <p className="mb-3 text-xs text-muted">A date left empty stays as it is.</p>
      {DATES.map(([key, label]) => (
        <div key={key} className="mb-2 flex flex-wrap items-center gap-2">
          <span className="w-20 text-xs text-muted">{label}</span>
          <input type="date" aria-label={label} value={days[key]} disabled={clear[key]} onChange={(event) => setDays({ ...days, [key]: event.target.value })} className={`${FIELD} min-w-0 flex-1`} />
          <label className="tap flex min-h-8 items-center gap-1.5 text-xs">
            <input type="checkbox" className={CHECKBOX} checked={clear[key]} onChange={(event) => setClear({ ...clear, [key]: event.target.checked })} />
            Remove
            <span className="sr-only"> the {label.toLowerCase()}</span>
          </label>
        </div>
      ))}
    </Modal>
  );
}
