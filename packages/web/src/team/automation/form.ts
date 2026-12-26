/** What the forms hold and what they send; no React, so the checks can run it. */
import type { AutopilotBody } from "./api";
import type { Autopilot, AutopilotMode, Condition, FilterRule, Quiet, Wakeup } from "./types";
import { squadOfValue, squadValue } from "../squads/words";
import { fromCron, ownZone, toCron, type Schedule } from "./words";

export interface QuietDraft {
  use: "workspace" | "off" | "own";
  start: string;
  end: string;
  timezone: string;
}

export function quietDraft(quiet: Quiet | null | undefined, zone: string = ownZone()): QuietDraft {
  const blank = { start: "22:00", end: "08:00", timezone: zone };
  if (quiet === null || quiet === undefined) return { use: "workspace", ...blank };
  if (quiet.off === true) return { use: "off", ...blank };
  return { use: "own", start: quiet.start ?? blank.start, end: quiet.end ?? blank.end, timezone: quiet.timezone ?? zone };
}

export function quietBody(draft: QuietDraft): Quiet | null {
  if (draft.use === "workspace") return null;
  return draft.use === "off" ? { off: true } : { start: draft.start, end: draft.end, timezone: draft.timezone.trim() };
}

export function quietProblem(draft: QuietDraft): string | null {
  if (draft.use !== "own") return null;
  if (draft.start === "" || draft.end === "" || draft.timezone.trim() === "") return "Quiet hours need a start, an end and a time zone.";
  return draft.start === draft.end ? "Quiet hours cannot start and end at the same time." : null;
}

export interface Draft {
  title: string;
  prompt: string;
  /** An agent's id, or a squad as its picker names it. */
  agentId: string;
  mode: AutopilotMode;
  taskTitle: string;
  /** "" for none. */
  projectId: string;
  quiet: QuietDraft;
  subscribers: string[];
}

export function draftOf(one: Autopilot | null, zone: string = ownZone()): Draft {
  return {
    title: one?.title ?? "",
    prompt: one?.prompt ?? "",
    agentId: one === null ? "" : one.assignee.type === "squad" ? squadValue(one.assignee.id) : one.assignee.id,
    mode: one?.mode ?? "create_task",
    taskTitle: one?.taskTitle ?? "",
    projectId: one?.projectId ?? "",
    quiet: quietDraft(one?.quiet, zone),
    subscribers: [...(one?.subscribers ?? [])],
  };
}

/** The list after one box was pressed; whoever is no longer a member is not sent back. */
export const pickedSubscribers = (held: readonly string[], members: readonly string[], id: string, on: boolean): string[] =>
  (on ? [...held, id] : held.filter((other) => other !== id)).filter((one) => members.includes(one));

const unknownPlaceholder = (text: string): boolean => (text.match(/\{\{[^{}]*\}\}/g) ?? []).some((one) => one !== "{{date}}");

export function draftProblem(draft: Draft): string | null {
  if (draft.title.trim() === "") return "Give it a title.";
  if (draft.prompt.trim() === "") return "Say what the agent should do.";
  if (draft.agentId === "") return "Choose an agent.";
  if (unknownPlaceholder(draft.title) || unknownPlaceholder(draft.taskTitle)) return "A title knows no placeholder but {{date}}.";
  return quietProblem(draft.quiet);
}

const FIELDS = ["title", "prompt", "agentId", "mode", "taskTitle", "projectId", "quiet", "subscribers"] as const;
type FieldName = (typeof FIELDS)[number];

const same = (a: Draft, b: Draft, key: FieldName): boolean =>
  key === "quiet" ? JSON.stringify(quietBody(a.quiet)) === JSON.stringify(quietBody(b.quiet)) : key === "subscribers" ? [...a[key]].sort().join() === [...b[key]].sort().join() : a[key] === b[key];

export const changedFields = (base: Draft, draft: Draft): FieldName[] => FIELDS.filter((key) => !same(base, draft, key));

function sent(draft: Draft, key: FieldName): [string, unknown] {
  switch (key) {
    case "agentId":
    {
      const squad = squadOfValue(draft.agentId);
      return ["assignee", squad === null ? { type: "agent", id: draft.agentId } : { type: "squad", id: squad }];
    }
    case "title":
      return ["title", draft.title.trim()];
    case "taskTitle":
      return ["taskTitle", draft.taskTitle.trim() === "" ? null : draft.taskTitle.trim()];
    case "projectId":
      return ["projectId", draft.projectId === "" ? null : draft.projectId];
    case "quiet":
      return ["quiet", quietBody(draft.quiet)];
    default:
      return [key, draft[key]];
  }
}

export const createBody = (draft: Draft): AutopilotBody => Object.fromEntries(FIELDS.map((key) => sent(draft, key)));

