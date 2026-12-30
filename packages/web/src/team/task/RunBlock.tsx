import { ArrowRightLeft, Copy, GitBranch, RotateCcw, ScrollText, Square, X } from "lucide-react";
import { ActionMenu, Button as KitButton, IconButton, Line, LineNote, Lines, Stack, Text, Inline, type MenuItem } from "@reemoat/ui";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, Icon, Spinner, TwoStep } from "../../ui/bits";
import { Markdown } from "../../ui/Markdown";
import { agentItems } from "../board/Assign";
import { useApp } from "../context";
import { useNow } from "../hooks";
import { movedOnWords, passesOn } from "../processes/model";
import { statusName } from "../statuses";
import { ago, AgentAvatar, copy, duration, useStatuses } from "../parts";
import { mayStop, rightsOf } from "../roles";
import { OpenSession } from "../session/OpenSession";
import { InSession } from "../session/RunLink";
import { foldRun, toolTitle } from "../steps";
import { runSummary } from "../../ui/tail";
import { stamp } from "./feed";
import { LogWindow } from "./LogWindow";
import { errorDetail, hasLog, plainWords, runLine } from "./model";
import { isActive, type Run } from "../types";
import { Steps } from "./Steps";
import { WaitingPlace } from "../usage/WaitingPlace";
import { droppedWords } from "../reasons";
import { machineName, TroubleLine, useTrouble } from "./trouble";
import { cutWords, wentOn } from "../reasons";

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

