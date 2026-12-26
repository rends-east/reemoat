import { accessChoice } from "../agents/model";
import type { Agent, Machine } from "../types";

export type AgentState = "working" | "idle" | "offline" | "archived";

export const STATE_WORD: Record<AgentState, string> = { working: "Working", idle: "Idle", offline: "Offline", archived: "Archived" };

export function stateOf(agent: Pick<Agent, "archived" | "online" | "busy" | "load">): AgentState {
  if (agent.archived === true) return "archived";
  if (!agent.online) return "offline";
  return agent.busy || agent.load === "working" ? "working" : "idle";
}

/** Who may start it, in a few words; null where the list says nothing, as to a guest. */
export function whoWords(access: Agent["access"]): string | null {
  if (access === undefined) return null;
  const { choice, people } = accessChoice(access);
  if (choice === "me") return "Only its owner";
  if (choice === "everyone") return "Everyone";
  return people.length === 1 ? "Its owner and 1 other" : `Its owner and ${people.length} others`;
}

export function runtimeOf(agent: Pick<Agent, "harness" | "machineId">, machines: readonly Pick<Machine, "id" | "harnesses">[]): { id: string; name: string } | null {
  if (agent.harness === "") return null;
  const found = machines.find((one) => one.id === agent.machineId)?.harnesses.find((one) => one.id === agent.harness);
  return { id: agent.harness, name: found?.name ?? agent.harness };
}

export type AgentTab = "all" | "mine" | "archived";

export type AgentScope = "all" | "mine";

/** Archived is read through the scope the person last chose: Mine, then Archived, is the archived agents that are theirs. */
export function listedAgents<A extends Agent>(tab: AgentTab, scope: AgentScope, active: readonly A[], archived: readonly A[], mine: (agent: A) => boolean): A[] {
  const from = tab === "archived" ? archived : active;
  return scope === "mine" && tab !== "all" ? from.filter(mine) : [...from];
}
