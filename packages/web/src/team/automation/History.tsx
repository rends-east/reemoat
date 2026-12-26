import { Copy, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, Icon, Skeleton, Spinner } from "../../ui/bits";
import { Markdown } from "../../ui/Markdown";
import { toast } from "../../ui/Toast";
import { useApp } from "../context";
import { wakeWords } from "../inbox";
import { copy, Modal, StatusMark } from "../parts";
import { Section } from "../people/TeamPage";
import { href } from "../route";
import { RunBlock } from "../task/RunBlock";
import type { Run } from "../types";
import type { Page } from "./api";
import { Retry } from "./Fields";
import { onceKey, useAuto } from "./hooks";
import type { Autopilot, Delivery, Firing, Trigger } from "./types";
import { DELIVERY_WORD, deliveryReason, FIRING_WORD, firingReason, SOURCE_WORD } from "./words";

const SHOWN = 20;
const MOST = 100;

/** The newest `wanted` of a paged list, read again whenever `again` moves. */
function usePaged<T>(read: (page: Page) => Promise<{ rows: T[]; total: number }>, again: number): { rows: T[] | null; total: number; failed: boolean; more(): void; reload(): void } {
  const { store } = useApp();
  const [wanted, setWanted] = useState(SHOWN);
  const [held, setHeld] = useState<{ rows: T[]; total: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    const load = async (): Promise<void> => {
      const rows: T[] = [];
      let total = 0;
      do {
        const answer = await read({ limit: Math.min(MOST, wanted - rows.length), offset: rows.length });
        total = answer.total;
        if (answer.rows.length === 0) break;
        rows.push(...answer.rows);
      } while (rows.length < Math.min(wanted, total));
      if (live) {
        setHeld({ rows, total });
        setFailed(false);
      }
    };
    load().catch((cause) => {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else if (live) setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [store, read, wanted, again, attempt]);
  return { rows: held?.rows ?? null, total: held?.total ?? 0, failed, more: () => setWanted((now) => now + SHOWN), reload: () => setAttempt((now) => now + 1) };
}

export function Firings({ autopilotId, onOpen }: { autopilotId: string; onOpen: (firing: Firing) => void }): ReactNode {
  const { store, state } = useApp();
  const auto = useAuto();
  const w = state.workspace?.id ?? "";
  const read = useCallback(
    async (page: Page) => {
      const { firings, total } = await store.client.automation.firings(w, autopilotId, page);
      return { rows: firings, total };
    },
    [store, w, autopilotId],
  );
  const list = usePaged(read, auto.ticks.get(autopilotId) ?? 0);
  if (list.rows === null) return list.failed ? <Retry onRetry={list.reload}>The history did not load.</Retry> : <Skeleton rows={3} />;
  if (list.rows.length === 0) return <p className="text-sm text-muted">It has not fired yet.</p>;
  return (
    <>
      <ul className="divide-y divide-edge">
        {list.rows.map((firing) => {
          const task = state.tasks.find((one) => one.id === firing.taskId);
          return (
            <li key={firing.id}>
              <button type="button" onClick={() => onOpen(firing)} className="tap -mx-2 flex w-[calc(100%+1rem)] flex-col gap-0.5 rounded-md px-2 py-2 text-left hover:bg-raised focus-visible:bg-raised">
                <span className="flex w-full min-w-0 items-center gap-2 text-sm">
                  <span className={`shrink-0 font-medium ${firing.status === "failed" ? "text-danger" : ""}`}>{FIRING_WORD[firing.status]}</span>
                  <span className="min-w-0 flex-1 truncate text-muted">{task?.title ?? firingReason(firing)}</span>
                </span>
                <span className="text-2xs text-faint">
                  {SOURCE_WORD[firing.source]}
                  {firing.startedAt !== null && ` · ${wakeWords(firing.startedAt)}`}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {list.total > list.rows.length && <Button size="sm" tone="ghost" onClick={list.more}>Show more ({list.total - list.rows.length})</Button>}
    </>
  );
}

export function FiringSheet({ autopilotId, firing, onClose }: { autopilotId: string; firing: Firing; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const auto = useAuto();
  const w = state.workspace?.id ?? "";
  const [whole, setWhole] = useState(firing);
  const [run, setRun] = useState<Run | null>(null);
  const tick = auto.ticks.get(autopilotId) ?? 0;
  useEffect(() => {
    let live = true;
    void store.act(async (id) => {
      const read = await store.client.automation.firing(id, autopilotId, firing.id);
      if (live) setWhole(read);
    });
    return () => {
      live = false;
    };
  }, [store, w, autopilotId, firing.id, tick]);
  // A run with a task is read on the task's page.
  const alone = whole.taskId === null ? whole.runId : null;
  useEffect(() => {
    if (alone === null) return;
    let live = true;
    store.client.run(w, alone).then(
      (read) => live && setRun(read),
      // One the reader may not follow is left out.
      () => {},
    );
    return () => {
      live = false;
    };
  }, [store, w, alone, tick, auto.ran]);
  const task = state.tasks.find((one) => one.id === whole.taskId);
  const reason = firingReason(whole);

  return (
    <Modal title={`${FIRING_WORD[whole.status]}: ${SOURCE_WORD[whole.source].toLowerCase()}`} onClose={onClose}>
      <div className="flex flex-col gap-3 text-sm">
        {whole.startedAt !== null && <p className="text-xs text-muted">Started {wakeWords(whole.startedAt)}{whole.finishedAt !== null && `, ended ${wakeWords(whole.finishedAt)}`}</p>}
        {reason !== "" && <p className="wrap-anywhere">{reason}</p>}
        {whole.taskId !== null && (
          <a href={href.task(whole.taskId)} className="tap flex min-h-10 min-w-0 items-center gap-2 rounded-md border border-edge px-3 hover:bg-raised">
            {task !== undefined && <StatusMark status={task.status} />}
            <span className="min-w-0 flex-1 truncate">{task === undefined ? "Open the task" : `${task.key} ${task.title}`}</span>
          </a>
        )}
        {alone !== null && (run === null ? null : <RunBlock run={run} answered={whole.result !== null} />)}
        {whole.result !== null && (
          <div className="wrap-anywhere">
            <Markdown text={whole.result} finished />
          </div>
        )}
        {whole.payload != null && <Json label="What came in" value={whole.payload} />}
      </div>
    </Modal>
  );
}

function Json({ label, value }: { label: string; value: unknown }): ReactNode {
  const text = JSON.stringify(value, null, 2);
  return (
    <section aria-label={label}>
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 text-xs font-medium">{label}</h3>
        <Button size="sm" tone="ghost" onClick={() => copy(text, label)}>
          <Icon as={Copy} size={12} />
          Copy
        </Button>
      </div>
      <pre className="max-h-64 overflow-auto rounded-md bg-raised p-2 font-mono text-xs whitespace-pre-wrap wrap-anywhere">{text}</pre>
    </section>
  );
}

export function Deliveries({ autopilot, triggers }: { autopilot: Autopilot; triggers: Trigger[] }): ReactNode {
  const { store, state } = useApp();
  const auto = useAuto();
  const w = state.workspace?.id ?? "";
  const [opened, setOpened] = useState<Delivery | null>(null);
  const read = useCallback(
    async (page: Page) => {
      const { deliveries, total } = await store.client.automation.deliveries(w, autopilot.id, page);
      return { rows: deliveries, total };
    },
    [store, w, autopilot.id],
  );
  const list = usePaged(read, auto.ticks.get(autopilot.id) ?? 0);
  if (!triggers.some((one) => one.kind === "webhook")) return null;
  return (
    <Section title="Deliveries">
      {list.rows === null ? (
        list.failed ? <Retry onRetry={list.reload}>The deliveries did not load.</Retry> : <Skeleton rows={2} />
      ) : list.rows.length === 0 ? (
        <p className="text-sm text-muted">Nothing has come to the webhook yet.</p>
      ) : (
        <ul className="divide-y divide-edge">
          {list.rows.map((one) => (
            <li key={one.id}>
              <button type="button" onClick={() => setOpened(one)} className="tap -mx-2 flex w-[calc(100%+1rem)] flex-col gap-0.5 rounded-md px-2 py-2 text-left hover:bg-raised focus-visible:bg-raised">
                <span className="flex w-full min-w-0 items-center gap-2 text-sm">
                  <span className={`shrink-0 font-medium ${one.status === "rejected" ? "text-danger" : ""}`}>{DELIVERY_WORD[one.status]}</span>
                  <span className="min-w-0 flex-1 truncate text-muted">{one.event}</span>
                </span>
                <span className="text-2xs text-faint">
                  {wakeWords(one.at)}
                  {one.code !== null && ` · ${deliveryReason(one.code)}`}
                  {one.replayOf !== null && " · sent again"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {list.rows !== null && list.total > list.rows.length && <Button size="sm" tone="ghost" onClick={list.more}>Show more ({list.total - list.rows.length})</Button>}
      {opened !== null && <DeliverySheet key={opened.id} autopilot={autopilot} triggers={triggers} delivery={opened} onClose={() => setOpened(null)} />}
    </Section>
  );
}

function DeliverySheet({ autopilot, triggers, delivery, onClose }: { autopilot: Autopilot; triggers: Trigger[]; delivery: Delivery; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [whole, setWhole] = useState<Delivery | { error: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [firing, setFiring] = useState<Firing | null>(null);
  // One key for this opening, so a second press sends nothing more.
  const [key] = useState(onceKey);
  useEffect(() => {
    let live = true;
    store.client.automation.delivery(w, autopilot.id, delivery.id).then(
      (read) => live && setWhole(read),
      (cause) => live && setWhole({ error: errorText(cause) }),
    );
    return () => {
      live = false;
    };
  }, [store, w, autopilot.id, delivery.id]);
  const again = autopilot.may.change && autopilot.status === "active" && delivery.status !== "rejected" && triggers.some((one) => one.id === delivery.triggerId && one.enabled);
  const send = async (): Promise<void> => {
    setBusy(true);
    const done = await store.act((id) => store.client.automation.replay(id, autopilot.id, delivery.id, key));
    setBusy(false);
    if (!done) return;
    toast("ok", "Sent again");
    store.automation.heard({ seq: 0, kind: "autopilot.firing", data: { autopilotId: autopilot.id, fireId: "", status: "" } });
    onClose();
  };
  if (firing !== null) return <FiringSheet autopilotId={autopilot.id} firing={firing} onClose={onClose} />;
  return (
    <Modal
      title={delivery.event}
      onClose={onClose}
      {...(again && {
        footer: (
          <Button size="sm" tone="primary" disabled={busy} onClick={() => void send()}>
            <Icon as={RotateCcw} size={13} />
            Send again
          </Button>
        ),
      })}
    >
      <div className="flex flex-col gap-3 text-sm">
        <p>
          {DELIVERY_WORD[delivery.status]}
          {delivery.code !== null && `: ${deliveryReason(delivery.code)}`}
          <span className="block text-xs text-muted">{wakeWords(delivery.at)}</span>
        </p>
        {delivery.fireId !== null && (
          <Button size="sm" tone="ghost" className="self-start" onClick={() => void store.act(async (id) => setFiring(await store.client.automation.firing(id, autopilot.id, delivery.fireId!)))}>
            Open the firing
          </Button>
        )}
        {whole === null ? (
          <Spinner />
        ) : "error" in whole ? (
          <p role="alert" className="text-xs text-danger">{whole.error}</p>
        ) : (
          <>
            {whole.headers != null && <Json label="Headers" value={whole.headers} />}
            {whole.body == null ? <p className="text-xs text-faint">The body is not kept.</p> : <Json label="Body" value={whole.body} />}
          </>
        )}
      </div>
    </Modal>
  );
}
