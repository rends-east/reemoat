/** Choosing many tasks and saying what became of them; no React, so the checks can run it. */
import type { BatchChange, BatchResult } from "../api";

export const BATCH_MAX = 500;

/** From one card to another in the order they are drawn, both ends included. */
export function rangeOf(order: readonly string[], anchor: string, to: string): string[] {
  const a = order.indexOf(anchor);
  const b = order.indexOf(to);
  if (b < 0) return [];
  if (a < 0) return [to];
  return order.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/** The selection without what is gone; the same set where nothing left it. */
export function kept(selected: ReadonlySet<string>, present: ReadonlySet<string>): ReadonlySet<string> {
  for (const id of selected) if (!present.has(id)) return new Set([...selected].filter((one) => present.has(one)));
  return selected;
}

/** Whether a change may start runs or be refused for some, so that it is tried first. */
export const TRIED_FIRST = ["status", "agentId", "squadId", "personId", "projectId"] as const;
export const triedFirst = (change: BatchChange): boolean => TRIED_FIRST.some((key) => key in change);

export interface Tally {
  changed: number;
  same: number;
  skipped: number;
  why: { reason: string; ids: string[] }[];
}

export function tally(results: readonly BatchResult[]): Tally {
  const why = new Map<string, string[]>();
  for (const one of results) {
    if (one.result === "skipped") why.set(one.reason ?? "", [...(why.get(one.reason ?? "") ?? []), one.id]);
  }
  const changed = results.filter((one) => one.result === "changed").length;
  const same = results.filter((one) => one.result === "same").length;
  return { changed, same, skipped: results.length - changed - same, why: [...why].map(([reason, ids]) => ({ reason, ids })) };
}

const REASONS: Record<string, string> = {
  not_found: "No longer there, or what it was given to is not",
  forbidden: "Your role does not allow it",
  agent_archived: "That agent is archived",
  project_archived: "That project is archived",
  agent_cannot_see_project: "The agent's owner does not see the task's project",
  person_cannot_see_project: "That person does not see the task's project",
  invocation_not_allowed: "You may not start that agent",
  task_closed: "That task is closed",
  comment_first: "Its result has to be written in a comment first",
  agent_runtime_required: "That agent’s machine was removed",
};

export const reasonWords = (reason: string): string => REASONS[reason] ?? (reason === "" ? "Refused" : `Refused: ${reason.replaceAll("_", " ")}`);

export const count = (n: number, one = "task"): string => `${n} ${n === 1 ? one : `${one}s`}`;

export function summaryWords({ changed, same, skipped }: Tally, started: number): string {
  const parts = [`${count(changed)} changed`];
  if (same > 0) parts.push(`${same} already so`);
  if (skipped > 0) parts.push(`${skipped} skipped`);
  if (started > 0) parts.push(`${count(started, "run")} started`);
  return `${parts.join(", ")}.`;
}

/** A refusal of the whole, after which nothing was written. */
export function wholeRefusal(code: string, message: string): string {
  const why: Record<string, string> = {
    not_found: "that project or label is not there any more",
    project_archived: "that project is archived",
    forbidden: "you may not do this to every task chosen",
  };
  return `Nothing was changed: ${why[code] ?? message}.`;
}
