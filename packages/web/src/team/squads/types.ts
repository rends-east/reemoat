import type { TaskStatus } from "../types";

export type Routing = "leader" | "direct";

export interface SquadMember {
  type: "agent" | "person";
  id: string;
  role: string;
}

export interface Squad {
  id: string;
  name: string;
  description: string;
  instructions: string;
  routing: Routing;
  leaderId: string;
  members: SquadMember[];
  createdBy: string;
  archivedAt: number | null;
  may: { change: boolean };
}

export type AgentState = "archived" | "working" | "idle" | "unstable" | "offline";

export interface SquadAgentStatus {
  agentId: string;
  status: AgentState;
  tasks: { id: string; key: string; title: string; status: TaskStatus }[];
  lastWorkAt: number | null;
}

export interface Brief {
  agentId: string;
  text: string;
}