/** Only what the person changed, over the revision they read. */
export const patchBody = (base: Draft, draft: Draft, revision: number): AutopilotBody => ({ ...Object.fromEntries(changedFields(base, draft).map((key) => sent(draft, key))), revision });

const FIELD_NAME: Record<FieldName, string> = {
  title: "Title", prompt: "Prompt", agentId: "Assignee", mode: "Kind", taskTitle: "Task title", projectId: "Project", quiet: "Quiet hours", subscribers: "Subscribers",
};

export interface Lost {
  name: string;
  /** The person's words, to be copied; "" where the field is a choice. */
  text: string;
}

/** After somebody else's change: theirs where both changed a field, the person's own elsewhere. */
export function mergeDraft(base: Draft, mine: Draft, theirs: Draft): { draft: Draft; lost: Lost[] } {
  const draft: Draft = { ...theirs };
  const lost: Lost[] = [];
  for (const key of changedFields(base, mine)) {
    if (!same(base, theirs, key) && !same(mine, theirs, key)) {
      lost.push({ name: FIELD_NAME[key], text: key === "title" || key === "prompt" || key === "taskTitle" ? mine[key] : "" });
    } else Object.assign(draft, { [key]: mine[key] });
  }
  return { draft, lost };
}

export interface FilterDraft {
  event: string;
  action: string;
  conditions: { path: string; op: string; values: string }[];
}

export const OP_NAME: Record<string, string> = { equals: "equals", not_equals: "is not", contains: "contains", in: "is one of", exists: "exists" };

export const filterDrafts = (rules: readonly FilterRule[] | null): FilterDraft[] =>
  (rules ?? []).map((rule) => ({ event: rule.event, action: rule.action ?? "", conditions: rule.conditions.map((one) => ({ path: one.path, op: one.op, values: one.values.map(String).join("\n") })) }));

/** One value a line; a string says what is missing. */
export function filterBody(drafts: readonly FilterDraft[]): FilterRule[] | string {
  const rules: FilterRule[] = [];
  for (const draft of drafts) {
    if (draft.event.trim() === "") return "Every filter needs an event name.";
    const conditions = [];
    for (const one of draft.conditions) {
      const values = one.op === "exists" ? [] : one.values.split("\n").filter((value) => value !== "");
      if (one.path.trim() === "") return "Every condition needs a path.";
      if (one.op !== "exists" && values.length === 0) return "Every condition but “exists” needs a value.";
      conditions.push({ path: one.path.trim(), op: one.op, values });
    }
    rules.push({ event: draft.event.trim(), ...(draft.action.trim() !== "" && { action: draft.action.trim() }), conditions });
  }
  return rules;
}

export type Unit = "minutes" | "hours" | "days";
export const UNIT_SECONDS: Record<Unit, number> = { minutes: 60, hours: 3_600, days: 86_400 };

export type How = "in" | "at" | "every" | "cron" | "event" | "condition";
export const HOW_NAME: Record<How, string> = {
  in: "After a while", at: "At a time", every: "Every so often", cron: "On a schedule", event: "When something happens", condition: "When a condition holds",
};

export interface WakeDraft {
  agentId: string;
  instruction: string;
  how: How;
  amount: string;
  unit: Unit;
  /** A `datetime-local` value. */
  at: string;
  schedule: Schedule;
  timezone: string;
  events: string[];
  /** "" for anyone, an agent's id, `actor:<id>` for a person, `run:<id>` for one run. */
  by: string;
  field: "status" | "agent" | "label" | "children" | "task" | "pr";
  equals: string;
  stage: string;
  task: string;
  is: NonNullable<Condition["is"]>;
  repeat: boolean;
  deadline: "none" | "after" | "keep";
  giveUp: string;
  giveUpUnit: Unit;
  onDeadline: "end" | "wake";
  maxFires: string;
}

