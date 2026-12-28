/** The inbox in words and times; no React, so the checks can run it. */
import { actorName, type Names } from "./talk";
import type { InboxRow } from "./types";
import { zoneOf, today, zoneTime } from "./prefs.js";
import { localDay } from "./ties.js";

/** What happened, said about the newest notice of a row. */
export function noticeWords(row: Pick<InboxRow, "kind" | "actor" | "details">, names: Names, me: string | undefined): string {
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
    case "task_failed":
      return who === null ? "A run failed" : `${who}'s run failed`;
    case "autopilot_paused":
      return "Autopilot paused: nearly every run failed";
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

export type Sleep = "hour" | "tomorrow" | "week";

export const SLEEP_NAME: Record<Sleep, string> = { hour: "For an hour", tomorrow: "Until tomorrow", week: "Until next week" };

/** Tomorrow and next week (Monday) begin at 9 in the morning, on the reader's clock. */
export function sleepUntil(choice: Sleep, now: number): number {
  if (choice === "hour") return now + 3_600_000;
  const day = new Date(`${today(now)}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + (choice === "tomorrow" ? 1 : (8 - day.getUTCDay()) % 7 || 7));
  return zoneTime(`${day.toISOString().slice(0, 10)}T09:00`);
}

/** The moment a snooze means, short: the day near by name, else by date. */
export function sleepWords(at: number, now: number): string {
  const day = localDay(at);
  const name =
    day === localDay(now)
      ? "Today"
      : day === localDay(now + 86_400_000)
        ? "Tomorrow"
        : new Date(at).toLocaleDateString("en", at - now < 7 * 86_400_000 ? { weekday: "short", timeZone: zoneOf() } : { month: "short", day: "numeric", timeZone: zoneOf() });
  return `${name}, ${new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hourCycle: "h23", timeZone: zoneOf() }).replace(/^0(?=\d)/, "")}`;
}

export const wakeWords = (at: number): string => new Date(at).toLocaleString("en", { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: zoneOf() });

/** A `datetime-local` value, or null where it is not a time within the next 366 days. */
export function ownTime(value: string, now: number): number | null {
  const at = new Date(value).getTime();
  return Number.isFinite(at) && at > now && at <= now + 366 * 86_400_000 ? at : null;
}

/** What the inbox is narrowed to; "" is any. */
export interface InboxFilter {
  kind: string;
  projectId: string;
  unread: boolean;
}

export const NO_FILTER: InboxFilter = { kind: "", projectId: "", unread: false };

export function readFilter(stored: string): InboxFilter {
  try {
    const found = JSON.parse(stored) as Partial<InboxFilter> | null;
    return { kind: typeof found?.kind === "string" ? found.kind : "", projectId: typeof found?.projectId === "string" ? found.projectId : "", unread: found?.unread === true };
  } catch {
    return NO_FILTER;
  }
}

/** `held` is the row being looked at, which stays though it is now read. A row with no task is in no project. */
export function filterRows<R extends Pick<InboxRow, "taskId" | "kind" | "unread" | "unreadKinds">>(rows: readonly R[], filter: InboxFilter, projectOf: (taskId: string) => string | null, held: string | null = null): R[] {
  return rows.filter(
    (row) => (filter.kind === "" || row.kind === filter.kind || row.unreadKinds?.includes(filter.kind) === true) && (filter.projectId === "" || projectOf(row.taskId) === filter.projectId) && (!filter.unread || row.unread || row.taskId === held),
  );
}

export const filterQuery = (filter: InboxFilter): string =>
  `${filter.kind === "" ? "" : `&kind=${encodeURIComponent(filter.kind)}`}${filter.projectId === "" ? "" : `&projectId=${encodeURIComponent(filter.projectId)}`}${filter.unread ? "&unread=1" : ""}`;

export const KIND_NAME: Record<string, string> = {
  assigned: "Assigned to you", unassigned: "Unassigned from you", assignee_changed: "Assignee changes", task_created: "New tasks", mentioned: "Mentions",
  app_request: "App requests", agent_approval: "Approvals", doc_mentioned: "Mentions in documents", doc_comment: "Document comments", new_comment: "Comments",
  status_changed: "Status changes", priority_changed: "Priority changes", start_date_changed: "Start dates", due_date_changed: "Due dates", task_failed: "Failed runs",
  autopilot_paused: "Paused autopilots", snoozed: "Back from snooze", project_owner_joined: "Owners joining projects",
  reaction: "Reactions", quick_task_done: "Tasks filed for you", quick_task_failed: "Tasks not filed",
};
