import type { ReactNode } from "react";
import { Button } from "../../ui/bits";
import { useApp } from "../context";
import { useStatuses } from "../parts";
import { rightsOf } from "../roles";
import type { Run, Task } from "../types";
import { useStatusName, useStepWords } from "./hooks";
import { defaultNext, problemWords, processFor, skippedReason, skippedWords, STATE_WORDS, stepState } from "./model";

/** The step of its project's process a task is in, where somebody or something handles it. */
export function useStep(task: Task | undefined, runs: readonly Run[]) {
  const { state, ui } = useApp();
  const statuses = useStatuses();
  const name = useStatusName();
  const process = processFor(state.processes, state.projects, task?.projectId ?? null);
  const step = task === undefined || task.projectId === null ? undefined : process?.steps.find((one) => one.status === task.status);
  const words = useStepWords(task?.projectId ?? null, step);
  if (task === undefined || process === undefined || step === undefined || step.handler.type === "none") return null;
  const reason = skippedReason(state.talk.get(task.id) ?? [], task.status);
  const held = stepState(step, task, runs, reason !== null);
  const writes = rightsOf(state.workspace?.role).write;
  const project = state.projects.find((one) => one.id === task.projectId);
  const lead = step.handler.type === "project_lead";
  const member = step.handler.type === "member" || (lead && project?.leadType === "person");
  const mine = member && task.personId === state.me?.id;
  const next = step.next ?? defaultNext(statuses, process.steps.map((one) => one.status), task.status);
  const title = `${name(task.status)} in ${process.name}${words === null ? "" : `, handed to ${words}`}`;
  const again = writes && !mine ? (): void => ui.change(task, { enterStep: true }) : null;
  return { process, step, words, reason, held, writes, member, mine, next, title, again, name };
}

/** In the body only when the step is yours or has a problem. */
export function TaskStep({ task, runs }: { task: Task; runs: Run[] }): ReactNode {
  const { ui } = useApp();
  const held = useStep(task, runs);
  if (held === null || (!held.mine && held.step.problem === null && held.reason === null)) return null;
  const { step, process, words, reason, mine, member, writes, next, name } = held;
  const back = step.back;
  return (
    <section aria-label="Process step" className="mt-4 rounded-lg bg-surface px-3 py-2">
      <p className="text-sm">
        <span className="font-semibold">{name(task.status)}</span>
        <span className="text-muted"> in {process.name}{words === null ? "" : `, handed to ${words}`}</span>
      </p>
      {held.held !== "none" && (
        <p role="status" className="text-xs text-muted">
          {mine ? "This step is yours." : member && held.held === "held" ? "No run: a person has this step." : STATE_WORDS[held.held]}
          {reason !== null && ` Why: ${skippedWords(reason)}.`}
        </p>
      )}
      {step.problem !== null && <p className="text-xs text-danger">{problemWords(step.problem, held.words)}</p>}
      {mine && step.instructions !== "" && <p className="mt-1 text-sm whitespace-pre-wrap wrap-anywhere">{step.instructions}</p>}
      {writes && mine && (
        <div className="mt-2 flex flex-wrap gap-2">
          {!step.byInstructions && next !== null && <Button size="sm" tone="primary" onClick={() => ui.change(task, { status: next })}>Move to {name(next)}</Button>}
          {back !== undefined && <Button size="sm" onClick={() => ui.change(task, { status: back })}>Send back to {name(back)}</Button>}
        </div>
      )}
    </section>
  );
}