export function RunBlock({ run, answered = false, stoppedBy = null, inside = false }: { run: Run; answered?: boolean; /** Who stopped it, by name. */ stoppedBy?: string | null; /** Drawn in a thread's card. */ inside?: boolean }): ReactNode {
  const { store, state } = useApp();
  const statuses = useStatuses();
  const active = isActive(run);
  const rights = rightsOf(state.workspace?.role);
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [armed, setArmed] = useState(false);
  const [log, setLog] = useState(false);
  const now = useNow(run.status === "running");
  const agent = state.agents.find((one) => one.id === run.agentId);
  const events = state.events.get(run.id);
  const folded = useMemo(() => foldRun(events ?? [], !active), [events, active]);
  const rows = folded.rows;
  const took = run.startedAt === null ? null : (run.finishedAt ?? now) - run.startedAt;
  const task = state.tasks.find((one) => one.id === run.taskId);
  const at = task?.status;
  const left = active && passesOn(state.processes, state.projects, task?.projectId) && run.step != null && at !== undefined && at !== run.step ? run.step : null;

  useEffect(() => {
    void store.loadEvents(run.id);
  }, [store, run.id, run.lastEvent]);

  const hidden = all ? 0 : Math.max(0, rows.length - TAIL);
  // The run's own text repeats the words its events carry, so it is drawn only where none arrived.
  const answer = answered ? "" : folded.spoke ? folded.answer : active ? "" : (run.text ?? "");
  const cleared = run.logCleared ?? null;
  const movedTo = run.movedTo ?? null;
  const taker = state.agents.find((one) => one.id === (state.runs.get(run.taskId) ?? []).find((one) => one.id === movedTo)?.agentId)?.name;
  const retry = (fresh: boolean): void =>
    void store.act(async (w) => {
      await store.client.retryRun(w, run.id, fresh);
      await store.loadTask(run.taskId);
    });
  const last = rows.at(-1);
  const doing = last?.kind === "tool" ? toolTitle(last.title) : last?.kind === "group" ? runSummary(last.tally) : last?.kind === "text" ? plainWords(last.text) || null : null;
  const name = agent?.name ?? "Agent";
  const trouble = useTrouble()(run);
  const offline = trouble === null && agent?.online === false && run.status === "queued";
  const machine = machineName(state.machines, run.machineId);
  const went = wentOn(run, state.runs.get(run.taskId) ?? [], machine);
  const line = runLine(run, run.status === "running" ? doing : null, name, went, machine);
  const dropped = droppedWords(run.error?.code, name) !== null;
  const words = trouble !== null ? trouble.words : line.state === "stopped" && went === null && movedTo === null && stoppedBy !== null && !dropped ? `Stopped by ${stoppedBy}` : line.words;
  const detail = run.error === null || dropped || went !== null || cutWords(run.error.code) !== null ? null : errorDetail(run.error.message, line.words);
  const stoppable = active && mayStop(state.workspace?.role, state.me?.id, run, agent);
  const again = !active && line.state !== "done" && went === null && movedTo === null && rights.write && run.taskId !== "";

  return (
    <InSession machineId={run.machineId} sessionId={run.sessionId}>
      <div id={run.id}>
        <Lines inside={inside}>
          <Line
            tall
            {...(line.state === "failed" && { under: <span className="text-danger">{words}</span> })}
            lead={<AgentAvatar agent={agent} size={20} />}
            {...(rights.runDetails ? { onPress: () => setOpen(!open), expanded: open } : {})}
            title={
              <>
                <span className="max-w-[45%] shrink-0 truncate font-medium" title={name}>{name}</span>
                {line.state === "live" && trouble === null && <Spinner />}
                {line.state === "failed" && <Icon as={X} size={14} className="shrink-0 text-danger" />}
                {trouble === null && <span className={`min-w-0 text-xs ${open || went !== null ? "wrap-anywhere" : "truncate"} ${line.state === "failed" ? "hidden text-danger sm:inline" : "text-muted"}`} title={words}>{words}</span>}
              </>
            }
            end={
              <>
                <span className="text-2xs text-muted tabular-nums" title={took === null ? `Queued ${stamp(run.queuedAt)}` : `Started ${stamp(run.startedAt!)}`}>{took === null ? ago(run.queuedAt) : duration(took)}</span>
                {rights.runDetails && hasLog(run) && <IconButton icon={ScrollText} label="Full log" onClick={() => setLog(true)} />}
                {run.status === "queued" && rights.write && run.taskId !== "" && <GiveAway run={run} />}
                {stoppable && <IconButton icon={Square} label="Stop" disabled={run.cancelling} onClick={() => setArmed(true)} />}
                {again && <IconButton icon={RotateCcw} label="Retry" onClick={() => retry(false)} />}
              </>
            }
          />
          {armed && (
            <LineNote>
              <TwoStep
                armed
                onArm={setArmed}
                question="Stop this run? It cannot be resumed."
                act={{ label: "Stop", danger: true, icon: Square }}
                onAct={() => store.cancelRun(run.id)}
                disabled={run.cancelling}
                rest={null}
              />
            </LineNote>
          )}
          {run.status === "waiting_folder" && run.waiting != null && (
            <LineNote role="status" tone="fg">
              Waiting for <strong>{run.waiting.folder ?? "its folder"}</strong>
              {run.waiting.by === null ? "" : `, held by ${run.waiting.by}`}
            </LineNote>
          )}
          {trouble !== null && (
            <LineNote>
              <TroubleLine trouble={trouble} agent={agent} />
            </LineNote>
          )}
          {run.status === "queued" && !offline && trouble === null && <WaitingPlace className="px-4 py-2 text-xs" />}
          {offline && <LineNote>Waiting for its machine to come back online.</LineNote>}
          {left !== null && <LineNote role="status">{movedOnWords(statusName(statuses, left))}</LineNote>}
          {movedTo !== null && (
            <LineNote>
              <KitButton kind="quiet" size="sm" flush="start" onClick={() => store.box.point(run.taskId, { runId: movedTo })}>Handed to {taker ?? "another agent"}</KitButton>
            </LineNote>
          )}
          {run.handover != null && <Handover handover={run.handover} />}
          {!!run.repositories?.length && <Repositories all={run.repositories} />}
          {!open && !active && answer !== "" && (
            <LineNote tone="fg">
              <Markdown text={answer} finished breaks />
            </LineNote>
          )}
          {open && rights.runDetails && (
            <div className="px-4 py-3">
              {events === undefined ? (
                <Spinner />
              ) : rows.length === 0 && answer === "" ? (
                <p className="text-xs text-faint">{active ? "Nothing yet." : cleared !== null ? "The log was cleared." : "No steps were recorded."}</p>
              ) : (
                <>
                  {hidden > 0 && <KitButton kind="quiet" size="sm" flush="start" onClick={() => setAll(true)}>{`Show ${hidden} more`}</KitButton>}
                  <Steps rows={rows.slice(hidden)} />
                </>
              )}
              {detail !== null && movedTo === null && (
                <p className="mt-2 rounded-md bg-del px-3 py-2 text-xs text-fg wrap-anywhere">
                  <strong className="text-del-ink">{run.error!.code.replaceAll("_", " ")}</strong>: {detail}
                </p>
              )}
              {answer !== "" && (
                <div className="mt-2 text-sm wrap-anywhere">
                  <Markdown text={answer} finished breaks />
                </div>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-1 empty:hidden">
                {run.sessionId !== null && <OpenSession machineId={run.machineId} sessionId={run.sessionId} />}
                {!active && rights.write && run.taskId !== "" && (
                  <Button size="sm" tone="ghost" title="Retry without the earlier conversation" onClick={() => retry(true)}>
                    Start over
                  </Button>
                )}
              </div>
            </div>
          )}
        </Lines>
        {log && <LogWindow run={run} onClose={() => setLog(false)} />}
      </div>
    </InSession>
  );
}

/** A waiting run handed to another agent; the menu floats, since the card clips what is inside it. */
function GiveAway({ run }: { run: Run }): ReactNode {
  const { store, state } = useApp();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement | null>(null);
  const items: MenuItem[] = agentItems(state.agents, false)
    .slice(1)
    .filter((one) => one.value !== run.agentId)
    .map((one) => ({ kind: "act", label: one.label, mark: one.adornment, ...(one.disabled === true && { disabled: true }), ...(one.description != null && { hint: one.description }), onPick: () => void store.reassignRun(run, one.value) }));
  return (
    <>
      <IconButton ref={button} icon={ArrowRightLeft} label="Give to another agent" expanded={open} haspopup="menu" onClick={() => setOpen(!open)} />
      {open && <ActionMenu anchor={button} label="Give to another agent" items={items} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Each repository a run left in its folder: its branch, what is on it and what has not gone out. */
function Repositories({ all }: { all: NonNullable<Run["repositories"]> }): ReactNode {
  return (
    <LineNote>
      <Stack gap="xs">
      {all.map((one) => {
        const name = one.repository.split("/").slice(1).join("/") || one.repository;
        const { branch, commits } = one;
        const quiet = [commits > 0 && !one.pushed ? "not pushed" : "", one.uncommitted ? "uncommitted changes" : ""].filter(Boolean).join(" · ");
        return (
          <div key={one.repository}>
          <Inline gap="xs" wrap align="center">
            <Icon as={GitBranch} size={13} />
            <span className="min-w-0 wrap-anywhere" title={one.repository}>{name}</span>
            <span className="min-w-0 wrap-anywhere">
              {branch !== null && <code>{branch}</code>}
              <Text tone="muted">{`${branch === null ? "" : " · "}${commits} ${commits === 1 ? "commit" : "commits"}`}</Text>
            </span>
            {branch !== null && <IconButton icon={Copy} label={`Copy branch name of ${name}`} onClick={() => copy(branch, "Branch name")} />}
          </Inline>
          {quiet !== "" && <Text tone="faint" role="caption" as="p">{quiet}</Text>}
          </div>
        );
      })}
      </Stack>
    </LineNote>
  );
}

/** Where the work of a run in a copy went. */
function Handover({ handover }: { handover: NonNullable<Run["handover"]> }): ReactNode {
  const { branch, commits, leftovers, kept } = handover;
  if (branch === null && leftovers === null && kept === null) return null;
  return (
    <LineNote>
      {branch !== null && (
        <p className="flex flex-wrap items-center gap-x-2">
          <Icon as={GitBranch} size={13} className="text-muted" />
          <code className="min-w-0 wrap-anywhere">{branch}</code>
          <IconButton icon={Copy} label="Copy branch name" onClick={() => copy(branch, "Branch name")} />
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
    </LineNote>
  );
}