export function localTime(at: number): string {
  const date = new Date(at);
  return new Date(at - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function inUnits(seconds: number): { amount: string; unit: Unit } {
  for (const unit of ["days", "hours"] as const) if (seconds % UNIT_SECONDS[unit] === 0) return { amount: String(seconds / UNIT_SECONDS[unit]), unit };
  return { amount: String(Math.round((seconds / 60) * 100) / 100), unit: "minutes" };
}

export function wakeDraft(rule: Wakeup | null, agentId: string, now: number, zone: string = ownZone()): WakeDraft {
  const span = inUnits(rule?.seconds ?? 3_600);
  const condition = rule?.condition ?? null;
  const relative = rule?.deadline != null && rule.deadlineSeconds != null ? inUnits(rule.deadlineSeconds) : null;
  const filter = rule?.filter ?? null;
  const by = filter?.["agentId"] ?? (filter?.["actor"] !== undefined ? `actor:${filter["actor"]}` : filter?.["runId"] !== undefined ? `run:${filter["runId"]}` : "");
  return {
    agentId: rule?.agentId ?? agentId,
    instruction: rule?.instruction ?? "",
    how: rule === null ? "in" : rule.kind === "event" ? (rule.events !== null ? "event" : "condition") : rule.kind,
    amount: span.amount,
    unit: span.unit,
    at: localTime(rule?.at != null && rule.at > now ? rule.at : now + 3_600_000),
    schedule: fromCron(rule?.cron ?? "0 9 * * *"),
    timezone: rule?.timezone ?? zone,
    events: rule?.events ?? ["run.succeeded", "run.failed"],
    by,
    field: condition?.pr !== undefined ? "pr" : condition?.children !== undefined ? "children" : condition?.task !== undefined ? "task" : (condition?.field ?? "status"),
    equals: condition?.pr ?? condition?.equals ?? "in_review",
    stage: condition?.stage === undefined ? "" : String(condition.stage),
    task: condition?.task ?? "",
    is: condition?.is ?? "done",
    repeat: rule?.kind === "event" && rule.repeat,
    deadline: rule === null || relative !== null ? "after" : rule.deadline != null && rule.deadline > now ? "keep" : "none",
    giveUp: relative?.amount ?? "7",
    giveUpUnit: relative?.unit ?? "days",
    onDeadline: rule === null ? "wake" : (rule.onDeadline ?? "end"),
    maxFires: rule?.maxFires == null ? "" : String(rule.maxFires),
  };
}

const YEAR_S = 366 * 86_400;

function seconds(amount: string, unit: Unit): number | null {
  const value = Math.round(Number(amount) * UNIT_SECONDS[unit]);
  return amount.trim() !== "" && Number.isFinite(value) && value >= 60 && value <= YEAR_S ? value : null;
}

/** The body of a new or rewritten rule; a string says what is missing. `old` keeps what the form does not show. */
export function wakeBody(draft: WakeDraft, old: Wakeup | null): AutopilotBody | string {
  if (draft.agentId === "") return "Choose an agent.";
  if (draft.instruction.trim() === "") return "Say what the agent should do when it wakes.";
  if (new TextEncoder().encode(draft.instruction).length > 12_000) return "The instruction is too long.";
  const body: AutopilotBody = { agentId: draft.agentId, instruction: draft.instruction, ...(old?.threadId != null && { threadId: old.threadId }) };
  if (draft.how === "in" || draft.how === "every") {
    const span = seconds(draft.amount, draft.unit);
    if (span === null) return "Choose a time from one minute to a year.";
    body[draft.how === "in" ? "inSeconds" : "everySeconds"] = span;
  } else if (draft.how === "at") {
    const at = new Date(draft.at).getTime();
    if (!Number.isFinite(at)) return "Choose a time.";
    body["at"] = at;
  } else if (draft.how === "cron") {
    const cron = toCron(draft.schedule);
    if (cron === "" || draft.timezone.trim() === "") return "A schedule needs a line and a time zone.";
    Object.assign(body, { cron, timezone: draft.timezone.trim() });
  } else {
    if (draft.how === "event") {
      if (draft.events.length === 0) return "Choose what to wait for.";
      body["events"] = draft.events;
      if (draft.by.startsWith("actor:")) body["filter"] = { actor: draft.by.slice(6) };
      else if (draft.by.startsWith("run:")) body["filter"] = { runId: draft.by.slice(4) };
      else if (draft.by !== "") body["filter"] = { agentId: draft.by };
    } else if (draft.field === "pr") {
      body["condition"] = { pr: draft.equals };
    } else if (draft.field === "children") {
      body["condition"] = { children: "done", ...(draft.stage.trim() !== "" && { stage: Number(draft.stage) }) };
    } else if (draft.field === "task") {
      if (draft.task === "") return "Choose the task to watch.";
      body["condition"] = { task: draft.task, is: draft.is };
    } else {
      if (draft.equals === "") return "Choose a value for the condition.";
      body["condition"] = { field: draft.field, equals: draft.equals };
    }
    body["repeat"] = draft.repeat;
  }
  const timed = draft.how === "in" || draft.how === "at";
  if ((draft.how === "every" || draft.how === "cron") && draft.deadline === "none") return "A repeated check needs a time to end.";
  if (!timed && draft.deadline !== "none") {
    if (draft.deadline === "keep" && old?.deadline != null) body["deadline"] = { at: old.deadline };
    else {
      const span = seconds(draft.giveUp, draft.giveUpUnit);
      if (span === null) return "The deadline is from one minute to a year away.";
      body["deadline"] = { seconds: span };
    }
    body["onDeadline"] = draft.onDeadline;
  }
  if (!timed && draft.maxFires.trim() !== "") {
    const times = Number(draft.maxFires);
    if (!Number.isInteger(times) || times < 1 || times > 1_000) return "Times at most is from 1 to 1000.";
    body["maxFires"] = times;
  }
  return body;
}
