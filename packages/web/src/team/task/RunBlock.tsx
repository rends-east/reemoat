import { ChevronRight, ScrollText, Square } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Button, DangerButton, Icon, Spinner, TwoStep } from "../../ui/bits";
import { Markdown } from "../../ui/Markdown";
import { WorkingMark } from "../../ui/Mark";
import { useApp } from "../context";
import { useNow } from "../hooks";
import { ago, AgentAvatar, duration, Modal } from "../parts";
import { rightsOf } from "../roles";
import { foldRun } from "../steps";
import { isActive, type Run } from "../types";
import { Steps } from "./Steps";

export const RUN_WORD: Record<Run["status"], string> = {
  queued: "Queued",
  claimed: "Starting",
  running: "Working",
  succeeded: "Finished",
  failed: "Failed",
  cancelled: "Stopped",
};

const TAIL = 4;

export function RunBlock({ run }: { run: Run }): ReactNode {
  const { store, state } = useApp();
  const active = isActive(run);
  const rights = rightsOf(state.workspace?.role);
  const [open, setOpen] = useState(active);
  const [all, setAll] = useState(false);
  const [armed, setArmed] = useState(false);
  const [log, setLog] = useState(false);
  const now = useNow(run.status === "running");
  const agent = state.agents.find((one) => one.id === run.agentId);
  const events = state.events.get(run.id);
  const folded = useMemo(() => foldRun(events ?? [], !active), [events, active]);
  const steps = folded.steps;
  const took = run.startedAt === null ? null : (run.finishedAt ?? now) - run.startedAt;
  const offline = agent?.online === false && run.status === "queued";

  useEffect(() => {
    void store.loadEvents(run.id);
  }, [store, run.id, run.lastEvent]);

  const rows = folded.rows;
  const hidden = all ? 0 : Math.max(0, rows.length - TAIL);
  // The run's own text repeats the words its events carry, so it is drawn only where none arrived.
  const answer = folded.spoke ? folded.answer : active ? "" : (run.text ?? "");

  return (
    <div id={run.id} className="rounded-lg border border-edge bg-surface">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2">
        <button type="button" aria-expanded={rights.runDetails ? open : undefined} disabled={!rights.runDetails} onClick={() => setOpen(!open)} className="tap flex min-h-8 min-w-0 flex-1 items-center gap-2 text-left">
          {rights.runDetails && <Icon as={ChevronRight} size={14} className={`text-faint transition-transform ${open ? "rotate-90" : ""}`} />}
          <AgentAvatar agent={agent} size={22} />
          <span className="truncate text-sm font-medium">{agent?.name ?? "Agent"}</span>
          {run.status === "running" ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-brand">
              <WorkingMark />
              {run.cancelling ? "Stopping" : "Working"}
            </span>
          ) : (
            <span className={`text-xs ${run.status === "failed" ? "font-medium text-danger" : "text-muted"}`}>{RUN_WORD[run.status]}</span>
          )}
          <span className="truncate text-xs text-faint tabular-nums">
            {steps > 0 && `${steps} ${steps === 1 ? "step" : "steps"} · `}
            {took === null ? ago(run.queuedAt) : duration(took)}
          </span>
        </button>
        {active && rights.write && (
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
      {open && rights.runDetails && (
        <div className="border-t border-edge px-3 py-2.5">
          {offline && <p className="mb-2 text-xs text-muted">Waiting for its machine to come back online.</p>}
          {events === undefined ? (
            <Spinner />
          ) : rows.length === 0 && answer === "" ? (
            <p className="text-xs text-faint">{active ? "Nothing yet." : "No steps were recorded."}</p>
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
          {run.error !== null && (
            <p className="mt-2 rounded-md bg-del px-3 py-2 text-xs text-fg">
              <strong className="text-del-ink">{run.error.code.replaceAll("_", " ")}</strong>: {run.error.message}
            </p>
          )}
          {answer !== "" && (
            <div className="mt-2 text-sm wrap-anywhere">
              <Markdown text={answer} finished />
            </div>
          )}
          <div className="mt-2 flex gap-1">
            <Button size="sm" tone="ghost" onClick={() => setLog(true)}>
              <Icon as={ScrollText} size={13} />
              Full log
            </Button>
          </div>
        </div>
      )}
      {log && (
        <Modal title={`${agent?.name ?? "Agent"}, attempt ${run.attempt}`} wide onClose={() => setLog(false)}>
          <Steps rows={foldRun(events ?? [], false).rows} />
        </Modal>
      )}
    </div>
  );
}
