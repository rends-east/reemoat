/** A chat before its first message, and what a row says of one; no React, so the checks can run it. */
import { startBar } from "../agents/model.js";
import { plainLine } from "../plainLine.js";
import { day } from "../parts.js";
import { zoneOf } from "../prefs.js";
import { decomposed } from "../talk.js";
import type { Agent } from "../types";
import type { Chat } from "./model";
import { quietLine } from "./words.js";

const DRAFT = "new:";

/** The id an unsent chat goes by: what is written in it is kept by its agent. */
export const draftId = (agentId: string): string => `${DRAFT}${agentId}`;
export const draftAgent = (chatId: string): string | null => (chatId.startsWith(DRAFT) ? chatId.slice(DRAFT.length) : null);

export function draftChat(agentId: string, me: string | undefined, projectId: string | null = null): Chat {
  return { id: draftId(agentId), agentId, title: "", status: "active", createdAt: 0, lastAt: 0, last: null, unread: 0, run: null, machineOwner: me ?? null, projectId };
}

export const usable = (agent: Agent): boolean => !agent.archived && startBar(agent) === null;

/** The chosen one if it can still be talked to, else the last talked to, else one's own first. */
export function preferredAgent(agents: readonly Agent[], chats: readonly Chat[], chosen: string | undefined, me: string | undefined): Agent | undefined {
  const open = agents.filter(usable);
  const last = [...chats].filter((one) => one.lead == null && one.channel == null).sort((a, b) => b.lastAt - a.lastAt);
  return open.find((one) => one.id === chosen) ?? last.map((chat) => open.find((one) => one.id === chat.agentId)).find((one) => one !== undefined) ?? open.find((one) => one.owner?.id === me) ?? open[0];
}

/** What stands after the agent's name in a row: the state in words, else the last words. */
function comesBack(at: number, now: number): string {
  const timeZone = zoneOf();
  const time = new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone });
  return day(at) === day(now) ? `Comes back at ${time}` : `Comes back ${day(at)} at ${time}`;
}

export function rowState(chat: Chat, offlineOn: string | null): string {
  if (chat.run !== null) {
    if (offlineOn !== null && chat.run.status === "queued") return `Waiting for ${offlineOn === "" ? "its machine" : offlineOn}`;
    return chat.run.status === "queued" ? "Queued" : chat.run.status === "waiting_folder" ? "Waiting for its folder" : "Working…";
  }
  if (chat.wakeAt != null) return comesBack(chat.wakeAt, Date.now());
  if ((chat.wakes ?? 0) > 0) return "Waits to come back";
  const last = chat.last;
  if (last === null) return "No messages yet";
  if (last.kind === "no_response") return "No reply";
  if (last.kind === "error") return "Could not answer";
  if (last.kind === "stopped") return "Stopped";
  if (last.kind === "wakeup") return "Woken by a wake-up";
  if (last.kind === "project_notice") return quietLine({ kind: last.kind, text: last.excerpt }) ?? "";
  return `${last.by === "person" ? "You: " : ""}${plainLine(decomposed(last.excerpt).text)}`;
}
