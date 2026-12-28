/** What the server answers with, as far as this package reads it; a row may carry more. */

export interface Me {
  id: string;
  name: string;
}

export interface WorkspaceRow {
  id: string;
  name: string;
  slug: string;
  prefix: string;
  role: string;
}

export interface Machine {
  id: string;
  name: string;
  online: boolean;
}

export interface Agent {
  id: string;
  name: string;
  machineId: string;
  online?: boolean;
  archived?: boolean;
}

export interface Project {
  id: string;
  name: string;
}

export interface Member {
  userId: string;
  name: string;
  email: string | null;
  role: string;
}

export interface Squad {
  id: string;
  name: string;
}

export interface Label {
  id: string;
  name: string;
}

export type PropertyValue = string | number | boolean;

export interface Property {
  id: string;
  name: string;
  type: "select" | "number" | "date" | "text" | "checkbox" | "person" | "link";
  options: { id: string; name: string }[];
  archived: boolean;
}

export interface Run {
  id: string;
  taskId: string | null;
  chatId: string | null;
  agentId: string;
  status: string;
  queuedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  text: string | null;
  error: { code: string; message: string } | null;
  lastEvent: number;
}

export interface RunEvent {
  seq: number;
  at: number;
  kind: string;
  data: unknown;
}

export interface Task {
  id: string;
  number: number;
  /** `PREFIX-number`, which names the task wherever an id does. */
  key: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  agentId: string | null;
  personId: string | null;
  squadId: string | null;
  projectId: string | null;
  labelIds: string[];
  /** What is set, by the property's id; a server without them leaves it out. */
  properties?: Record<string, PropertyValue>;
  dueOn: string | null;
  /** The newest run. */
  run: Run | null;
}

export interface Comment {
  id: string;
  text: string;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  by: "person" | "agent";
  text: string;
  runId: string | null;
}

export interface Doc {
  id: string;
  number: number;
  title: string;
  revision: number;
  content?: string;
}

export interface FileRow {
  id: string;
  name: string;
  size: number;
}

const FINAL = new Set(["succeeded", "failed", "cancelled"]);

export const isFinished = (run: Run): boolean => FINAL.has(run.status);
