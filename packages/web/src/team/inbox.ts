/** The inbox in words and times; no React, so the checks can run it. */
import { actorName, type Names } from "./talk";
import type { InboxRow } from "./types";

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
      return by("created it in your name", "Created in your name");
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
    case "task_failed":
      return who === null ? "A run failed" : `${who}'s run failed`;
    case "autopilot_paused":
      return "Autopilot paused: nearly every run failed";
    case "snoozed":
      return "Back from snooze";
    default:
      return "Updated";
  }
}

export type Sleep = "hour" | "tomorrow" | "week";

export const SLEEP_NAME: Record<Sleep, string> = { hour: "For an hour", tomorrow: "Until tomorrow", week: "Until next week" };

/** Tomorrow and next week (Monday) begin at 9 in the morning, local time. */
export function sleepUntil(choice: Sleep, now: number): number {
  if (choice === "hour") return now + 3_600_000;
  const day = new Date(now);
  day.setDate(day.getDate() + (choice === "tomorrow" ? 1 : (8 - day.getDay()) % 7 || 7));
  day.setHours(9, 0, 0, 0);
  return day.getTime();
}

export const wakeWords = (at: number): string => new Date(at).toLocaleString("en", { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

/** A `datetime-local` value, or null where it is not a time within the next 366 days. */
export function ownTime(value: string, now: number): number | null {
  const at = new Date(value).getTime();
  return Number.isFinite(at) && at > now && at <= now + 366 * 86_400_000 ? at : null;
}
