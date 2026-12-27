import { ArrowRightLeft, ChevronRight, Copy, Eraser, GitBranch, RotateCcw, ScrollText, Square } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { Button, DangerButton, Dropdown, Icon, IconButton, Spinner, TwoStep } from "../../ui/bits";
import { Markdown } from "../../ui/Markdown";
import { WorkingMark } from "../../ui/Mark";
import { AgentName } from "../agents/AgentLink";
import { agentItems } from "../board/Assign";
import { useApp } from "../context";
import { useNow } from "../hooks";
import { movedOnWords, passesOn } from "../processes/model";
import { statusName } from "../statuses";
import { ago, AgentAvatar, copy, duration, Modal, useStatuses } from "../parts";
import { mayStop, rightsOf } from "../roles";
import { OpenSession } from "../session/OpenSession";
import { InSession } from "../session/RunLink";
import { GivenList } from "../skills/Given";
import { foldRun } from "../steps";
import { isActive, type Run } from "../types";
import { Steps } from "./Steps";
import { WaitingPlace } from "../usage/WaitingPlace";
import { runErrorWords } from "../usage/model";

const TaskAppCalls = lazy(() => import("../apps/TaskAppCalls").then((module) => ({ default: module.TaskAppCalls })));

export const RUN_WORD: Record<Run["status"], string> = {
  queued: "Queued",
  claimed: "Starting",
  waiting_folder: "Waiting for folder",
  running: "Working",
  succeeded: "Finished",
  failed: "Failed",
  cancelled: "Stopped",
};

const TAIL = 4;

export const CAUSE_WORD: Record<string, string> = {
  assign: "assigned",
  status: "moved out of the backlog",
  comment: "a comment",
  retry: "retried",
  blockers_done: "what it waited for is done",
  child_done: "subtasks are done",
  wakeup: "a wake-up",
  autopilot: "an autopilot",
  step: "handed on by the process",
};

