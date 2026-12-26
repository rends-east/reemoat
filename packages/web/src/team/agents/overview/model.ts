/** What the overview of an agent works out, apart from drawing it. No React, so the checks can run it. */
import { countWords, totalTokens } from "../../usage/model.js";
import { isActive, type Task } from "../../types.js";
import type { AgentRun } from "../api.js";

export const SECTIONS = ["settings", "instructions", "skills", "tools", "environment", "arguments", "access", "messengers", "runs"] as const;
export type Section = (typeof SECTIONS)[number];
export const SECTION_NAME: Record<Section, string> = {
  settings: "Settings", instructions: "Instructions", skills: "Skills", tools: "Tools", environment: "Environment", arguments: "Arguments", access: "Access", messengers: "Messengers", runs: "Runs",
};

/** Null is the overview; an address that names no section is the first of them, as it was before the overview. */
export function faceOf(sub: string | undefined): Section | "waiting" | null {
  if (sub === undefined || sub === "") return null;
  if (sub === "waiting") return "waiting";
  return SECTIONS.find((one) => one === sub) ?? "settings";
}

const OPEN = (status: string): boolean => status === "queued" || status === "claimed" || status === "waiting_folder" || status === "running";

/** What the agent is doing now: its running tasks, oldest first, and how many wait their turn. */
export function nowOf(agentId: string, tasks: readonly Task[]): { doing: { task: Task; since: number }[]; waiting: number } {
  const mine = tasks.flatMap((task) => (task.run !== null && task.run.agentId === agentId && isActive(task.run) ? [{ task, run: task.run }] : []));
  const doing = mine
    .filter((one) => one.run.status === "running" || one.run.status === "claimed")
    .map((one) => ({ task: one.task, since: one.run.startedAt ?? one.run.queuedAt }))
    .sort((a, b) => a.since - b.since);
  return { doing, waiting: mine.filter((one) => OPEN(one.run.status) && one.run.status !== "running" && one.run.status !== "claimed").length };
}

const WEEK = 7 * 86_400_000;

/** Runs queued in the last seven days and what they used; `exact` is false where the page read held back older ones may still be inside the week. */
export function weekOf(runs: readonly AgentRun[], more: boolean, now: number): { count: number; tokens: number | null; exact: boolean } {
  const inside = runs.filter((run) => now - run.queuedAt <= WEEK);
  const told = inside.flatMap((run) => (run.usage?.models.length ? [run.usage.models.reduce((sum, one) => sum + totalTokens(one), 0)] : []));
  return { count: inside.length, tokens: told.length === 0 ? null : told.reduce((a, b) => a + b, 0), exact: !more || inside.length < runs.length };
}

export const weekWords = (week: { count: number; exact: boolean }): string => `${week.count}${week.exact ? "" : "+"}`;
export const tokenWords = (tokens: number | null, exact = true): string => (tokens === null ? "Not reported" : `${countWords(tokens)}${exact ? "" : "+"}`);

/** The first lines of a text, without the blank ones; `more` tells that it goes on. */
export function firstLines(text: string, count: number): { lines: string[]; more: boolean } {
  const all = text.split("\n").filter((line) => line.trim() !== "");
  return { lines: all.slice(0, count), more: all.length > count };
}

/** The end of a long path, whole in the title: `/home/ada/work/site` is `…/work/site`. */
export function shortFolder(cwd: string): string {
  const parts = cwd.split("/").filter((part) => part !== "");
  return parts.length <= 2 ? cwd : `…/${parts.slice(-2).join("/")}`;
}
