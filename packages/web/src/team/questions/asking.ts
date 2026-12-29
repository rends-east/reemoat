import { useEffect, useSyncExternalStore } from "react";
import { rightsOf } from "../roles";
import type { TeamState } from "../store";
import type { TimelineEntry } from "../types";

let waiting = 0;
const listeners = new Set<() => void>();
const tell = (): void => listeners.forEach((one) => one());

/** While a question to the reader stands unanswered, "Answer" is the view's main act and a composer's Send steps down. */
export function useAsking(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    waiting += 1;
    tell();
    return () => {
      waiting -= 1;
      tell();
    };
  }, [active]);
}

export function useIsAsking(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => waiting > 0,
  );
}

/** Who may answer is who may start the agent; who may dismiss is them too, or any member once the agent is gone. */
export function mayOnQuestion(state: Pick<TeamState, "workspace" | "agents">, agentId: string): { answer: boolean; dismiss: boolean } {
  const writes = rightsOf(state.workspace?.role).write;
  const agent = state.agents.find((one) => one.id === agentId);
  const gone = agent === undefined || agent.archived === true;
  const answer = writes && !gone && agent.may?.start !== false;
  return { answer, dismiss: answer || (writes && gone) };
}

/** The newest comment of a task whose question this person may answer. */
export function openQuestion(state: Pick<TeamState, "workspace" | "agents">, entries: readonly TimelineEntry[] | undefined): string | undefined {
  const open = (entries ?? []).flatMap((one) => (one.type === "comment" && one.comment.question?.state === "open" && !one.comment.deleted && mayOnQuestion(state, one.comment.question.agentId).answer ? [one.comment] : []));
  return open.sort((a, b) => b.createdAt - a.createdAt)[0]?.id;
}
