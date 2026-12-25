export const STATUSES = ["backlog", "todo", "in_progress", "in_review", "blocked", "done", "cancelled"] as const;
export type TaskStatus = (typeof STATUSES)[number];

export type RunStatus = "queued" | "claimed" | "running" | "succeeded" | "failed" | "cancelled";

export interface Run {
  id: string;
  taskId: string;
  agentId: string;
  machineId: string;
  status: RunStatus;
  attempt: number;
  cancelling: boolean;
  queuedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  text: string | null;
  error: { code: string; message: string } | null;
  sessionId: string | null;
  lastEvent: number;
  startedBy?: string;
}

export interface RunEvent {
  seq: number;
  at: number;
  kind: string;
  data: unknown;
}

export type Priority = "urgent" | "high" | "medium" | "low";

export interface Task {
  id: string;
  number: number;
  title: string;
  description: string;
  status: TaskStatus;
  agentId: string | null;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  run: Run | null;
  projectId: string | null;
  /** `<prefix>-<number>`, as the server says it. */
  key: string;
  // The fields below have no API yet: only the demo sends them.
  priority?: Priority;
  labels?: string[];
  due?: number;
  parentId?: string;
}

export interface Agent {
  id: string;
  name: string;
  machineId: string;
  harness: string;
  cwd: string;
  instructions: string;
  online: boolean;
  busy: boolean;
  archived?: boolean;
}

export interface Machine {
  id: string;
  name: string;
  online: boolean;
  harnesses: { id: string; name: string }[];
  mine: boolean;
}

export type Role = "owner" | "admin" | "member" | "guest";

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  prefix: string;
  role: Role;
  pinned: boolean;
  /** Not told to a guest. */
  description?: string;
  context?: string;
}

export interface Member {
  userId: string;
  name: string;
  email: string | null;
  role: Role;
  /** A guest's alone. */
  projects?: string[];
}

export interface Invitation {
  id: string;
  email: string;
  role: Role;
  projects?: string[];
  invitedBy: string;
  createdAt: number;
  expiresAt: number;
}

export type InvitationState = "pending" | "accepted" | "declined" | "expired";

export interface OwnInvitation extends Invitation {
  workspace: { id: string; name: string; slug: string };
  state: InvitationState;
}

export interface Link {
  code: string;
  role: Role;
  expiresAt: number | null;
  usesLeft: number | null;
  createdBy: string;
}

export interface PublicLink {
  workspace: { name: string; slug: string };
  createdBy: { name: string };
  role: Role;
}

export interface Joined {
  workspace: { id: string; name: string; slug: string };
  role: Role;
}

export type Access = "workspace" | "private";

export interface Project {
  id: string;
  name: string;
  access: Access;
  /** The caller is in its list. */
  mine: boolean;
  manager: string | null;
}

export interface PrivateProject {
  id: string;
  name: string;
  people: Member[];
}

export type FeedEvent =
  | { seq: number; kind: "hidden" }
  | { seq: number; kind: "workspace.changed"; data: Partial<Workspace> & { id: string } }
  | { seq: number; kind: "member.added" | "member.changed" | "member.removed"; data: Member }
  | { seq: number; kind: "project.created" | "project.changed" | "project.people"; data: Omit<Project, "mine"> & { mine: boolean; people?: string[] } }
  | { seq: number; kind: "project.gone" | "task.gone"; data: { id: string } }
  | { seq: number; kind: "agent.created"; data: Agent }
  | { seq: number; kind: "task.created" | "task.changed"; data: Task }
  | { seq: number; kind: "run.changed"; data: Run }
  | { seq: number; kind: "run.events"; data: { run: string; last: number } };

export interface Comment {
  id: string;
  taskId: string;
  parentId: string | null;
  author: string;
  agentId: string | null;
  at: number;
  body: string;
}

export interface Step {
  id: string;
  verb: "read" | "edit" | "run" | "search";
  title: string;
  detail: string;
}

export type ChatMessage =
  | { id: string; role: "you"; at: number; text: string }
  | { id: string; role: "agent"; at: number; text: string; steps: Step[]; working: boolean; workedMs: number };

export interface Chat {
  id: string;
  agentId: string;
  title: string;
  unread: number;
  pinned: boolean;
  messages: ChatMessage[];
}

export interface Notice {
  id: string;
  taskId: string;
  text: string;
  at: number;
  unread: boolean;
}

export const isActive = (run: Run | null): boolean => run !== null && (run.status === "queued" || run.status === "claimed" || run.status === "running");
