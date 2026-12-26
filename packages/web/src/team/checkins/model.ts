/** Words of check-ins. No React, so the checks can run it. */
import { ApiError, errorText } from "../../http";
import type { CheckinView } from "./types";

export const EVERY_NAME: Record<string, string> = { 1800: "Every 30 minutes", 3600: "Every hour", 14400: "Every 4 hours", 86400: "Once a day" };

const PAUSED: Record<string, string> = {
  idle_paused: "Paused: nothing has happened in the project for 5 days. A message in the chat starts it again.",
  project_closed: "Paused: the project was closed or its lead changed.",
  session_archived: "Paused: its chat was archived or deleted.",
  permission_revoked: "Paused: whoever it runs for may no longer start the lead.",
};

export const pausedWords = (reason: string | null): string => PAUSED[reason ?? ""] ?? "Paused.";

/** A skipped one made no run, so the time of the last run is not its own. */
export const skipped = (outcome: string | null): boolean => outcome?.startsWith("skipped_") === true;

export function outcomeWords(view: Pick<CheckinView, "status"> & { checkin: Pick<CheckinView["checkin"], "lastOutcome" | "lastNote"> }): string {
  const { lastOutcome, lastNote } = view.checkin;
  if (view.status === "running") return "A check is running now.";
  switch (lastOutcome) {
    case null: return "None yet.";
    case "triggered": return "Started.";
    case "reported": return "The lead wrote in the chat.";
    case "silent": return lastNote === null ? "Nothing needed you." : `Nothing needed you: ${lastNote}`;
    case "failed": return view.status === "timeout" ? "It ran out of time." : "It failed.";
    case "cancelled": return "It was stopped.";
    case "skipped_no_change": return "The last one due was skipped: nothing had changed.";
    case "skipped_offline": return "The last one due was skipped: the lead was offline.";
    default: return lastOutcome.replaceAll("_", " ");
  }
}

export const NOT_YOURS = "Check-ins run in one person's chat with the lead. Only that person sees and changes them; where there is nobody, an owner or an admin turns them on.";

const REFUSALS: Record<string, string> = {
  checkin_forbidden: NOT_YOURS,
  chat_busy: "The lead is busy in that chat. Try again in a moment.",
  lead_offline: "The lead's machine is offline, so it cannot check in now.",
};

export function checkinRefusal(cause: unknown): string {
  if (!ApiError.isApiError(cause)) return errorText(cause);
  if (cause.code === "checkin_unavailable") return `It cannot check in: ${cause.message}.`;
  return REFUSALS[cause.code] ?? errorText(cause);
}
