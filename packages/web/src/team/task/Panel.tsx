import { IconButton, SideSections } from "@reemoat/ui";
import { Plus } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useAuto } from "../automation/hooks";
import { Retry } from "../automation/Fields";
import { TaskChildDone } from "../automation/ChildDone";
import { WakeForm } from "../automation/WakeForm";
import { WakeRow } from "../automation/Wakeups";
import type { Wakeup } from "../automation/types";
import { useApp } from "../context";
import { LinkPull } from "../git/LinkPull";
import { PullsSection, usePulls } from "../git/PullsBlock";
import { blockTitle } from "../git/model";
import { LaunchesSection, useLaunches } from "../launches/LaunchesSection";
import { rightsOf } from "../roles";
import { closed } from "../ties";
import type { Run, Task } from "../types";
import { QuickRows } from "../chat/QuickRows";
import { Fold, useFold } from "./Fold";
import { standingSections } from "./model";
import { Created, Props } from "./Props";
import { RunLog } from "./RunLog";
import { Relations, type Relation } from "./Relations";

/** The wake-ups held for a task, read again as its status moves. */
function useWakeups(task: Task): Wakeup[] | "failed" {
  const { store } = useApp();
  const auto = useAuto();
  useEffect(() => void store.automation.loadWakeups(task.id), [store, task.id, task.status]);
  return auto.wakeups.get(task.id) ?? [];
}

/** Everything about a task that is not its words: one section a kind, only where there is something in it. */
export function TaskPanel({ task, runs, seen, onAssign, onRun }: { task: Task; runs: Run[]; seen: Set<string>; onAssign: (agentId: string) => void; onRun: (run: Run) => void }): ReactNode {
  const { store, state } = useApp();
  const writes = rightsOf(state.workspace?.role).write;
  const open = !closed(task);
  const wakeups = useWakeups(task);
  const pulls = usePulls(task);
  const launches = useLaunches(task.id);
  const [form, setForm] = useState<{ old: Wakeup | null } | null>(null);
  const [linking, setLinking] = useState(false);
  const [relation, setRelation] = useState<Relation | null>(null);
  const [, unfold] = useFold("wakeups");
  const linkable = writes && state.workspace?.github?.sidebar !== false;
  // The rule for finished subtasks stands with the wake-ups of a task that has some.
  const parent = state.workspace?.childDone !== undefined && state.tasks.some((one) => one.parentId === task.id);
  const stands = standingSections({
    wakeups: (wakeups === "failed" ? 1 : wakeups.length) + (parent ? 1 : 0),
    launches: launches === null ? 0 : 1,
    pulls: pulls === null ? 0 : pulls.pulls.length,
    runs: runs.length,
  });
  const add = (): void => {
    unfold(true);
    setForm({ old: null });
  };

  return (
    <SideSections>
      <Props
        task={task}
        runs={runs}
        seen={seen}
        onAssign={onAssign}
        onWakeup={writes && open ? add : null}
        onLink={linkable ? () => setLinking(true) : null}
        onRelation={(kind) => {
          if (kind !== "duplicate") seen.add(kind);
          setRelation(kind);
        }}
      />
      {writes && <QuickRows taskId={task.id} />}
      <Relations key={`relations:${task.id}`} task={task} asked={seen.has("waits") || seen.has("blocks")} wanted={relation} onOpened={() => setRelation(null)} />
      {stands.includes("wakeups") && (
        <Fold id="wakeups" title="Wake-ups" act={writes && open ? <IconButton icon={Plus} label="Add a wake-up" onClick={add} /> : undefined}>
          {wakeups === "failed" ? (
            <Retry onRetry={() => void store.automation.loadWakeups(task.id)}>The wake-ups did not load.</Retry>
          ) : (
            wakeups.map((rule) => <WakeRow key={rule.id} task={task} rule={rule} onEdit={() => setForm({ old: rule })} />)
          )}
          {parent && <TaskChildDone taskId={task.id} writes={writes && open} />}
        </Fold>
      )}
      {stands.includes("launches") && launches !== null && <LaunchesSection key={`launches:${task.id}`} taskId={task.id} read={launches} />}
      {stands.includes("pulls") && pulls !== null && <PullsSection key={`pulls:${task.id}`} task={task} held={pulls} onLink={() => setLinking(true)} />}
      {stands.includes("runs") && <RunLog key={`runs:${task.id}`} task={task} runs={runs} onPick={onRun} />}
      <Created task={task} />
      {form !== null && <WakeForm task={task} old={form.old} readOnly={form.old !== null && (!writes || !form.old.may.change || !open)} onClose={() => setForm(null)} />}
      {linking && <LinkPull taskId={task.id} merge={pulls !== null && blockTitle(pulls.pulls) === "Merge requests"} onClose={() => setLinking(false)} />}
    </SideSections>
  );
}
