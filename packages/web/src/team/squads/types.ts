import type { AgentAvatarValue, TaskStatus } from "../types";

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
  emoji: string | null;
  avatar: AgentAvatarValue | null;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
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

export interface ExportMember {
  type: "agent" | "person";
  id: string;
  name: string;
  role: string;
  leader: boolean;
  closed: boolean;
}

export interface ExportSkill {
  id: string;
  name: string;
  source: { type: string; url?: string };
  agents: string[];
  closed: boolean;
}

export interface ExportPreview {
  members: ExportMember[];
  skills: ExportSkill[];
}

/** What of a squad is taken out; left out means everything that may be. */
export interface Taken {
  members?: { type: "agent" | "person"; id: string }[];
  skills?: string[];
}

export type ImportSource = { file: Blob; name: string } | { url: string } | ({ squadId: string; workspaceId: string } & Taken);

export interface Imported {
  taskId: string;
  number: number;
}
