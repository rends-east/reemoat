/** Schedules, states and reasons in words; no React, so the checks can run it. */
import { wakeWords } from "../inbox";
import { dayWords, localDay } from "../ties";
import type { Delivery, Firing, FiringStatus, ListedAutopilot, Quiet, Wakeup } from "./types";
import { currentZone, zoneOf } from "../prefs.js";

export type ScheduleKind = "hourly" | "daily" | "weekdays" | "weekly" | "custom";

export interface Schedule {
  kind: ScheduleKind;
  /** `HH:MM`; hourly uses its minutes alone. */
  time: string;
  /** 0 is Sunday. */
  day: number;
  cron: string;
}

export const SCHEDULE_NAME: Record<ScheduleKind, string> = { hourly: "Every hour", daily: "Every day", weekdays: "Weekdays", weekly: "Every week", custom: "Own cron line" };
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

export const blankSchedule = (): Schedule => ({ kind: "daily", time: "09:00", day: 1, cron: "0 9 * * *" });

const two = (value: number): string => String(value).padStart(2, "0");

export function toCron(schedule: Schedule): string {
  if (schedule.kind === "custom") return schedule.cron.trim();
  const [hour = 0, minute = 0] = schedule.time.split(":").map(Number);
  if (schedule.kind === "hourly") return `${minute} * * * *`;
  const days = schedule.kind === "daily" ? "*" : schedule.kind === "weekdays" ? "1-5" : String(schedule.day);
  return `${minute} ${hour} * * ${days}`;
}

/** The simple choice a line is, or "custom" for any other. */
export function fromCron(line: string): Schedule {
  const custom: Schedule = { ...blankSchedule(), kind: "custom", cron: line };
  const [minute = "", hour = "", date = "", month = "", week = "", ...rest] = line.trim().split(/\s+/);
  if (rest.length > 0 || date !== "*" || month !== "*" || !/^\d{1,2}$/.test(minute) || Number(minute) > 59) return custom;
  if (hour === "*") return week === "*" ? { ...custom, kind: "hourly", time: `00:${two(Number(minute))}` } : custom;
  if (!/^\d{1,2}$/.test(hour) || Number(hour) > 23) return custom;
  const time = `${two(Number(hour))}:${two(Number(minute))}`;
  if (week === "*") return { ...custom, kind: "daily", time };
  if (week === "1-5" || week.toUpperCase() === "MON-FRI") return { ...custom, kind: "weekdays", time };
  if (/^[0-7]$/.test(week)) return { ...custom, kind: "weekly", time, day: Number(week) % 7 };
  return custom;
}

export const ownZone = (): string => currentZone();

export function scheduleWords(cron: string, timezone: string | null, viewer: string = ownZone()): string {
  const one = fromCron(cron);
  const zone = timezone === null || timezone === viewer ? "" : ` (${timezone})`;
  if (one.kind === "custom") return `Cron ${cron}${zone}`;
  if (one.kind === "hourly") return `Every hour at :${one.time.slice(3)}${zone}`;
  const when = one.kind === "daily" ? "Every day" : one.kind === "weekdays" ? "Weekdays" : `Every ${DAY_NAMES[one.day]}`;
  return `${when} at ${one.time}${zone}`;
}

/** `schedules` is null while they are not read yet. */
export function triggerWords(kinds: readonly string[], schedules: readonly { cron: string; timezone: string | null }[] | null, viewer?: string): string {
  const parts: string[] = [];
  if (kinds.includes("schedule")) {
    if (schedules === null || schedules.length === 0) parts.push("On a schedule");
    else parts.push(...schedules.map((one) => scheduleWords(one.cron, one.timezone, viewer)));
  }
  if (kinds.includes("webhook")) parts.push("Webhook");
  return parts.length === 0 ? "By hand only" : parts.join(" · ");
}

export function quietWords(quiet: Quiet | null | undefined): string {
  if (quiet === null || quiet === undefined || quiet.off === true) return "None";
  return `${quiet.start} to ${quiet.end} (${quiet.timezone})`;
}

export const STATUS_WORD = { active: "Active", paused: "Paused", archived: "Archived" } as const;

