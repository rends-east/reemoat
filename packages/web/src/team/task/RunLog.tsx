import { mayStart } from "../agents/model";
import { useTrouble, machineName } from "./trouble";
import { wentOn } from "../reasons";
import { Badge, Confirm, IconButton, SideNote, SideRow, SideSection, Text } from "@reemoat/ui";
import { zoneOf } from "../prefs";
import { Ban, Check, Play, Maximize2, RotateCcw, ScrollText, Square, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Icon } from "../../ui/bits";
import { useApp } from "../context";
import { useNow } from "../hooks";
import { AgentAvatar, duration, useStatuses } from "../parts";
import { mayStop, rightsOf } from "../roles";
import { statusName } from "../statuses";
import { isActive, type Run, type Task } from "../types";
import { RunsDialog } from "../usage/TaskUsage";
import { money } from "../usage/model";
import { useFold } from "./Fold";
import { LogWindow } from "./LogWindow";
import { placeOf } from "./feed";
import { branchLines, costCell, hasLog, panelRuns, runLine, runReason, runSums, runTokens, startedBy, startedWhole, stoppedBy, tokenCell } from "./model";

/** What the comment that started a run said, where it is held. */
export function useSaid(task: Task): (run: Run) => string | null {
  const { state } = useApp();
  return (run) => {
    const id = run.triggerCommentId ?? run.commentIds?.[0];
    const found = (state.talk.get(task.id) ?? []).find((one) => one.type === "comment" && one.comment.id === id);
    return found?.type === "comment" ? found.comment.text : null;
  };
}

/** Who took a run back, by name; null where the history does not say. */
export function useStopper(taskId: string): (runId: string) => string | null {
  const { state } = useApp();
  return (runId) => {
    const actor = stoppedBy(runId, state.talk.get(taskId) ?? []);
    if (actor === null) return null;
    return (actor.type === "agent" ? state.agents.find((one) => one.id === actor.id)?.name : state.members.find((one) => one.userId === actor.id)?.name) ?? null;
  };
}

/** One tooltip a row: what started the run, whole, then what the row does not say. */
function rowHint(whole: string, run: Run, agent: string, now: number, money: boolean): string {
  const tokens = money ? runTokens(run) : null;
  const models = (run.usage?.models ?? []).map((one) => one.model).filter((one) => one !== "");
  const facts = [
    agent,
    run.startedAt === null ? "" : duration((run.finishedAt ?? now) - run.startedAt),
    new Date(run.startedAt ?? run.queuedAt).toLocaleString("en", { dateStyle: "medium", timeStyle: "short", timeZone: zoneOf() }),
    tokens === null ? "" : `${tokenCell(tokens)} tokens`,
    ...models,
  ]
    .filter((one) => one !== "")
    .join(" · ");
  return `${whole}\n${facts}`;
}

const STATE_ICON = { done: Check, failed: X, stopped: Ban } as const;

