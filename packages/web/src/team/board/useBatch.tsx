import { Bin } from "@reemoat/ui";
import { Play } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Button, DangerButton, Icon } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import type { BatchChange, BatchInput } from "../api";
import { useApp } from "../context";
import { spanChange, type SpanSide } from "../../ui/kit/days";
import { Modal, taskKey } from "../parts";
import type { Task } from "../types";
import { hold, offer } from "./changes";
import { BATCH_MAX, count, reasonWords, summaryWords, tally, triedFirst, type Tally } from "./select";

type Pending =
  | { kind: "ask"; input: BatchInput; would: Tally; started: number }
  | { kind: "report"; done: Tally; started: number }
  | { kind: "delete"; ids: string[]; chosen: number };

const tailWords = ({ same, skipped }: Tally): string => `${same > 0 ? `, ${same} already so` : ""}${skipped > 0 ? `, ${skipped} skipped` : ""}`;

export function useBatch(tasks: readonly Task[]): { busy: boolean; dates: (side: SpanSide, day: string | null) => Promise<void>; send: (change: BatchChange, addLabelIds?: string[], removeLabelIds?: string[]) => Promise<void>; askDelete: () => Promise<void>; node: ReactNode } {
  const { store } = useApp();
  const [dialog, setDialog] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const close = (): void => setDialog(null);
  const committing = useRef(false);
  const tooMany = (): boolean => tasks.length > BATCH_MAX && (toast("error", `Up to ${BATCH_MAX} tasks can be changed at once.`), true);

  const commit = async (input: BatchInput): Promise<void> => {
    if (committing.current) return;
    committing.current = true;
    setBusy(true);
    const held = hold(store, input.ids);
    const answer = await store.batchTasks(input);
    if (answer !== null && answer.started > 0) await store.refreshTasks();
    setBusy(false);
    committing.current = false;
    if (answer === null) return close();
    const done = tally(answer.results);
    const words = summaryWords(done, answer.started);
    const told = offer(store, held, { tail: tailWords(done), started: answer.started });
    if (done.skipped > 0) return setDialog({ kind: "report", done, started: answer.started });
    close();
    if (!told) toast("ok", words, undefined, "batch");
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

  const dates = async (side: SpanSide, day: string | null): Promise<void> => {
    if (tooMany()) return;
    const groups = new Map<string, { change: BatchChange; ids: string[] }>();
    for (const task of tasks) {
      const next = spanChange({ start: task.startOn, due: task.dueOn }, side, day);
      const change: BatchChange = { ...(next.start !== undefined && { startOn: next.start }), ...(next.due !== undefined && { dueOn: next.due }) };
      const key = JSON.stringify(change);
      const held = groups.get(key);
      if (held === undefined) groups.set(key, { change, ids: [task.id] });
      else held.ids.push(task.id);
    }
    setBusy(true);
    const held = hold(store, tasks.map((task) => task.id));
    const answers = [];
    for (const { change, ids } of groups.values()) answers.push(await store.batchTasks({ ids, change }));
    setBusy(false);
    const results = answers.flatMap((one) => one?.results ?? []);
    if (results.length === 0) return;
    const done = tally(results);
    const told = offer(store, held, { tail: tailWords(done) });
    if (done.skipped > 0) return setDialog({ kind: "report", done, started: 0 });
    if (!told) toast("ok", summaryWords(done, 0), undefined, "batch");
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
      {dialog !== null && dialog.kind !== "delete" && <Modal onClose={close} {...(dialog.kind === "ask" ? askFace(dialog, (input) => void commit(input)) : reportFace(dialog))} />}
      {dialog?.kind === "delete" && (
        <Modal
          title={`Delete ${count(dialog.ids.length)}?`}
          onClose={close}
          footer={
            <>
              <DangerButton size="sm" icon={Bin} onClick={() => void remove(dialog.ids)}>Delete</DangerButton>
            </>
          }
        >
          <p className="text-sm">They go with their comments, files and history. Runs on them are stopped. This cannot be undone.</p>
          {dialog.chosen > dialog.ids.length && <p className="mt-2 text-sm text-muted">{dialog.chosen - dialog.ids.length} of those selected are no longer there and are left out.</p>}
        </Modal>
      )}
    </>
  );
  return { busy, dates, send, askDelete, node };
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

interface Face {
  title: string;
  footer: ReactNode;
  children: ReactNode;
}

function askFace(dialog: Extract<Pending, { kind: "ask" }>, onSend: (input: BatchInput) => void): Face {
  const { input, would, started } = dialog;
  const nothing = would.changed === 0;
  return {
    title: nothing ? "Nothing would change" : started > 0 ? `Start ${count(started, "run")}?` : `Change ${count(would.changed)}?`,
    footer: (
      nothing ? undefined : (
        <>
          {started > 0 ? (
            <>
              <Button size="sm" onClick={() => onSend({ ...input, start: false })}>Without starting</Button>
              <Button size="sm" tone="primary" onClick={() => onSend(input)}>
                <Icon as={Play} size={14} />
                Start
              </Button>
            </>
          ) : (
            <Button size="sm" tone="finish" onClick={() => onSend(input)}>Change</Button>
          )}
        </>
      )
    ),
    children: (
      <>
        <p className="text-sm">
          {count(would.changed)} will change{would.same > 0 && `, ${would.same} already so`}{would.skipped > 0 && `, ${would.skipped} will be skipped`}.
          {started > 0 && ` Agents will start ${count(started, "run")}; a run on an offline machine waits in the queue.`}
        </p>
        <Skipped why={would.why} />
      </>
    ),
  };
}

function reportFace(dialog: Extract<Pending, { kind: "report" }>): Face {
  return {
    title: "Done",
    footer: undefined,
    children: (
      <>
        <p className="text-sm">{summaryWords(dialog.done, dialog.started)}</p>
        <Skipped why={dialog.done.why} />
      </>
    ),
  };
}