export function pauseWords(reason: string | null): string {
  if (reason === "member_removed") return "Paused: the person who made it is no longer a member.";
  if (reason === "project_archived") return "Paused: its project was archived.";
  if (reason === "failures") return "Paused: nearly every run of the last week failed.";
  return "Paused by somebody.";
}

export const FIRING_WORD: Record<FiringStatus, string> = { task_created: "Task made", running: "Running", completed: "Done", failed: "Failed", skipped: "Skipped" };
export const SOURCE_WORD: Record<Firing["source"], string> = { schedule: "Schedule", webhook: "Webhook", manual: "By hand" };

const CODE_WORD: Record<string, string> = {
  agent_archived: "The agent is archived",
  no_initiator: "The person it runs for is no longer a member",
  invocation_not_allowed: "Not allowed to start this agent",
  project_access_blocked: "No access to the project",
  machine_outdated: "The agent's machine needs an update",
  runtime_offline: "The agent's machine was offline",
  already_active: "A task with this title is already open",
  chain_limit: "Too many runs had started one another",
  quota_exceeded: "It fired too often",
};

export function firingReason(firing: Pick<Firing, "code" | "reason">): string {
  return (firing.code === null ? undefined : CODE_WORD[firing.code]) ?? firing.reason ?? firing.code?.replaceAll("_", " ") ?? "";
}

export const DELIVERY_WORD: Record<Delivery["status"], string> = { dispatched: "Accepted", rejected: "Refused", ignored: "Ignored" };

const DELIVERY_CODE: Record<string, string> = {
  missing_signature: "No signature",
  invalid_signature: "Wrong signature",
  trigger_disabled: "The trigger was off",
  autopilot_paused: "The autopilot was paused",
  autopilot_archived: "The autopilot was archived",
  event_filtered: "The event did not pass the filters",
  payload_filtered: "The content did not pass the filters",
};

export const deliveryReason = (code: string | null): string => (code === null ? "" : (DELIVERY_CODE[code] ?? code.replaceAll("_", " ")));

export interface Group {
  title: string;
  items: ListedAutopilot[];
}

/** Active ones first, the soonest at the top; archived ones are not listed. */
export function groupAutopilots(list: readonly ListedAutopilot[]): Group[] {
  const soon = (one: ListedAutopilot): number => one.nextRunAt ?? Number.MAX_SAFE_INTEGER;
  return (["active", "paused"] as const)
    .map((status) => ({
      title: STATUS_WORD[status],
      items: list.filter((one) => one.status === status).sort((a, b) => soon(a) - soon(b) || a.title.localeCompare(b.title)),
    }))
    .filter((group) => group.items.length > 0);
}

export function spanWords(seconds: number): string {
  for (const [size, name] of [[86_400, "day"], [3_600, "hour"], [60, "minute"]] as const) {
    if (seconds >= size && seconds % size === 0) return seconds === size ? name : `${seconds / size} ${name}s`;
  }
  return `${seconds} seconds`;
}

export const EVENT_NAME: Record<string, string> = {
  "run.queued": "A run is queued",
  "run.claimed": "A run is taken by a machine",
  "run.running": "A run starts working",
  "run.waiting_folder": "A run waits for its folder",
  "run.succeeded": "A run succeeds",
  "run.failed": "A run fails",
  "run.cancelled": "A run is stopped",
  "task.changed": "The task changes",
  "task.status": "The status changes",
  "task.agent": "The agent changes",
  "task.parent": "The parent task changes",
  "task.project": "The project changes",
  "task.labels": "The labels change",
  "comment.created": "A comment is written",
  "comment.edited": "A comment is edited",
  "comment.deleted": "A comment is deleted",
  "comment.resolved": "A thread is resolved",
  "comment.unresolved": "A thread is reopened",
  "file.added": "A file is added",
  "file.removed": "A file is removed",
};

export interface WakeNames {
  status(id: string): string;
  agent(id: string): string;
  label(id: string): string;
  task(id: string): string;
}

export const PR_WHEN = { checks_finished: "checks finish", merged: "is merged", conflicts: "has merge conflicts" } as const;
const IS_WORD = { done: "is done", ended: "is done or cancelled", in_review: "is in review", blocked: "is blocked" } as const;

