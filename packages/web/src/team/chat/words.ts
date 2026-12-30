/** Chats in words: refusals, the quiet lines and wake-ups; no React, so the checks can run it. */
import { errorText, ApiError } from "../../http";
import { scheduleWords, spanWords } from "../automation/words";
import type { ChatMessage, ChatWakeup } from "./model";
import { zoneOf } from "../prefs.js";

export const CHAT_WORDS: Record<string, string> = {
  quoted_message_unavailable: "That message cannot be quoted any more. Take the quote off to send.",
  agent_runtime_required: "This agent’s machine was removed. Move the agent to another first.",
  not_retryable: "Only the latest failed answer can be tried again.",
  lead_chat: "A project's lead chat stays with its project.",
  chat_unavailable: "This chat takes no messages now: its project is archived or has another lead.",
  chat_forbidden: "This project's lead chat is somebody else's.",
  chat_busy: "The agent is busy in this chat. Try again when it has finished.",
  chat_wakeup_limit: "There are too many wake-ups: at most 10 in a chat and 50 of your own.",
  wakeup_over: "This wake-up is over.",
  not_restorable: "This wake-up can no longer be brought back.",
  too_many_pins: "At most 5 agents can be pinned. Unpin one first.",
  too_many_actions: "A workspace has at most 30 active quick actions.",
  other_target: "This action calls somebody else than the agent of this chat.",
  target_gone: "What this action calls is gone. Change the action in Settings.",
  not_waiting: "That message is no longer waiting.",
  chat_active: "Archive the chat before deleting it.",
  key_reused: "That was already sent with other words. Change the message and send it again.",
};

export const chatErrorText = (cause: unknown): string => (ApiError.isApiError(cause) ? CHAT_WORDS[cause.code] : undefined) ?? errorText(cause);

/** A message that is only a line about what happened; null for one somebody wrote. */
export function quietLine(message: Pick<ChatMessage, "kind" | "text" | "wakeup">): string | null {
  if (message.kind === "wakeup") return `Woken: ${message.wakeup?.title || "a wake-up"}`;
  if (message.kind === "project_notice") return message.text;
  return null;
}

export const NEXT_NOTE = "The running turn is stopped, and this goes next.";

const CONDITION_WORDS: Record<string, string> = { done: "is done", ended: "is done or cancelled", ready: "is ready for review" };

export function chatWakeWhen(one: Pick<ChatWakeup, "kind" | "nextAt" | "seconds" | "cron" | "timezone" | "condition">, taskName: (id: string) => string): string {
  if (one.kind === "at") return one.nextAt === null ? "Once" : `Once, ${new Date(one.nextAt).toLocaleString("en", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: zoneOf() })}`;
  if (one.kind === "check") return one.cron === null ? `Every ${spanWords(one.seconds ?? 0)}` : scheduleWords(one.cron, one.timezone);
  const c = one.condition ?? {};
  if (c.run !== undefined) return "When a run finishes";
  if (c.reply !== undefined) return `When a person answers on ${taskName(c.reply)}`;
  if (c.children !== undefined) return `When the subtasks of ${taskName(c.task ?? "")} are finished`;
  const names = (c.tasks ?? (c.task === undefined ? [] : [c.task])).map(taskName).join(", ");
  return `When ${names} ${CONDITION_WORDS[c.is ?? ""] ?? `is ${(c.is ?? "").replaceAll("_", " ")}`}`;
}

const ENDED: Record<string, string> = {
  person: "Cancelled",
  agent: "Cancelled by the agent",
  pressed: "Woken by hand",
  finished: "Finished with nothing to tell",
  no_access: "Off: the agent may no longer be started here",
  chain_limit: "Off: the chain of runs reached the workspace's limit",
  session_archived: "Cancelled with the chat's archiving",
  lead_removed: "Cancelled with the lead",
};

export const chatWakeState = (one: Pick<ChatWakeup, "state" | "reason">): string =>
  one.state === "active" ? "Waiting" : (ENDED[one.reason ?? ""] ?? { fired: "Fired", cancelled: "Cancelled", expired: "Gave up at its deadline", failed: "Failed" }[one.state]);

const RESTORE_MS = 10 * 60_000;
export const restorable = (one: Pick<ChatWakeup, "state" | "reason" | "endedAt">, now: number): boolean => one.state === "cancelled" && one.reason === "person" && one.endedAt !== null && now - one.endedAt < RESTORE_MS;
