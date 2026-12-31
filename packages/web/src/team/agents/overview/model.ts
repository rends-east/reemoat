import { countWords, totalTokens } from "../../usage/model.js";
import { isActive, isOpen, type Task } from "../../types.js";
import type { AgentRun } from "../api.js";

export const SECTIONS = ["settings", "instructions", "skills", "tools", "environment", "arguments", "access", "messengers", "runs"] as const;
export type Section = (typeof SECTIONS)[number];
export const SECTION_NAME: Record<Section, string> = {
  settings: "Settings", instructions: "Instructions", skills: "Skills", tools: "Tools", environment: "Environment", arguments: "Arguments", access: "Access", messengers: "Messengers", runs: "Runs",
};

export function faceOf(sub: string | undefined): Section | "waiting" | null {
  if (sub === undefined || sub === "") return null;
  if (sub === "waiting") return "waiting";
  return SECTIONS.find((one) => one === sub) ?? "settings";
}

export function nowOf(agentId: string, tasks: readonly Task[]): { doing: { task: Task; since: number }[]; waiting: number } {
  const mine = tasks.flatMap((task) => (task.run !== null && task.run.agentId === agentId && isActive(task.run) ? [{ task, run: task.run }] : []));
  const doing = mine
    .filter((one) => one.run.status === "running" || one.run.status === "claimed")
    .map((one) => ({ task: one.task, since: one.run.startedAt ?? one.run.queuedAt }))
    .sort((a, b) => a.since - b.since);
  return { doing, waiting: mine.filter((one) => isOpen(one.run.status) && one.run.status !== "running" && one.run.status !== "claimed").length };
}

const WEEK = 7 * 86_400_000;

export function weekOf(runs: readonly AgentRun[], more: boolean, now: number): { count: number; tokens: number | null; exact: boolean } {
  const inside = runs.filter((run) => now - run.queuedAt <= WEEK);
  const told = inside.flatMap((run) => (run.usage?.models.length ? [run.usage.models.reduce((sum, one) => sum + totalTokens(one), 0)] : []));
  return { count: inside.length, tokens: told.length === 0 ? null : told.reduce((a, b) => a + b, 0), exact: !more || inside.length < runs.length };
}

export const weekWords = (week: { count: number; exact: boolean }): string => `${week.count}${week.exact ? "" : "+"}`;
export const tokenWords = (tokens: number | null, exact = true): string => (tokens === null ? "Not reported" : `${countWords(tokens)}${exact ? "" : "+"}`);

export function firstLines(text: string, count: number): { lines: string[]; more: boolean } {
  const all = text.split("\n").filter((line) => line.trim() !== "");
  return { lines: all.slice(0, count), more: all.length > count };
}

export function shortFolder(cwd: string): string {
  const parts = cwd.split("/").filter((part) => part !== "");
  return parts.length <= 2 ? cwd : `…/${parts.slice(-2).join("/")}`;
}
