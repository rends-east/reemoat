/** The inbox in words and times; no React, so the checks can run it. */
import { addDays, INBOX_FIELDS, INBOX_KINDS, INBOX_READS, INBOX_RECEIVED, type FilterCondition, type FilterValue, type InboxField, type ViewFilter } from "@reemoat/protocol";
import { actorName, type Names } from "./talk";
import { droppedWords } from "./reasons.js";
import { choices, type Choice, type Named } from "./views/filter.js";
import type { InboxRow } from "./types";
import { zoneOf, today, zoneTime } from "./prefs.js";

/** What happened, said about the newest notice of a row. */
export function noticeWords(row: Pick<InboxRow, "kind" | "actor" | "details">, names: Names, me: string | undefined, code?: string | null): string {
  const who = row.actor === null || row.actor.type === "system" ? null : actorName(row.actor as Parameters<typeof actorName>[0], names);
  const by = (words: string, alone: string): string => (who === null ? alone : `${who} ${words}`);
  const details = (row.details ?? {}) as { to?: unknown; server?: unknown };
  const to = typeof details.to === "string" ? details.to : null;
  const whom = (id: string): string => {
    if (id === me) return "you";
    const agent = names.agent(id);
    return agent === "an agent" ? names.person(id) : agent;
  };
  const dated = (what: string): string => (to === null ? by(`removed the ${what}`, `The ${what} was removed`) : by(`set the ${what} to ${to}`, `The ${what} is now ${to}`));
  switch (row.kind) {
    case "assigned":
      return by("assigned it to you", "Assigned to you");
    case "unassigned":
      return by("took it from you", "No longer assigned to you");
    case "assignee_changed":
      return to === null ? by("unassigned it", "Unassigned") : by(`assigned it to ${whom(to)}`, `Assigned to ${whom(to)}`);
    case "task_created":
      return to === "project" ? by("created it", "New in a project you follow") : by("created it in your name", "Created in your name");
    case "mentioned":
      return by("mentioned you", "You were mentioned");
    case "app_request":
      return `${who ?? "An agent"} asks for ${typeof details.server === "string" ? details.server : "an app"}`;
    case "agent_question":
      return "Waiting for your answer";
    case "question_follow_up":
      return "Follow up";
    case "agent_approval":
      return "Waits for you to accept what it was given";
    case "doc_mentioned":
      return by("mentioned you in a document", "You were mentioned in a document");
    case "doc_comment":
      return by("commented on a document", "New comment on a document");
    case "new_comment":
      return by("commented", "New comment");
    case "status_changed":
      return to === null ? by("changed the status", "The status changed") : by(`moved it to ${names.status(to)}`, `Moved to ${names.status(to)}`);
    case "priority_changed":
      return to === null ? by("changed the priority", "The priority changed") : by(`set the priority to ${to}`, `The priority is now ${to}`);
    case "start_date_changed":
      return dated("start date");
    case "due_date_changed":
      return dated("due date");
    case "project_owner_joined":
      return by("joined this private project as an owner", "An owner joined this private project");
    case "task_failed": {
      const reason = code ?? (row.details as { reason?: string } | null)?.reason;
      return droppedWords(reason, who ?? "The agent")?.replace(/\.$/, "") ?? (who === null ? "A run failed" : `${who}'s run failed`);
    }
    case "autopilot_paused":
      return "Autopilot paused: nearly every run failed";
    case "subtasks_done":
      return "Its subtasks are done";
    case "snoozed":
      return "Back from snooze";
    case "reaction":
      return by(`reacted ${to ?? ""} to your comment`, "A reaction to your comment");
    case "quick_task_done":
      return by("filed the task you asked for", "The task you asked for is filed");
    case "quick_task_failed":
      return who === null ? "The task you asked for was not filed" : `${who} could not file your task`;
    default:
      return "Updated";
  }
}

export const wakeWords = (at: number): string => new Date(at).toLocaleString("en", { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: zoneOf() });

/** A `datetime-local` value, or null where it is not a time within the next 366 days. */
export function ownTime(value: string, now: number): number | null {
  const at = new Date(value).getTime();
  return Number.isFinite(at) && at > now && at <= now + 366 * 86_400_000 ? at : null;
}

/** What the inbox is narrowed to: "or" within a field, "and" between. */
export type InboxFilter = ViewFilter<InboxField>;
export type InboxCondition = FilterCondition<InboxField>;

