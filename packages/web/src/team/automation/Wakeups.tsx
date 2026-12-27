import { Zap } from "lucide-react";
import { Confirm, MoreMenu, Switch } from "@reemoat/ui";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError, errorText } from "../../http";
import { Button, Icon, Spinner } from "../../ui/bits";
import { toast } from "../../ui/Toast";
import { useNames } from "../comments/names";
import { useApp } from "../context";
import { wakeWords } from "../inbox";
import { AgentAvatar, HEADING } from "../parts";
import { href } from "../route";
import { OpenSession } from "../session/OpenSession";
import { RUN_WORD } from "../task/RunBlock";
import { closed } from "../ties";
import type { Task } from "../types";
import type { WakeRun } from "./api";
import { Retry } from "./Fields";
import { useAuto } from "./hooks";
import type { Wakeup } from "./types";
import { timesWords, undoable, untilWords, wakeState, wakeWhat } from "./words";
import { WakeForm } from "./WakeForm";

/** Drawn only where there is a wake-up to show; `adding` counts the presses of the page's own "Add a wake-up". */
export function Wakeups({ task, adding = 0 }: { task: Task; adding?: number }): ReactNode {
  const { store } = useApp();
  const auto = useAuto();
  const [form, setForm] = useState<{ old: Wakeup | null } | null>(null);
  useEffect(() => void store.automation.loadWakeups(task.id), [store, task.id, task.status]);
  useEffect(() => {
    if (adding > 0) setForm({ old: null });
  }, [adding]);
  const rules = auto.wakeups.get(task.id);
  const open = !closed(task);
  const reload = (): Promise<void> => store.automation.loadWakeups(task.id);
  const some = rules === "failed" || (rules !== undefined && rules.length > 0);

  return (
    <>
      {some && (
        <section aria-label="Wake-ups" className="mt-6">
          <div className="flex items-center gap-2 px-4">
            <h2 className={`min-w-0 flex-1 ${HEADING}`}>Wake-ups</h2>
          </div>
          {rules === "failed" ? (
            <Retry onRetry={() => void reload()}>The wake-ups did not load.</Retry>
          ) : (
            <ul className="mt-2 divide-y divide-edge overflow-hidden rounded-sheet bg-surface">
              {rules.map((rule) => (
                <Rule key={rule.id} task={task} rule={rule} onEdit={() => setForm({ old: rule })} />
              ))}
              {open && (
                <li>
                  <button type="button" onClick={() => setForm({ old: null })} className="tap flex min-h-11 w-full items-center px-4 py-3 text-left text-sm leading-5 font-semibold [@media(hover:hover)]:hover:bg-fill">
                    Add a wake-up
                  </button>
                </li>
              )}
            </ul>
          )}
        </section>
      )}
      {form !== null && <WakeForm task={task} old={form.old} onClose={() => setForm(null)} />}
    </>
  );
}