export function wakeWhat(rule: Wakeup, names: WakeNames): string {
  if (rule.kind === "at") return rule.at === null ? "Once" : `Once, ${wakeWords(rule.at)}`;
  if (rule.kind === "every") return `Every ${spanWords(rule.seconds ?? 0)}`;
  if (rule.kind === "cron") return scheduleWords(rule.cron ?? "", rule.timezone);
  const each = rule.repeat ? "Each time " : "When ";
  const lower = (words: string): string => words.charAt(0).toLowerCase() + words.slice(1);
  if (rule.events !== null) {
    const who = rule.filter?.["agentId"] ?? rule.filter?.["actor"];
    const by = who !== undefined ? `, by ${names.agent(who)}` : rule.filter?.["runId"] !== undefined ? ", for one run" : "";
    return `${each}${rule.events.map((one) => lower(EVENT_NAME[one] ?? one)).join(" or ")}${by}`;
  }
  const condition = rule.condition ?? {};
  if (condition.pr !== undefined) return `${each}${condition.pr === "checks_finished" ? "a linked pull request's checks finish" : `a linked pull request ${PR_WHEN[condition.pr]}`}`;
  if (condition.children !== undefined) return `${each}${condition.stage === undefined ? "all subtasks are done" : `subtasks up to stage ${condition.stage} are done`}`;
  if (condition.task !== undefined) return `${each}${names.task(condition.task)} ${IS_WORD[condition.is ?? "done"]}`;
  const value = condition.equals ?? "";
  if (condition.field === "status") return `${each}the status is ${names.status(value)}`;
  if (condition.field === "agent") return `${each}it is assigned to ${names.agent(value)}`;
  return `${each}it has the label ${names.label(value)}`;
}

const PAUSED_WORD = {
  max_fires: "Paused: it reached its limit of times",
  rate: "Paused: it woke too often in an hour",
  loop: "Paused: wake-ups were waking each other",
  chain_limit: "Paused: too many runs had started one another",
} as const;

export type WakeState = "on" | "paused" | "off" | "over";

export function wakeState(rule: Wakeup, person: (id: string) => string): { state: WakeState; words: string } {
  if (rule.disabledAt !== null) {
    if (rule.disabledReason === "task_closed") return { state: "off", words: "Off: the task was closed" };
    if (rule.disabledReason === "no_access") return { state: "off", words: "Off: its maker or the agent lost access" };
    return { state: "off", words: rule.disabledBy === null ? "Turned off" : `Turned off by ${person(rule.disabledBy)}` };
  }
  if (rule.pausedReason !== null) return { state: "paused", words: PAUSED_WORD[rule.pausedReason] };
  if (rule.expiredAt !== null) return { state: "over", words: "Gave up at its deadline" };
  if (!rule.enabled) return { state: "over", words: "Done" };
  return { state: "on", words: rule.nextAt === null ? "Waiting" : `Next ${wakeWords(rule.nextAt)}` };
}

const RESTORE_MS = 10 * 60_000;

/** Whether the person may still take their own turning off back. */
export const undoable = (rule: Wakeup, me: string | undefined, now: number): boolean => rule.disabledAt !== null && rule.disabledBy === me && now - rule.disabledAt < RESTORE_MS;

export function timesWords(rule: Pick<Wakeup, "maxFires" | "fires" | "repeat">): string {
  if (!rule.repeat) return "";
  if (rule.maxFires === null) return rule.fires === 0 ? "" : `${rule.fires} so far`;
  const left = Math.max(0, rule.maxFires - rule.fires);
  return `${left} ${left === 1 ? "time" : "times"} left`;
}

export const untilWords = (deadline: number): string =>
  `until ${dayWords(localDay(deadline))} ${new Date(deadline).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zoneOf() })}`;

/** What starts it, short enough for a column: "Weekdays at 09:00", "Webhook", "By hand". */
export function shortWhen(one: Pick<ListedAutopilot, "triggerKinds" | "schedules">): string {
  const parts: string[] = [];
  const schedules = one.schedules.filter((each) => each.enabled);
  if (one.triggerKinds.includes("schedule")) parts.push(...(schedules.length === 0 ? ["On a schedule"] : schedules.map((each) => scheduleWords(each.cron, each.timezone))));
  if (one.triggerKinds.includes("webhook")) parts.push("Webhook");
  return parts.length === 0 ? "By hand" : parts.join(" · ");
}