export function RunLog({ task, runs, onPick }: { task: Task; runs: Run[]; onPick: (run: Run) => void }): ReactNode {
  const { store, state } = useApp();
  const statuses = useStatuses();
  const said = useSaid(task);
  const stopper = useStopper(task.id);
  const rights = rightsOf(state.workspace?.role);
  const [open, setOpen] = useFold("runs");
  const [all, setAll] = useState(false);
  const [full, setFull] = useState(false);
  const [log, setLog] = useState<Run | null>(null);
  const [stopping, setStopping] = useState<Run | null>(null);
  const now = useNow(runs.some((run) => run.status === "running"));
  const active = runs.filter(isActive).length;
  const troubled = useTrouble();
  const sum = runSums(runs);
  const { shown, more } = panelRuns(runs, all);
  const branches = branchLines(runs);

  const logs = rights.runDetails && shown.some(hasLog);

  const goTo = (run: Run): void => {
    const entries = state.talk.get(task.id) ?? [];
    const place = placeOf(run, entries);
    // Closes the preview's drawer; a run drawn as a comment has no line of its own, which the focus below finds.
    onPick(run);
    store.box.point(task.id, place);
  };
  const retry = (run: Run): void =>
    void store.act(async (w) => {
      await store.client.retryRun(w, run.id, false);
      await store.loadTask(run.taskId);
    });

  return (
    <>
      <SideSection
        title="Run log"
        count={runs.length}
        open={open}
        onToggle={() => setOpen(!open)}
        act={
          <>
            {!open && active > 0 ? (
              <Badge tone="live">{`${active} active`}</Badge>
            ) : (
              rights.write &&
              sum.costUsd !== null && (
                <Text role="caption" tone="muted">
                  <span className="tabular-nums" title={sum.priced < sum.finished ? `Price known for ${sum.priced} of ${sum.finished} runs` : "Spent"}>{`${money(sum.costUsd)}${sum.priced < sum.finished ? "+" : ""}`}</span>
                </Text>
              )
            )}
            <IconButton icon={Maximize2} label="Expand the run log" onClick={() => setFull(true)} />
          </>
        }
      >
        {shown.map((run) => {
          const agent = state.agents.find((one) => one.id === run.agentId);
          const name = agent?.name ?? "Agent";
          const words = startedBy(run, said(run), (key) => statusName(statuses, key));
          const machine = machineName(state.machines, run.machineId);
          const went = wentOn(run, runs, machine);
          const line = runLine(run, null, name, went, machine);
          const trouble = troubled(run);
          const live = isActive(run);
          const reason = trouble === null ? runReason(run, stopper(run.id), name, went, machine) : trouble.then === null ? trouble.words : `${trouble.words}. ${trouble.then}`;
          const why = reason === null ? null : `${name} · ${reason}`;
          const logged = rights.runDetails && hasLog(run);
          const left = branches.get(run.id);
          const stops = live && mayStop(state.workspace?.role, state.me?.id, run, agent);
          const again = (run.status === "failed" || run.status === "cancelled") && run.movedTo == null && went === null && rights.write && run.taskId !== "";
          const cost = rights.write ? costCell(run.usage?.costUsd) : "";
          const elapsed = run.startedAt === null ? line.words : duration(now - run.startedAt);
          return (
            <SideRow
              key={run.id}
              mark={<AgentAvatar agent={agent} size={16} />}
              title={words}
              label={`${name}, ${words}, ${trouble?.words ?? line.words}`}
              hint={rowHint(startedWhole(run, said(run), (key) => statusName(statuses, key)), run, name, now, rights.write)}
              {...(left === undefined ? {} : { line: <span title={left.title}>{left.line}</span> })}
              {...(why === null ? {} : { sub: <span title={why}>{why}</span>, subTone: line.state === "failed" ? "danger" : "muted" })}
              onPress={() => goTo(run)}
              end={
                live ? (
                  <span className={run.status === "queued" || trouble !== null ? "" : "text-live-ink"}>{trouble !== null ? (trouble.kind === "away" ? "Away" : "Held") : run.status === "queued" ? "Queued" : elapsed}</span>
                ) : (
                  <>
                    <Text role="caption" tone={line.state === "failed" ? "danger" : "muted"}>
                      <span role="img" aria-label={line.words} className="flex">
                        <Icon as={STATE_ICON[line.state as keyof typeof STATE_ICON] ?? Square} size={12} />
                      </span>
                    </Text>
                    <span>{cost}</span>
                  </>
                )
              }
              {...(stops
                ? {
                    acts: (
                      <>
                        {trouble?.kind === "held" && agent !== undefined && mayStart(agent) && (
                          <IconButton icon={Play} label="Try now" onClick={() => void store.act(async (w) => store.agentSaid(await store.client.agent.release(w, agent.id)))} />
                        )}
                        <IconButton icon={Square} label="Stop" disabled={run.cancelling} onClick={() => setStopping(run)} />
                      </>
                    ),
                  }
                : again
                  ? { acts: <IconButton icon={RotateCcw} label="Retry" onClick={() => retry(run)} /> }
                  : {})}
              {...(logged
                ? { last: <IconButton icon={ScrollText} label="Full log" onClick={() => setLog(run)} /> }
                : logs
                  ? { last: <span aria-hidden="true" className="hidden w-8 [@media(pointer:coarse)]:block" /> }
                  : {})}
            />
          );
        })}
        {more > 0 && <SideNote onPress={() => setAll(!all)}>{all ? "Show fewer" : `Show ${more} more`}</SideNote>}
      </SideSection>
      {full && <RunsDialog task={task} runs={runs} onClose={() => setFull(false)} />}
      {log !== null && <LogWindow run={log} onClose={() => setLog(null)} />}
      {stopping !== null && (
        <Confirm
          title="Stop this run?"
          confirm="Stop"
          danger
          onClose={() => setStopping(null)}
          onConfirm={() => {
            void store.cancelRun(stopping.id);
            setStopping(null);
          }}
        >
          <Text role="body">It cannot be resumed.</Text>
        </Confirm>
      )}
    </>
  );
}
