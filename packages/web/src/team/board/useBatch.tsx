import { Play, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, DangerButton, Icon } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import type { BatchChange, BatchInput } from "../api";
import { useApp } from "../context";
import { Modal, taskKey } from "../parts";
import type { Task } from "../types";
import { BATCH_MAX, count, reasonWords, summaryWords, tally, triedFirst, type Tally } from "./select";

type Pending =
  | { kind: "ask"; input: BatchInput; would: Tally; started: number }
  | { kind: "report"; done: Tally; started: number }
  | { kind: "delete"; ids: string[]; chosen: number };

/** What is done to several tasks at once: tried first where it may start runs, asked about, sent, and told after. The bar and the menu both go through it. */
export function useBatch(tasks: readonly Task[]): { busy: boolean; send: (change: BatchChange, addLabelIds?: string[], removeLabelIds?: string[]) => Promise<void>; askDelete: () => Promise<void>; node: ReactNode } {
  const { store } = useApp();
  const [dialog, setDialog] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const close = (): void => setDialog(null);
  const tooMany = (): boolean => tasks.length > BATCH_MAX && (toast("error", `Up to ${BATCH_MAX} tasks can be changed at once.`), true);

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
    if (tooMany()) return;
    const input: BatchInput = { ids: tasks.map((task) => task.id), change, ...(addLabelIds.length > 0 && { addLabelIds }), ...(removeLabelIds.length > 0 && { removeLabelIds }) };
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
    if (tooMany()) return;
    setBusy(true);
    const ids = await store.batchDelete(tasks.map((task) => task.id), true);
    setBusy(false);
    if (ids === null) return;
    if (ids.length === 0) return toast("error", "None of these tasks are there any more.");
    setDialog({ kind: "delete", ids, chosen: tasks.length });
  };

  const remove = async (ids: string[]): Promise<void> => {
    close();
    setBusy(true);
    const deleted = await store.batchDelete(ids, false);
    setBusy(false);
    if (deleted !== null) toast("ok", `Deleted ${count(deleted.length)}.`);
  };

  const node = (
    <>
      {dialog?.kind === "ask" && <Ask dialog={dialog} onClose={close} onSend={(input) => { close(); void commit(input); }} />}
      {dialog?.kind === "report" && (
        <Modal title="Done" onClose={close} footer={<Button size="sm" tone="primary" onClick={close}>Close</Button>}>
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
              <Button size="sm" onClick={close}>Cancel</Button>
              <DangerButton size="sm" icon={Trash2} onClick={() => void remove(dialog.ids)}>Delete</DangerButton>
            </>
          }
        >
          <p className="text-sm">They go with their comments, files and history. Runs on them are stopped. This cannot be undone.</p>
          {dialog.chosen > dialog.ids.length && <p className="mt-2 text-sm text-muted">{dialog.chosen - dialog.ids.length} of those selected are no longer there and are left out.</p>}
        </Modal>
      )}
    </>
  );
  return { busy, send, askDelete, node };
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

function Ask({ dialog, onClose, onSend }: { dialog: Extract<Pending, { kind: "ask" }>; onClose: () => void; onSend: (input: BatchInput) => void }): ReactNode {
  const { input, would, started } = dialog;
  const nothing = would.changed === 0;
  return (
    <Modal
      title={nothing ? "Nothing would change" : started > 0 ? `Start ${count(started, "run")}?` : `Change ${count(would.changed)}?`}
      onClose={onClose}
      footer={
        nothing ? (
          <Button size="sm" onClick={onClose}>Close</Button>
        ) : (
          <>
            <Button size="sm" onClick={onClose}>Cancel</Button>
            {started > 0 ? (
              <>
                <Button size="sm" onClick={() => onSend({ ...input, start: false })}>Without starting</Button>
                <Button size="sm" tone="primary" onClick={() => onSend(input)}>
                  <Icon as={Play} size={14} />
                  Start
                </Button>
              </>
            ) : (
              <Button size="sm" tone="primary" onClick={() => onSend(input)}>Change</Button>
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