export const NO_FILTER: InboxFilter = { match: "all", rules: [] };

const known = (field: InboxField, values: unknown): string[] => {
  const allowed: readonly string[] | null = field === "kind" ? INBOX_KINDS : field === "unread" ? INBOX_READS : field === "received" ? INBOX_RECEIVED : null;
  return (Array.isArray(values) ? values : []).filter((one): one is string => typeof one === "string" && one !== "" && (allowed === null || allowed.includes(one))).slice(0, 100);
};

const condition = (field: InboxField, values: unknown, not: boolean): InboxCondition[] => {
  const kept = known(field, values);
  return kept.length === 0 ? [] : [{ field, values: kept, ...(not && { not: true }) }];
};

/** What the device kept; the three choices of before are read over. */
export function readFilter(stored: string): InboxFilter {
  try {
    const found = JSON.parse(stored) as { rules?: unknown; kind?: unknown; projectId?: unknown; unread?: unknown } | null;
    if (Array.isArray(found?.rules)) {
      const rules = (found.rules as ({ field?: unknown; values?: unknown; not?: unknown } | null)[]).flatMap((one) =>
        one !== null && (INBOX_FIELDS as readonly unknown[]).includes(one.field) ? condition(one.field as InboxField, one.values, one.not === true) : [],
      );
      return { match: "all", rules };
    }
    return { match: "all", rules: [...condition("unread", found?.unread === true ? ["unread"] : [], false), ...condition("kind", [found?.kind], false), ...condition("project", [found?.projectId], false)] };
  } catch {
    return NO_FILTER;
  }
}

const conditions = (filter: InboxFilter): InboxCondition[] => filter.rules.filter((one): one is InboxCondition => "field" in one && one.values.length > 0);

/** The first moment of "today", "7d" or "30d", the widest of those chosen. */
function since(values: readonly FilterValue[], now: number): number {
  const back = Math.max(...values.map((one) => (one === "30d" ? 29 : one === "7d" ? 6 : 0)));
  return zoneTime(`${addDays(today(now), -back)}T00:00`);
}

/** What the pass reads of a row's task. */
export interface InboxTask {
  status: string;
  priority: string;
  projectId: string | null;
  agentId: string | null;
  personId: string | null;
  squadId?: string | null;
  labelIds: readonly string[];
  dueOn: string | null;
  closed: boolean;
  working: boolean;
}

function dueIs(value: string, task: InboxTask, day: string): boolean {
  const due = task.dueOn;
  if (value === "none") return due === null;
  if (due === null) return false;
  if (value === "overdue") return due < day && !task.closed;
  const monday = addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
  const [from, to] = value === "today" ? [day, day] : value === "next7" ? [day, addDays(day, 6)] : [monday, addDays(monday, 6)];
  return due >= from && due <= to;
}

type Filtered = Pick<InboxRow, "taskId" | "kind" | "unread" | "unreadKinds" | "kinds" | "actors" | "actor" | "at">;

function holds(row: Filtered, one: InboxCondition, task: InboxTask | null, now: number): boolean {
  const wanted = new Set(one.values);
  const among = (values: readonly (string | null | undefined)[]): boolean => values.some((value) => value != null && wanted.has(value));
  const turned = (is: boolean): boolean => is !== (one.not === true);
  if (one.field === "unread") return turned(wanted.has(row.unread ? "unread" : "read"));
  if (one.field === "kind") return turned(among([row.kind, ...(row.unreadKinds ?? []), ...(row.kinds ?? [])]));
  if (one.field === "from") return turned(among([row.actor?.id, ...(row.actors ?? [])]));
  if (one.field === "received") return turned(row.at >= since(one.values, now));
  if (task === null) return false;
  switch (one.field) {
    case "status": return turned(wanted.has(task.status));
    case "priority": return turned(wanted.has(task.priority));
    case "working": return turned(wanted.has(String(task.working)));
    case "project": return turned(wanted.has(task.projectId ?? "none"));
    case "assignee": {
      const whom = [task.agentId, task.personId, task.squadId];
      return turned(among(whom) || (wanted.has("none") && whom.every((id) => id == null)));
    }
    case "label": return turned(among(task.labelIds));
    case "due": return turned(one.values.some((value) => dueIs(value as string, task, today(now))));
  }
}

