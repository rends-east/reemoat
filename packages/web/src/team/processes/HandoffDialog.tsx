import type { TeamStepHandoff } from "@reemoat/protocol";
import { Play } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button, Disclosure, Icon } from "../../ui/bits";
import { CHECKBOX } from "../../ui/kit/Field";
import { Modal } from "../parts";
import { mayStop } from "../roles";
import { statusName } from "../statuses";
import type { TeamStore } from "../store";
import { isActive, type Task } from "../types";

/** Before a move that hands a task on: who gets it, why, and what becomes of the runs before it. */
export function HandoffDialog({
  store, task, handoff, again, make, onClose,
}: {
  store: TeamStore;
  task: Task;
  handoff: Extract<TeamStepHandoff, { handoff: true }>;
  again: boolean;
  make: (start: boolean, stopPrevious?: boolean) => void;
  onClose: () => void;
}): ReactNode {
  const state = store.get();
  const [stop, setStop] = useState(true);
  const { type, id } = handoff.handler;
  const agent = state.agents.find((one) => one.id === (type === "squad" ? state.squads.find((squad) => squad.id === id)?.leaderId : id));
  const who =
    type === "member"
      ? (state.members.find((one) => one.userId === id)?.name ?? "A member")
      : type === "squad"
        ? `the squad ${state.squads.find((one) => one.id === id)?.name ?? ""}, led by ${agent?.name ?? "its leader"}`
        : (agent?.name ?? "An agent");
  const step = statusName(state.statuses, handoff.to);
  const runs = handoff.previousRuns.length;
  const live = (state.runs.get(task.id) ?? (task.run === null ? [] : [task.run])).filter((run) => isActive(run) && run.agentId === task.agentId);
  const stoppable = live.every((run) => mayStop(state.workspace?.role, state.me?.id, run, state.agents.find((one) => one.id === run.agentId)));
  const go = (start: boolean): void => {
    onClose();
    make(start, runs > 0 && stoppable && stop);
  };
  return (
    <Modal
      title={again ? "Run this step again?" : `Move to ${step}?`}
      onClose={onClose}
      footer={
        <>
          <Button size="sm" onClick={onClose}>Cancel</Button>
          {type !== "member" && <Button size="sm" onClick={() => go(false)}>Without starting</Button>}
          <Button size="sm" tone="primary" onClick={() => go(true)}>
            {type !== "member" && <Icon as={Play} size={14} />}
            {type === "member" ? "Move" : "Start"}
          </Button>
        </>
      }
    >
      <p className="text-sm">
        <strong>{task.title}</strong> goes to {who}
        {type === "member" ? ". No run starts." : ", who starts working on it."}
      </p>
      <p className="mt-1 text-sm text-muted">
        The process {handoff.processName} hands a task {again ? `in ${step}` : `that enters ${step}`} to them.
      </p>
      {agent?.online === false && <p className="mt-1 text-sm text-muted">Its machine is offline, so the run waits in the queue.</p>}
      {runs > 0 && !stoppable && <p className="mt-3 text-sm text-muted">The run before goes on: you may not stop it.</p>}
      {runs > 0 && stoppable && (
        <label className="mt-3 flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" className={CHECKBOX} checked={stop} onChange={(event) => setStop(event.target.checked)} />
          {runs === 1 ? "Stop the previous run" : `Stop the ${runs} previous runs`}
        </label>
      )}
      <Disclosure first label="What they are told">
        <pre tabIndex={0} aria-label="What they are told" className="max-h-60 overflow-auto rounded-md bg-raised p-bar-3 text-xs whitespace-pre-wrap wrap-anywhere">{handoff.brief}</pre>
      </Disclosure>
    </Modal>
  );
}
