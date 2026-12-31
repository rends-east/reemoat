import { isNote, type Mention } from "./mentions.js";

export type Reason = "issue_assignee" | "mention_agent" | "thread_parent" | "conversation_continuation";

export interface Chosen {
  agentId: string;
  reason: Reason;
  squadId?: string;
}

export interface Said {
  text: string;
  mentions: Mention[];
  byAgent: boolean;
  assignee: string | null;
  parent: { author: "person" | "agent" | "system"; authorId: string; deleted: boolean } | null;
  top: { author: "person" | "agent" | "system"; mentions: Mention[]; ran: string[] } | null;
}

const because = (reason: Reason, ...agents: string[]): Chosen[] => agents.map((agentId) => ({ agentId, reason }));
export const agentsIn = (mentions: Mention[]): string[] => mentions.filter((one) => one.type === "agent").map((one) => one.id);

export function route(said: Said): Chosen[] {
  const { parent, top, assignee } = said;
  if (isNote(said.text)) return [];
  const named = agentsIn(said.mentions);
  if (named.length > 0) return because("mention_agent", ...named);
  if (said.mentions.length > 0) return [];
  if (said.byAgent) return [];
  if (parent !== null && parent.author === "agent" && !parent.deleted) return because("thread_parent", parent.authorId);
  if (parent !== null && top !== null && top.author === "person") {
    const first = agentsIn(top.mentions)[0];
    if (first !== undefined) return because("conversation_continuation", first);
    if (top.ran.length > 0) return because("conversation_continuation", ...top.ran);
  }
  if (parent !== null && (parent.author === "person" || parent.deleted)) return [];
  return assignee === null ? [] : because("issue_assignee", assignee);
}