/** `held` names the rows being looked at, which stay though they are now read. A row of no task answers nothing about a task. */
export function filterRows<R extends Filtered>(rows: readonly R[], filter: InboxFilter, taskOf: (taskId: string) => InboxTask | null, held: readonly (string | null | undefined)[] = [], now = Date.now()): R[] {
  const asked = conditions(filter);
  if (asked.length === 0) return [...rows];
  return rows.filter((row) => asked.every((one) => (one.field === "unread" && held.includes(row.taskId)) || holds(row, one, taskOf(row.taskId), now)));
}

const PARAM: Record<InboxField, string> = { unread: "unread", kind: "kind", from: "actor", received: "since", status: "status", priority: "priority", working: "working", project: "projectId", assignee: "assignee", label: "labelId", due: "due" };

/** The archive's filter as the server takes it. */
export function filterQuery(filter: InboxFilter, now = Date.now()): string {
  const asked = conditions(filter);
  const sent = asked.map((one) => {
    const values =
      one.field === "received" ? [String(since(one.values, now))]
      : one.field === "unread" ? one.values.map((value) => (value === "unread" ? "1" : "0"))
      : one.field === "working" ? one.values.map((value) => (value === "true" ? "1" : "0"))
      : one.values.map(String);
    return `&${PARAM[one.field]}=${values.map(encodeURIComponent).join(",")}`;
  });
  const turned = asked.filter((one) => one.not === true).map((one) => PARAM[one.field]);
  return `${sent.join("")}${turned.length === 0 ? "" : `&not=${turned.join(",")}`}${asked.some((one) => one.field === "due") ? `&today=${today(now)}` : ""}`;
}

export const INBOX_FIELD_NAME: Record<InboxField, string> = {
  unread: "Read state", kind: "Kind", from: "From", received: "Received", status: "Status", priority: "Priority", working: "Agent status", project: "Project", assignee: "Assignee", label: "Label", due: "Due",
};

export interface InboxNamed extends Named {
  squads: readonly { id: string; name: string }[];
}

export function inboxChoices(field: InboxField, named: InboxNamed): Choice[] {
  const pairs = (values: readonly (readonly [string, string])[]): Choice[] => values.map(([value, label]) => ({ value, label }));
  const own = (): Choice[] => [...choices("creator", named), ...named.squads.map((one) => ({ value: one.id, label: one.name }))];
  switch (field) {
    case "unread": return pairs([["unread", "Unread"], ["read", "Read"]]);
    case "kind": return INBOX_KINDS.map((value) => ({ value, label: KIND_NAME[value] ?? value }));
    case "from": return choices("creator", named);
    case "received": return pairs([["today", "Today"], ["7d", "Last 7 days"], ["30d", "Last 30 days"]]);
    case "working": return pairs([["true", "Agent working"], ["false", "No agent working"]]);
    case "assignee": return [{ value: "none", label: "Unassigned" }, ...own()];
    default: return choices(field, named);
  }
}

export function inboxWords(one: InboxCondition, named: InboxNamed): string {
  const words = new Map(inboxChoices(one.field, named).map((choice) => [choice.value, choice.label]));
  const said = one.values.map((value) => words.get(value as string) ?? "Unknown");
  const shown = said.length > 3 ? `${said.slice(0, 3).join(", ")} and ${said.length - 3} more` : said.join(", ");
  return `${INBOX_FIELD_NAME[one.field]}${one.not === true ? " is not" : ":"} ${shown}`;
}

export const KIND_NAME: Record<string, string> = {
  assigned: "Assigned to you", unassigned: "Unassigned from you", assignee_changed: "Assignee changes", task_created: "New tasks", mentioned: "Mentions",
  app_request: "App requests", agent_approval: "Approvals", doc_mentioned: "Mentions in documents", doc_comment: "Document comments", new_comment: "Comments",
  status_changed: "Status changes", priority_changed: "Priority changes", start_date_changed: "Start dates", due_date_changed: "Due dates", task_failed: "Failed runs",
  autopilot_paused: "Paused autopilots", snoozed: "Back from snooze", project_owner_joined: "Owners joining projects",
  agent_question: "Questions", question_follow_up: "Follow-ups", reaction: "Reactions", subtasks_done: "Subtasks done", quick_task_done: "Tasks filed for you", quick_task_failed: "Tasks not filed",
};
