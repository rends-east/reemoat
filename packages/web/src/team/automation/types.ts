/** What the team server says of work that starts by itself. */

export interface Quiet {
  off?: true;
  start?: string;
  end?: string;
  timezone?: string;
}

export type AutopilotMode = "create_task" | "run_only";
export type AutopilotStatus = "active" | "paused" | "archived";
export type TriggerKind = "schedule" | "webhook";

export interface Autopilot {
  id: string;
  title: string;
  prompt: string;
  projectId: string | null;
  assignee: { type: "agent" | "squad"; id: string };
  mode: AutopilotMode;
  status: AutopilotStatus;
  pauseReason: string | null;
  quiet: Quiet | null;
  taskTitle: string | null;
  subscribers: string[];
  collaborators: { userId: string; addedBy: string }[];
  createdBy: string;
  createdAt: number;
  lastRunAt: number | null;
  revision: number;
  may: { change: boolean; collaborate: boolean };
}

export interface ListedAutopilot extends Autopilot {
  triggerKinds: TriggerKind[];
  schedules: { cron: string; timezone: string | null; enabled: boolean }[];
  nextRunAt: number | null;
  lastStatus: FiringStatus | null;
}

export interface FilterCondition {
  path: string;
  op: string;
  values: unknown[];
}

export interface FilterRule {
  event: string;
  action?: string;
  conditions: FilterCondition[];
}

export interface Trigger {
  id: string;
  kind: TriggerKind;
  label: string;
  enabled: boolean;
  createdBy: string;
  cron: string | null;
  timezone: string | null;
  nextRunAt: number | null;
  source: "generic" | "github" | null;
  filters: FilterRule[] | null;
  /** Told only to who may change the autopilot; the page puts its own origin before it. */
  path: string | null;
  signed: boolean;
  secretLast4: string | null;
}

export type FiringStatus = "task_created" | "running" | "completed" | "failed" | "skipped";

export interface Firing {
  id: string;
  autopilotId: string;
  source: "schedule" | "webhook" | "manual";
  triggerId: string | null;
  status: FiringStatus;
  taskId: string | null;
  runId: string | null;
  plannedAt: number | null;
  startedAt: number | null;
  finishedAt: number | null;
  code: string | null;
  reason: string | null;
  result: string | null;
  payload?: unknown;
}

export interface Delivery {
  id: string;
  triggerId: string;
  status: "dispatched" | "rejected" | "ignored";
  code: string | null;
  event: string;
  at: number;
  fireId: string | null;
  replayOf: string | null;
  headers?: Record<string, string> | null;
  body?: unknown;
}

export type WakeKind = "at" | "every" | "cron" | "event";

export interface Condition {
  field?: "status" | "agent" | "label";
  equals?: string;
  children?: "done";
  pr?: "checks_finished" | "merged" | "conflicts";
  stage?: number;
  task?: string;
  is?: "done" | "ended" | "in_review" | "blocked";
}

export interface Wakeup {
  id: string;
  taskId: string;
  agentId: string;
  instruction: string;
  kind: WakeKind;
  at: number | null;
  seconds: number | null;
  cron: string | null;
  timezone: string | null;
  events: string[] | null;
  filter: Record<string, string> | null;
  condition: Condition | null;
  repeat: boolean;
  deadline: number | null;
  /** Set where the deadline was given as a time from now, which an edit keeps so. */
  deadlineSeconds?: number | null;
  onDeadline: "end" | "wake" | null;
  maxFires: number | null;
  fires: number;
  threadId: string | null;
  createdBy: string;
  byRun: string | null;
  enabled: boolean;
  pausedReason: "max_fires" | "rate" | "loop" | "chain_limit" | null;
  disabledAt: number | null;
  disabledBy: string | null;
  disabledReason: string | null;
  expiredAt: number | null;
  nextAt: number | null;
  problem: string | null;
  revision: number;
  may: { change: boolean };
  /** The three the list across tasks adds. */
  runs7?: number;
  /** A deadline and the times left; both null where it ends with the task. */
  ends?: { at: number | null; left: number | null };
  task?: { number: number; title: string };
}

/** A task's own say on "when subtasks are done"; `on` null is as the workspace. */
export interface ChildDone {
  on: boolean | null;
  instruction: string;
}

export interface BatchDone {
  done: string[];
  refused: { id: string; code: string }[];
}
