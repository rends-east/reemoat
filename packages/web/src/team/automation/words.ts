/** Schedules, states and reasons in words; no React, so the checks can run it. */
import { wakeWords } from "../inbox";
import { dayWords, localDay } from "../ties";
import type { Delivery, Firing, FiringStatus, ListedAutopilot, Quiet, Wakeup } from "./types";
import { currentZone, zoneOf } from "../prefs.js";

export interface Schedule {
  /** "cron" is a line the two forms cannot say. */
  mode: "time" | "interval" | "cron";
  /** `HH:MM`, of "time". */
  time: string;
  every: number;
  unit: "minutes" | "hours";
  /** The first and last hour of an interval, both inside. */
  from: number;
  to: number;
  /** The minute of an interval counted in hours. */
  minute: number;
  days: "every" | "week" | "month";
  /** 0 is Sunday. */
  week: number[];
  date: number;
  cron: string;
}

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

export const blankSchedule = (): Schedule => ({ mode: "time", time: "09:00", every: 1, unit: "hours", from: 0, to: 23, minute: 0, days: "every", week: [1, 2, 3, 4, 5], date: 1, cron: "0 9 * * *" });

const two = (value: number): string => String(value).padStart(2, "0");
const BOUNDS = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]] as const;
const NAMES = [[], [], [], ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"], ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"]] as const;

/** The values each of a line's five fields names, null for a line that is not one. Days of `*` stay null: cron reads them apart from a full list. */
export function cronValues(line: string): (number[] | null)[] | null {
  const fields = line.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const out: (number[] | null)[] = [];
  for (const [at, field] of fields.entries()) {
    const [low, high] = BOUNDS[at]!;
    if (field === "*" && (at === 2 || at === 4)) {
      out.push(null);
      continue;
    }
    const found = new Set<number>();
    const value = (word: string): number => {
      const named = (NAMES[at]! as readonly string[]).indexOf(word.toUpperCase());
      return named >= 0 ? named + (at === 3 ? 1 : 0) : /^\d{1,2}$/.test(word) ? Number(word) : Number.NaN;
    };
    for (const part of field.split(",")) {
      const [range = "", step, extra] = part.split("/");
      const [a = "", b, more] = range.split("-");
      if (extra !== undefined || more !== undefined) return null;
      const by = step === undefined ? 1 : Number(step);
      const first = range === "*" ? low : value(a);
      const last = range === "*" ? high : b !== undefined ? value(b) : step !== undefined ? high : first;
      if (!(first >= low && last <= high && first <= last && by >= 1)) return null;
      for (let one = first; one <= last; one += by) found.add(at === 4 ? one % 7 : one);
    }
    out.push([...found].sort((x, y) => x - y));
  }
  return out;
}

function listed(days: readonly number[]): string {
  const sorted = [...days].sort((a, b) => a - b);
  const run = sorted.length > 2 && sorted.every((day, at) => at === 0 || day === sorted[at - 1]! + 1);
  return run ? `${sorted[0]}-${sorted.at(-1)}` : sorted.join(",");
}

function daysFields(schedule: Schedule): string {
  if (schedule.days === "month") return `${schedule.date} * *`;
  const some = schedule.days === "week" && schedule.week.length > 0 && schedule.week.length < 7;
  return `* * ${some ? listed(schedule.week) : "*"}`;
}

export function toCron(schedule: Schedule): string {
  if (schedule.mode === "cron") return schedule.cron.trim();
  if (schedule.mode === "time") {
    const [hour = 0, minute = 0] = schedule.time.split(":").map(Number);
    return `${minute} ${hour} ${daysFields(schedule)}`;
  }
  const { every, from, to } = schedule;
  const whole = from === 0 && to === 23;
  const range = from === to ? String(from) : `${from}-${to}`;
  if (schedule.unit === "minutes") return `${every === 1 ? "*" : `*/${every}`} ${whole ? "*" : range} ${daysFields(schedule)}`;
  const hours = every === 1 ? (whole ? "*" : range) : whole ? `*/${every}` : `${from}-${to}/${every}`;
  return `${schedule.minute} ${hours} ${daysFields(schedule)}`;
}

