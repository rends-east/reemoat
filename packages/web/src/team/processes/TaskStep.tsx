import { RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { Button, Icon } from "../../ui/bits";
import { useApp } from "../context";
import { useStatuses } from "../parts";
import { rightsOf } from "../roles";
import type { Run, Task } from "../types";
import { useStatusName, useStepWords } from "./hooks";
import { defaultNext, PROBLEM_WORDS, processFor, skippedReason, skippedWords, STATE_WORDS, stepState } from "./model";

/** The step the task is in: who has it, how that went, and for its member what to do. */
export function TaskStep({ task, runs }: { task: Task; runs: Run[] }): ReactNode {
  const { state, ui } = useApp();
  const statuses = useStatuses();
  const name = useStatusName();
  const process = processFor(state.processes, state.projects, task.projectId);
  const step = task.projectId === null ? undefined : process?.steps.find((one) => one.status === task.status);
  const words = useStepWords(task.projectId, step);
  if (process === undefined || step === undefined || step.handler.type === "none") return null;
  const reason = skippedReason(state.talk.get(task.id) ?? [], task.status);
  const held = stepState(step, task, runs, reason !== null);
  const writes = rightsOf(state.workspace?.role).write;
  const project = state.projects.find((one) => one.id === task.projectId);
  const lead = step.handler.type === "project_lead";
  const member = step.handler.type === "member" || (lead && project?.leadType === "person");
  const mine = member && task.personId === state.me?.id;
  const next = step.next ?? defaultNext(statuses, process.steps.map((one) => one.status), task.status);
  const back = step.back;
  return (
    <section aria-label="Process step" className="mt-4 rounded-lg border border-edge px-3 py-2">
      <p className="text-sm">
        <span className="font-semibold">{name(task.status)}</span>
        <span className="text-muted"> in {process.name}{words === null ? "" : `, handed to ${words}`}</span>
      </p>
      {held !== "none" && (
        <p role="status" className="text-xs text-muted">
          {mine ? "This step is yours." : member && held === "held" ? "No run: a person has this step." : STATE_WORDS[held]}
          {reason !== null && ` Why: ${skippedWords(reason)}.`}
        </p>
      )}
      {step.problem !== null && <p className="text-xs text-danger">{PROBLEM_WORDS[step.problem]}</p>}
      {mine && step.instructions !== "" && <p className="mt-1 text-sm whitespace-pre-wrap wrap-anywhere">{step.instructions}</p>}
      {writes && (
        <div className="mt-2 flex flex-wrap gap-2">
          {mine && !step.byInstructions && next !== null && <Button size="sm" tone="primary" onClick={() => ui.change(task, { status: next })}>Move to {name(next)}</Button>}
          {mine && back !== undefined && <Button size="sm" onClick={() => ui.change(task, { status: back })}>Send back to {name(back)}</Button>}
          {!mine && (
            <Button size="sm" onClick={() => ui.change(task, { enterStep: true })}>
              <Icon as={RotateCcw} size={13} />
              Run this step again
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
