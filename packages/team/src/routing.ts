import { isNote, type Mention } from "./mentions.js";

export type Reason = "issue_assignee" | "mention_agent" | "thread_parent" | "conversation_continuation";

export interface Chosen {
  agentId: string;
  reason: Reason;
  /** The squad it is called as the leader of. */
  squadId?: string;
}

export interface Said {
  text: string;
  mentions: Mention[];
  byAgent: boolean;
  /** The task's agent. */
  assignee: string | null;
  /** The comment answered directly. */
  parent: { author: "person" | "agent" | "system"; authorId: string; deleted: boolean } | null;
  /** The top-level comment of the thread, when this one is a reply. */
  top: { author: "person" | "agent" | "system"; mentions: Mention[]; ran: string[] } | null;
}

const because = (reason: Reason, ...agents: string[]): Chosen[] => agents.map((agentId) => ({ agentId, reason }));
export const agentsIn = (mentions: Mention[]): string[] => mentions.filter((one) => one.type === "agent").map((one) => one.id);

/** Which agents a comment starts: the contract's table, line by line, the first that matches. */
export function route(said: Said): Chosen[] {
  const { parent, top, assignee } = said;
  if (isNote(said.text)) return []; // 1
  const named = agentsIn(said.mentions);
  if (named.length > 0) return because("mention_agent", ...named); // 2
  if (said.mentions.length > 0) return []; // 3
  if (said.byAgent) return []; // 4
  if (parent !== null && parent.author === "agent" && !parent.deleted) return because("thread_parent", parent.authorId); // 5
  if (parent !== null && top !== null && top.author === "person") {
    const first = agentsIn(top.mentions)[0];
    if (first !== undefined) return because("conversation_continuation", first); // 6
    if (top.ran.length > 0) return because("conversation_continuation", ...top.ran); // 7
  }
  if (parent !== null && (parent.author === "person" || parent.deleted)) return []; // 8
  return assignee === null ? [] : because("issue_assignee", assignee); // 9, 10
}