/** The form a line is, or "cron" where neither form says the very same times. */
export function fromCron(line: string): Schedule {
  const custom: Schedule = { ...blankSchedule(), mode: "cron", cron: line };
  const read = cronValues(line);
  if (read === null) return custom;
  const [minute = "", hour = "", date = "", , week = ""] = line.trim().split(/\s+/);
  const made: Schedule = { ...blankSchedule(), cron: line };
  if (date !== "*") Object.assign(made, { days: "month", date: Number(date) });
  else if (week !== "*") Object.assign(made, { days: "week", week: read[4] ?? [] });
  const step = /^\*(?:\/(\d+))?$/.exec(minute);
  const hours = /^(?:\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(hour);
  const span = hours === null ? null : { from: Number(hours[1] ?? 0), to: Number(hours[2] ?? hours[1] ?? 23) };
  if (/^\d+$/.test(minute) && /^\d+$/.test(hour)) made.time = `${two(Number(hour))}:${two(Number(minute))}`;
  else if (span === null) return custom;
  else if (step !== null) Object.assign(made, { mode: "interval", unit: "minutes", every: Number(step[1] ?? 1), ...span });
  else if (/^\d+$/.test(minute)) Object.assign(made, { mode: "interval", unit: "hours", every: Number(hours![3] ?? 1), minute: Number(minute), ...span });
  else return custom;
  return JSON.stringify(cronValues(toCron(made))) === JSON.stringify(read) ? made : custom;
}

export const ownZone = (): string => currentZone();

const short = (day: number): string => DAY_NAMES[day]!.slice(0, 3);
const weekOf = (schedule: Schedule): "weekdays" | "weekends" | "one" | "some" => {
  const sorted = [...schedule.week].sort((a, b) => a - b).join();
  return sorted === "1,2,3,4,5" ? "weekdays" : sorted === "0,6" ? "weekends" : schedule.week.length === 1 ? "one" : "some";
};

/** "on weekdays", "on Mondays", "on day 3 of the month"; "" for every day. */
function onDays(schedule: Schedule): string {
  if (schedule.days === "month") return `on day ${schedule.date} of the month`;
  if (schedule.days === "every") return "";
  const kind = weekOf(schedule);
  if (kind === "weekdays" || kind === "weekends") return `on ${kind}`;
  return kind === "one" ? `on ${DAY_NAMES[schedule.week[0]!]}s` : `on ${WEEK_ORDER.filter((day) => schedule.week.includes(day)).map(short).join(", ")}`;
}

function intervalWords(schedule: Schedule): string {
  const at = `:${two(schedule.minute)}`;
  const what =
    schedule.unit === "minutes"
      ? schedule.every === 1 ? "Every minute" : `Every ${schedule.every} minutes`
      : schedule.every === 1 ? `Every hour at ${at}` : `Every ${schedule.every} hours${schedule.minute === 0 ? "" : ` at ${at}`}`;
  const range = schedule.from === 0 && schedule.to === 23 ? "" : ` from ${two(schedule.from)}:00 to ${two(schedule.to)}:00`;
  const days = onDays(schedule);
  return `${what}${range}${days === "" ? "" : ` ${days}`}`;
}

export function scheduleWords(cron: string, timezone: string | null, viewer: string = ownZone()): string {
  const one = fromCron(cron);
  const zone = timezone === null || timezone === viewer ? "" : ` (${timezone})`;
  if (one.mode === "cron") return `Cron ${cron}${zone}`;
  if (one.mode === "interval") return `${intervalWords(one)}${zone}`;
  if (one.days === "month") return `Monthly on day ${one.date} at ${one.time}${zone}`;
  if (one.days === "every") return `Every day at ${one.time}${zone}`;
  const kind = weekOf(one);
  const days = kind === "weekdays" ? "Weekdays" : kind === "weekends" ? "Weekends" : kind === "one" ? `Every ${DAY_NAMES[one.week[0]!]}` : WEEK_ORDER.filter((day) => one.week.includes(day)).map(short).join(", ");
  return `${days} at ${one.time}${zone}`;
}

/** The start of a sentence about it: "At 10:00 on weekdays". */
export function whenWords(cron: string, timezone: string | null, viewer: string = ownZone()): string {
  const one = fromCron(cron);
  const zone = timezone === null || timezone === viewer ? "" : ` (${timezone})`;
  if (one.mode === "cron") return `On the cron line ${cron}${zone}`;
  if (one.mode === "interval") return `${intervalWords(one)}${zone}`;
  return `At ${one.time} ${onDays(one) || "every day"}${zone}`;
}

/** How far off, short: "in 17 h". */
export function inWords(at: number, now: number = Date.now()): string {
  const minutes = Math.max(0, Math.round((at - now) / 60_000));
  if (minutes < 60) return `in ${minutes} min`;
  return minutes < 48 * 60 ? `in ${Math.round(minutes / 60)} h` : `in ${Math.round(minutes / 1_440)} d`;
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

export function pauseWords(reason: string | null, agent = "the agent"): string {
  if (reason === "no_initiator") return "Paused: the person it runs for is no longer a member.";
  if (reason !== null && Object.hasOwn(PAUSED_FOR, reason)) return `Paused: ${PAUSED_FOR[reason]!(agent)}.`;
  if (reason === "member_removed") return "Paused: the person who made it is no longer a member.";
  if (reason === "project_archived") return "Paused: its project was archived.";
  if (reason === "failures") return "Paused: nearly every run of the last week failed.";
  return "Paused by somebody.";
}

const PAUSED_FOR: Record<string, (agent: string) => string> = {
  invocation_not_allowed: (agent) => `the person it runs for may not start ${agent}`,
  agent_archived: (agent) => `${agent} is archived`,
  agent_runtime_required: (agent) => `${agent}’s machine was removed`,
  project_access_blocked: (agent) => `${agent} has no access to the project`,
};

export const FIRING_WORD: Record<FiringStatus, string> = { task_created: "Task made", running: "Running", completed: "Done", failed: "Failed", skipped: "Skipped" };
export const SOURCE_WORD: Record<Firing["source"], string> = { schedule: "Schedule", webhook: "Webhook", manual: "By hand" };

const CODE_WORD: Record<string, string> = {
  agent_archived: "The agent is archived",
  no_initiator: "The person it runs for is no longer a member",
  invocation_not_allowed: "Not allowed to start this agent",
  project_access_blocked: "No access to the project",
  agent_runtime_required: "The agent’s machine was removed",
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

/** One sentence made of an autopilot's settings. */
export function sentence(one: { mode: "create_task" | "run_only" }, who: string, triggers: readonly { kind: "schedule" | "webhook"; cron: string | null; timezone: string | null; enabled: boolean }[], viewer: string = ownZone()): string {
  const on = triggers.filter((each) => each.enabled);
  const does = one.mode === "create_task" ? `${who} gets a new task` : `${who} runs`;
  const first = on.find((each) => each.kind === "schedule");
  if (first !== undefined) {
    const more = on.length - 1;
    return `${whenWords(first.cron ?? "", first.timezone, viewer)} ${does}${more === 0 ? "" : `, and on ${more} more ${more === 1 ? "trigger" : "triggers"}`}`;
  }
  return on.length > 0 ? `When its webhook is called ${does}` : `When somebody presses Run now ${does}`;
}
