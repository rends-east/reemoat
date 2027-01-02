import type { AgentState, Routing, Squad, SquadMember } from "./types";

const PREFIX = "squad:";

export const squadValue = (id: string): string => `${PREFIX}${id}`;
export const squadOfValue = (value: string): string | null => (value.startsWith(PREFIX) ? value.slice(PREFIX.length) : null);

export const ROUTING_NAME: Record<Routing, string> = { leader: "Through the leader", direct: "From one to the next" };

export const ROUTING_WORDS: Record<Routing, string> = {
  leader: "Each member reports back with the result, and the leader decides who goes next.",
  direct: "A member names who is next. The leader steps in when nobody is named, a run fails, or work goes back and forth too often.",
};

export const AGENT_STATE_WORD: Record<AgentState, string> = { archived: "Archived", working: "Working", idle: "Ready", unstable: "Connection just lost", offline: "Offline" };

export const startWords = (leader: string, squad: string): string => `${leader} will start, as the leader of ${squad}.`;

export function archiveWords(leader: string): string[] {
  return [
    `Its tasks stay with ${leader}, the leader, and are no longer the squad's.`,
    `Its autopilots are given to ${leader}.`,
    "No run is started or stopped by this. It cannot be brought back.",
  ];
}

export const memberKey = (one: Pick<SquadMember, "type" | "id">): string => `${one.type}:${one.id}`;

export const membersWords = (count: number): string => (count === 1 ? "1 member" : `${count} members`);

export const roleOf = (member: Pick<SquadMember, "role">): string => (member.role === "leader" ? "" : member.role);

export function addable<A extends { id: string; archived?: boolean }, P extends { userId: string; role: string }>(
  squad: Pick<Squad, "members">,
  agents: readonly A[],
  people: readonly P[],
): { agents: A[]; people: P[] } {
  const held = new Set(squad.members.map(memberKey));
  return {
    agents: agents.filter((one) => one.archived !== true && !held.has(`agent:${one.id}`)),
    people: people.filter((one) => one.role !== "guest" && !held.has(`person:${one.userId}`)),
  };
}
