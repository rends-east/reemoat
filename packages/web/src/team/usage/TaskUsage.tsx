import { droppedWords, wentOn, wentShort } from "../reasons";
import { machineName, useTrouble } from "../task/trouble";
import { Caption, Dialog, DialogBody, DialogHead, Figures, IconButton, Part, RunLine, RunLines, Stat } from "@reemoat/ui";
import { RotateCcw } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useApp } from "../context";
import { useNow } from "../hooks";
import { duration, useStatuses } from "../parts";
import { rightsOf } from "../roles";
import { statusName } from "../statuses";
import { clockWords } from "../prefs";
import { dayWords, localDay } from "../ties";
import { isActive, type Run, type Task } from "../types";
import { agentShares, cachedWords, hasLog, modelShares, runCostCell, runCounts, runDays, runSums, runTokens, spentCell, shortModel, startedBy, startedWhole, tokenCell } from "../task/model";
import { LogWindow } from "../task/LogWindow";
import { useSaid } from "../task/RunLog";
import { NumberTable } from "./Chart";
import { costHint, costOf, countWords, ESTIMATE_HINT, estimatedLine, sumMoney, timeWords, TOKEN_KINDS } from "./model";

const dayName = (day: string, now: number): string => (day === localDay(now) ? "Today" : day === localDay(now - 86_400_000) ? "Yesterday" : dayWords(day));

export function RunsDialog({ task, runs, onClose }: { task: Task; runs: Run[]; onClose: () => void }): ReactNode {
  const { store, state } = useApp();
  const statuses = useStatuses();
  const said = useSaid(task);
  const rights = rightsOf(state.workspace?.role);
  const [log, setLog] = useState<Run | null>(null);
  const now = useNow(runs.some((run) => run.status === "running"));
  const sum = runSums(runs);
  const troubled = useTrouble();
  const agents = agentShares(runs);
  const models = modelShares(runs);
  const counts = runCounts(sum);
  const cached = cachedWords(sum.tokens);
  const agentName = (id: string): string => state.agents.find((one) => one.id === id)?.name ?? "Agent";
  const went = (run: Run): string | null => wentOn(run, runs, machineName(state.machines, run.machineId));
  const again = (run: Run): boolean => went(run) === null && (run.status === "failed" || run.status === "cancelled") && run.movedTo == null && rights.write && run.taskId !== "";
  const retry = (run: Run): void =>
    void store.act(async (w) => {
      await store.client.retryRun(w, run.id, false);
      await store.loadTask(run.taskId);
    });

  const row = (run: Run): ReactNode => {
    const words = startedBy(run, said(run), (key) => statusName(statuses, key));
    const agent = agentName(run.agentId);
    const model = (run.usage?.models ?? []).map((one) => one.model).filter((one) => one !== "").map(shortModel).join(", ");
    const took = run.startedAt === null ? null : duration((run.finishedAt ?? now) - run.startedAt);
    const how =
      troubled(run) !== null ? (troubled(run)!.kind === "away" ? "Away" : "Held") : went(run) !== null ? wentShort(went(run)!) : run.status === "failed" ? "Failed" : run.status === "cancelled" ? (droppedWords(run.error?.code, agent) === null ? "Stopped" : "Dropped") : run.status === "queued" ? "Queued" : run.status === "waiting_folder" ? "Waiting" : isActive(run) ? `Working${took === null ? "" : ` ${took}`}` : (took ?? "—");
    const time = clockWords(run.startedAt ?? run.queuedAt);
    return (
      <RunLine
        key={run.id}
        time={time}
        words={words}
        whole={[startedWhole(run, said(run), (key) => statusName(statuses, key)), went(run), rights.write && costOf(run.usage)?.estimated === true ? ESTIMATE_HINT : null].filter(Boolean).join(". ")}
        agent={agent}
        model={model}
        how={how}
        tone={run.status === "failed" && went(run) === null ? "danger" : isActive(run) && run.status !== "queued" ? "live" : "muted"}
        tokens={rights.write ? tokenCell(runTokens(run)) : ""}
        cost={rights.write ? runCostCell(run.usage) : ""}
        label={`Full log: ${agent}, ${words}, ${went(run) ?? how}`}
        {...(rights.runDetails && hasLog(run) ? { onPress: () => setLog(run) } : {})}
        {...(again(run) ? { act: <IconButton size="xs" icon={RotateCcw} label="Retry" onClick={() => retry(run)} /> } : {})}
      />
    );
  };

  return (
    <>
      <Dialog title="Runs" width="lg" tall onClose={onClose}>
        <DialogHead />
        <DialogBody>
          <Caption words={`${task.key} · ${task.title}`} />
          <Figures across={rights.write ? 4 : 2}>
            {rights.write && (
              <Stat
                label="Cost"
                value={sum.costUsd === null ? "—" : <span title={costHint({ ...sum, runs: sum.finished })}>{sumMoney(sum.costUsd, sum)}</span>}
                note={estimatedLine(sum) ?? undefined}
              />
            )}
            {rights.write && <Stat label="Tokens" value={tokenCell(sum.tokens)} note={cached ?? undefined} />}
            <Stat label="Run time" value={timeWords(sum.seconds)} />
            <Stat label="Runs" value={sum.runs} note={counts === "" ? undefined : counts.replace(/(\d) /g, "$1\u00a0")} />
          </Figures>
          {rights.write && agents.length > 1 && (
            <Part title="By agent">
              <NumberTable
                label="By agent"
                head={["Agent", "Runs", "Tokens", "Cost", "Share"]}
                rows={agents.map((one) => [agentName(one.id), String(one.runs), tokenCell(one.tokens), <span title={costHint({ ...one, runs: one.finished })} className="whitespace-nowrap">{spentCell(one.costUsd, one.estimatedUsd)}</span>, one.share === null ? "—" : `${one.share}%`])}
              />
            </Part>
          )}
          {rights.write && models.length > 1 && (
            <Part title="By model">
              <NumberTable
                label="Tokens by model"
                head={["Model", ...TOKEN_KINDS.map((one) => one.name)]}
                rows={models.map((one) => [shortModel(one.model), ...TOKEN_KINDS.map((kind) => countWords(one.tokens[kind.key]))])}
              />
            </Part>
          )}
          {runDays(runs, localDay).map((day) => (
            <Part
              key={day.day}
              title={[dayName(day.day, now), `${day.runs.length} ${day.runs.length === 1 ? "run" : "runs"}`, day.seconds > 0 ? timeWords(day.seconds) : "", rights.write && day.costUsd !== null ? sumMoney(day.costUsd, day) : ""].filter((one) => one !== "").join(" · ")}
            >
              <RunLines>{day.runs.map(row)}</RunLines>
            </Part>
          ))}
        </DialogBody>
      </Dialog>
      {log !== null && <LogWindow run={log} onClose={() => setLog(null)} />}
    </>
  );
}