export function RunBlock({ run, answered = false }: { run: Run; answered?: boolean }): ReactNode {
  const { store, state } = useApp();
  const statuses = useStatuses();
  const active = isActive(run);
  const rights = rightsOf(state.workspace?.role);
  const [open, setOpen] = useState(active);
  const [all, setAll] = useState(false);
  const [armed, setArmed] = useState(false);
  const [log, setLog] = useState(false);
  const [clearing, setClearing] = useState(false);
  const now = useNow(run.status === "running");
  const agent = state.agents.find((one) => one.id === run.agentId);
  const events = state.events.get(run.id);
  const folded = useMemo(() => foldRun(events ?? [], !active), [events, active]);
  const steps = folded.steps;
  const took = run.startedAt === null ? null : (run.finishedAt ?? now) - run.startedAt;
  const offline = agent?.online === false && run.status === "queued";
  const task = state.tasks.find((one) => one.id === run.taskId);
  const at = task?.status;
  const left = active && passesOn(state.processes, state.projects, task?.projectId) && run.step != null && at !== undefined && at !== run.step ? run.step : null;

  useEffect(() => {
    void store.loadEvents(run.id);
  }, [store, run.id, run.lastEvent]);

  const rows = folded.rows;
  const hidden = all ? 0 : Math.max(0, rows.length - TAIL);
  // The run's own text repeats the words its events carry, so it is drawn only where none arrived.
  const answer = answered ? "" : folded.spoke ? folded.answer : active ? "" : (run.text ?? "");
  const nth = run.try ?? run.attempt;
  const cleared = run.logCleared ?? null;
  const clearer = state.members.find((one) => one.userId === cleared?.by)?.name ?? "somebody";
  const readsWhole = rights.people || agent?.toolDetails !== "restricted" || agent.owner?.id === state.me?.id;
  const movedTo = run.movedTo ?? null;
  const taker = state.agents.find((one) => one.id === (state.runs.get(run.taskId) ?? []).find((one) => one.id === movedTo)?.agentId)?.name;
  const retry = (fresh: boolean): void =>
    void store.act(async (w) => {
      await store.client.retryRun(w, run.id, fresh);
      await store.loadTask(run.taskId);
    });

  return (
    <InSession machineId={run.machineId} sessionId={run.sessionId}>
      <div id={run.id} className="rounded-lg bg-surface">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2">
          <span className="flex min-w-0 items-center gap-2">
            <AgentAvatar agent={agent} size={22} />
            <AgentName agent={rights.write ? agent : undefined} fallback={agent?.name ?? "Agent"} className="truncate text-sm font-medium" />
          </span>
          <button type="button" aria-expanded={rights.runDetails ? open : undefined} disabled={!rights.runDetails} onClick={() => setOpen(!open)} className="tap flex min-h-8 min-w-0 flex-auto items-center gap-2 text-left">
            {rights.runDetails && <Icon as={ChevronRight} size={14} className={`text-faint transition-transform ${open ? "rotate-90" : ""}`} />}
            {run.status === "running" ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                <span className="text-live-ink"><WorkingMark /></span>
                {run.cancelling ? "Stopping" : "Working"}
              </span>
            ) : (
              <span className={`text-xs ${run.status === "failed" ? "font-medium text-danger" : "text-muted"}`}>{movedTo === null ? RUN_WORD[run.status] : "Handed over"}</span>
            )}
            <span className="truncate text-xs text-faint tabular-nums">
              {steps > 0 && `${steps} ${steps === 1 ? "step" : "steps"} · `}
              {took === null ? ago(run.queuedAt) : duration(took)}
              {run.cause !== undefined && run.cause !== "retry" && ` · ${CAUSE_WORD[run.cause] ?? run.cause.replaceAll("_", " ")}`}
              {nth > 1 && ` · try ${nth}`}
              {run.retryOf != null && " · a retry"}
              {(run.chain ?? 1) > 1 && ` · step ${run.chain} of a chain`}
            </span>
          </button>
          {active && mayStop(state.workspace?.role, state.me?.id, run, agent) && (
            <TwoStep
              armed={armed}
              onArm={setArmed}
              question="Stop this run? It cannot be resumed."
              act={{ label: "Stop", danger: true, icon: Square }}
              onAct={() => store.cancelRun(run.id)}
              disabled={run.cancelling}
              rest={
                <DangerButton icon={Square} size="sm" disabled={run.cancelling} onClick={() => setArmed(true)}>
                  Stop
                </DangerButton>
              }
            />
          )}
        </div>
        {run.status === "waiting_folder" && run.waiting != null && (
          <p role="status" className="border-t border-edge px-3 py-2 text-xs">
            Waiting for <strong>{run.waiting.folder}</strong>
            {run.waiting.by === null ? "" : `, held by ${run.waiting.by}`}
          </p>
        )}
        {run.status === "queued" && !offline && <WaitingPlace className="border-t border-edge px-3 py-2 text-xs" />}
        {left !== null && <p role="status" className="border-t border-edge px-3 py-2 text-xs text-muted">{movedOnWords(statusName(statuses, left))}</p>}
        {run.status === "cancelled" && run.cause === "step" && run.error !== null && !open && <p className="border-t border-edge px-3 py-2 text-xs text-muted">{runErrorWords(run.error)}</p>}
        {run.status === "queued" && rights.write && run.taskId !== "" && (
          <div className="border-t border-edge px-3 py-1.5">
            <Dropdown
              variant="chip"
              label="Give to another agent"
              items={agentItems(state.agents, false).slice(1).filter((one) => one.value !== run.agentId)}
              value=""
              onChange={(agentId) => void store.reassignRun(run, agentId)}
              trigger={
                <span className="inline-flex items-center gap-1.5 text-xs">
                  <Icon as={ArrowRightLeft} size={13} />
                  Give to another agent
                </span>
              }
            />
          </div>
        )}
        {movedTo !== null && (
          <p className="border-t border-edge px-3 py-2 text-xs text-muted">
            <button type="button" onClick={() => document.getElementById(movedTo)?.scrollIntoView({ block: "center" })} className="tap underline underline-offset-2 hover:text-fg">
              Handed to {taker ?? "another agent"}
            </button>
          </p>
        )}
        {cleared !== null && <p className="border-t border-edge px-3 py-2 text-xs text-muted">Log cleared by {clearer}, {ago(cleared.at)}.</p>}
        {run.handover != null && <Handover handover={run.handover} />}
        {open && rights.runDetails && (
          <div className="border-t border-edge px-3 py-2.5">
            {offline && <p className="mb-2 text-xs text-muted">Waiting for its machine to come back online.</p>}
            {events === undefined ? (
              <Spinner />
            ) : rows.length === 0 && answer === "" ? (
              <p className="text-xs text-faint">{active ? "Nothing yet." : cleared !== null ? "The log was cleared." : "No steps were recorded."}</p>
            ) : (
              <>
                {hidden > 0 && (
                  <button type="button" onClick={() => setAll(true)} className="tap mb-1.5 text-xs text-muted underline underline-offset-2 hover:text-fg">
                    Show {hidden} more
                  </button>
                )}
                <Steps rows={rows.slice(hidden)} />
              </>
            )}
            {run.error !== null && movedTo === null && (
              <p className="mt-2 rounded-md bg-del px-3 py-2 text-xs text-fg">
                <strong className="text-del-ink">{run.error.code.replaceAll("_", " ")}</strong>: {runErrorWords(run.error)}
              </p>
            )}
            {answer !== "" && (
              <div className="mt-2 text-sm wrap-anywhere">
                <Markdown text={answer} finished />
              </div>
            )}
            {run.given != null && <GivenList given={run.given} />}
            {run.taskId && (
              <Suspense fallback={null}>
                <TaskAppCalls taskId={run.taskId} runId={run.id} seen={run.lastEvent} />
              </Suspense>
            )}
            <div className="mt-2 flex flex-wrap gap-1">
              {run.sessionId !== null && <OpenSession machineId={run.machineId} sessionId={run.sessionId} />}
              {cleared === null && (
                <Button size="sm" tone="ghost" onClick={() => setLog(true)}>
                  <Icon as={ScrollText} size={13} />
                  Full log
                </Button>
              )}
              {!active && run.startedAt !== null && cleared === null && rights.write && readsWhole && run.taskId && (
                <TwoStep
                  armed={clearing}
                  onArm={setClearing}
                  question="Clear the log of this run? Its result stays; the steps are gone for good."
                  act={{ label: "Clear", danger: true, icon: Eraser }}
                  onAct={() => void store.clearLog(run.id)}
                  rest={
                    <Button size="sm" tone="ghost" onClick={() => setClearing(true)}>
                      <Icon as={Eraser} size={13} />
                      Clear the log
                    </Button>
                  }
                />
              )}
              {!active && rights.write && run.taskId && (
                <>
                  <Button size="sm" tone="ghost" onClick={() => retry(false)}>
                    <Icon as={RotateCcw} size={13} />
                    Retry
                  </Button>
                  {run.sessionId !== null && (
                    <Button size="sm" tone="ghost" title="Retry without the earlier conversation" onClick={() => retry(true)}>
                      Start over
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>
        )}
        {log && (
          <Modal title={`${agent?.name ?? "Agent"}, attempt ${run.attempt}`} wide onClose={() => setLog(false)}>
            <Steps rows={foldRun(events ?? [], false).rows} />
          </Modal>
        )}
      </div>
    </InSession>
  );
}

/** Where the work of a run in a copy went. */
function Handover({ handover }: { handover: NonNullable<Run["handover"]> }): ReactNode {
  const { branch, commits, leftovers, kept } = handover;
  if (branch === null && leftovers === null && kept === null) return null;
  return (
    <div className="border-t border-edge px-3 py-2 text-xs">
      {branch !== null && (
        <p className="flex flex-wrap items-center gap-x-2">
          <Icon as={GitBranch} size={13} className="text-muted" />
          <code className="min-w-0 wrap-anywhere">{branch}</code>
          <IconButton icon={Copy} label="Copy branch name" size="sm" onClick={() => copy(branch, "Branch name")} />
          <span className="text-muted">
            {commits} {commits === 1 ? "commit" : "commits"}
          </span>
        </p>
      )}
      {leftovers !== null && (
        <p className="text-muted wrap-anywhere">
          Uncommitted files are saved as <code>{leftovers}</code>
        </p>
      )}
      {kept !== null && (
        <p className="wrap-anywhere">
          The copy could not be handed over and is kept at <code>{kept}</code>
        </p>
      )}
    </div>
  );
}