export function Rule({ task, rule, onEdit, after }: { task: Task; rule: Wakeup; onEdit: () => void; after?: () => void }): ReactNode {
  const { store, state } = useApp();
  const names = useNames();
  const [deleting, setDeleting] = useState(false);
  const [runs, setRuns] = useState(false);
  const agent = state.agents.find((one) => one.id === rule.agentId);
  const label = (id: string): string => state.labels.find((one) => one.id === id)?.name ?? "a label";
  const { state: kind, words } = wakeState(rule, names.person);
  const mine = state.me?.id;
  const open = !closed(task);
  const api = store.client.automation;
  const act = (work: (w: string) => Promise<unknown>): Promise<void> =>
    store.act(work).then(() => store.automation.loadWakeups(task.id)).then(after);
  const turnOn = (): void => {
    // A single time that has passed needs a new one.
    if (rule.kind === "at" && (rule.at ?? 0) <= Date.now()) return onEdit();
    void act((w) => api.enableWakeup(w, rule.id, { revision: rule.revision, ...(!rule.repeat && rule.fires > 0 && { rearm: true }) }));
  };
  const may = rule.may.change;
  const times = timesWords(rule);

  return (
    <li className="px-4 py-3">
      <div className="flex min-w-0 items-start gap-2">
        <AgentAvatar agent={agent} size={20} dim={kind !== "on"} />
        <div className="min-w-0 flex-1">
          {after !== undefined && (
            <a href={href.task(task.id)} className="tap block text-xs text-muted underline underline-offset-2 wrap-anywhere">
              {task.key} {task.title}
            </a>
          )}
          <p className="text-sm font-medium wrap-anywhere">{wakeWhat(rule, { ...names, label })}</p>
          <p className="line-clamp-2 text-xs text-muted wrap-anywhere">{rule.instruction}</p>
          <p className={`text-2xs wrap-anywhere ${kind === "paused" ? "text-danger" : "text-faint"}`}>
            {words}
            {times !== "" && ` · ${times}`}
            {rule.enabled && rule.deadline !== null && ` · ${untilWords(rule.deadline)}`}
            {` · ${rule.byRun === null ? "by" : "by an agent for"} ${names.person(rule.createdBy)}`}
          </p>
          {rule.problem !== null && <p role="alert" className="text-2xs text-danger wrap-anywhere">{rule.problem}</p>}
        </div>
        {may && (rule.enabled || open) && <Switch label={`${rule.enabled ? "Turn off" : "Turn on"} this wake-up`} on={rule.enabled} onChange={(on) => (on ? turnOn() : void act((w) => api.disableWakeup(w, rule.id)))} />}
      </div>
      <div className="mt-2 flex items-center gap-4">
        {may && open && rule.disabledAt === null && rule.pausedReason !== "loop" && (
          <Button
            size="sm"
            tone="ghost"
            onClick={() => void act((w) => api.wakeNow(w, rule.id).then(() => toast("ok", "Woken")))}
          >
            <Icon as={Zap} size={13} />
            Wake now
          </Button>
        )}
        <span className="flex-1" />
        <MoreMenu
          label="Wake-up actions"
          items={() => [
            { kind: "act", label: runs ? "Hide runs" : "Last runs", onPick: () => setRuns(!runs) },
            ...(may && open && undoable(rule, mine, Date.now()) ? [{ kind: "act" as const, label: "Undo", onPick: () => void act((w) => api.restoreWakeup(w, rule.id)) }] : []),
            ...(may && open ? [{ kind: "act" as const, label: "Edit", onPick: onEdit }] : []),
            ...(may ? [{ kind: "line" as const }, { kind: "act" as const, label: "Delete…", danger: true, onPick: () => setDeleting(true) }] : []),
          ]}
        />
      </div>
      {deleting && (
        <Confirm
          title="Delete this wake-up?"
          confirm="Delete"
          danger
          onConfirm={() => {
            setDeleting(false);
            void act((w) => api.deleteWakeup(w, rule.id));
          }}
          onClose={() => setDeleting(false)}
        />
      )}
      {runs && <Runs rule={rule} />}
    </li>
  );
}

function Runs({ rule }: { rule: Wakeup }): ReactNode {
  const { store, state } = useApp();
  const auto = useAuto();
  const w = state.workspace?.id ?? "";
  const [runs, setRuns] = useState<WakeRun[] | { error: string } | null>(null);
  useEffect(() => {
    let live = true;
    store.client.automation.wakeRuns(w, rule.id).then(
      (read) => live && setRuns(read),
      (cause) => {
        if (ApiError.isApiError(cause) && cause.status === 401) return store.signedOut();
        if (live) setRuns({ error: errorText(cause) });
      },
    );
    return () => {
      live = false;
    };
  }, [store, w, rule.id, auto.ticks.get(rule.taskId)]);
  if (runs === null) return <Spinner />;
  if (!Array.isArray(runs)) return <p role="alert" className="text-xs text-danger">{runs.error}</p>;
  if (runs.length === 0) return <p className="text-xs text-faint">It has not woken anybody yet.</p>;
  return (
    <ul aria-label="Last runs" className="mt-1 flex flex-col gap-1 border-l border-edge pl-2">
      {runs.slice(0, 10).map((run) => (
        <li key={run.id} className="flex flex-wrap items-center gap-x-2 text-xs">
          <span className={run.status === "failed" ? "text-danger" : ""}>{RUN_WORD[run.status]}</span>
          <span className="text-faint">{wakeWords(run.queuedAt)}</span>
          {run.note !== null && <span className="min-w-0 text-muted wrap-anywhere">{run.note}</span>}
          {run.sessionId !== null && <OpenSession machineId={run.machineId} sessionId={run.sessionId} />}
        </li>
      ))}
    </ul>
  );
}
