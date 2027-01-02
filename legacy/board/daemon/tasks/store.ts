import type { AskReason, Executor, LastRun, TaskCode, TaskRun, Verdict, WaitReason, Woken } from "@reemoat/board";

export const TASK_STATUSES = ["ready", "running", "needs_you", "review", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export type StoredTaskStatus = Exclude<TaskStatus, "needs_you">;
export const STORED_TASK_STATUSES: readonly StoredTaskStatus[] = ["ready", "running", "review", "done"];
export const CREATED_TASK_STATUSES: readonly StoredTaskStatus[] = ["ready", "review", "done"];

export const TASK_ASSIGNEES = ["nobody", "agent", "you"] as const;
export type TaskAssignee = (typeof TASK_ASSIGNEES)[number];

export function isTaskAssignee(value: unknown): value is TaskAssignee {
  return (TASK_ASSIGNEES as readonly unknown[]).includes(value);
}

export const MAX_TASKS = 500;
export const MAX_TASK_TITLE_CHARS = 120;
export const MAX_TASK_BRIEF_CHARS = 16_000;
export const MAX_TASK_SUMMARY_CHARS = 2_000;
export const MAX_TASK_KEY_CHARS = 64;
export const MAX_TASK_LABELS = 16;
export const MAX_TASK_LABEL_CHARS = 32;
const LABEL = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

export function labelsOf(value: unknown): string[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_TASK_LABELS) return null;
  const out: string[] = [];
  for (const one of value) {
    if (typeof one !== "string" || one.length > MAX_TASK_LABEL_CHARS || !LABEL.test(one)) return null;
    if (!out.includes(one)) out.push(one);
  }
  return out;
}

export interface TaskFile {
  id: string;
  name: string;
  mime: string | null;
  bytes: number;
}

export const MAX_TASK_FILES = 100;
export const MAX_TASK_FILE_BYTES = 1024 * 1024 * 1024;
export const MAX_PENDING_TASK_FILES = 20;

export function taskFilesOf(value: unknown): TaskFile[] {
  if (!Array.isArray(value)) return [];
  const out: TaskFile[] = [];
  for (const one of value.slice(0, MAX_TASK_FILES)) {
    const file = one as Record<string, unknown> | null;
    if (file === null || typeof file !== "object") continue;
    const { id, name, mime, bytes } = file;
    if (typeof id !== "string" || !/^u_[0-9a-f]{16}$/.test(id) || typeof name !== "string" || name.length === 0 || name.length > 256) continue;
    if (!(mime === null || (typeof mime === "string" && mime.length <= 128)) || typeof bytes !== "number" || !Number.isInteger(bytes) || bytes < 0) continue;
    out.push({ id, name, mime, bytes });
  }
  return out;
}

export interface TaskFlow {
  column: string;
  entry: number;
  enteredAt: number;
  epoch: number;
  budget: number | null;
  labels: string[];
  visits: Record<string, number>;
  code: TaskCode | null;
  workdir: string | null;
  run: TaskRun | null;
  runs: number;
  verdicts: Verdict[];
  ask: { reason: AskReason; entry: number; at: number; detail: string } | null;
  wait: { reason: WaitReason; entry: number; since: number; detail: string } | null;
  judging: { judge: string; entry: number; since: number } | null;
  moving: { kind: "handoff" | "sync"; since: number } | null;
  from: { column: string; exit: string | null } | null;
  last: LastRun | null;
  notes: string[];
  links: Record<string, { column: string | null; executor: Executor; at?: number }>;
  project?: string | null;
  handoff?: { to: string; name: string; since: number; tries: number; nextAt: number; epoch: number } | null;
  files?: TaskFile[];
  pendingFiles?: TaskFile[];
  rank?: number | null;
  woken?: Woken | null;
}

export const LEGACY_COLUMNS: Readonly<Record<StoredTaskStatus, string>> = { ready: "backlog", running: "running", review: "review", done: "done" };

export function flowOf(status: StoredTaskStatus, at: number): TaskFlow {
  return {
    column: LEGACY_COLUMNS[status],
    entry: 0,
    enteredAt: at,
    epoch: 0,
    budget: null,
    labels: [],
    visits: {},
    code: null,
    workdir: null,
    run: null,
    runs: 0,
    verdicts: [],
    ask: null,
    wait: null,
    judging: null,
    moving: null,
    from: null,
    last: null,
    notes: [],
    links: {},
  };
}

export interface TaskRecord {
  id: string;
  title: string;
  brief: string;
  status: StoredTaskStatus;
  summary: string | null;
  summaryAt: number | null;
  summaryBy: string | null;
  agent: string;
  customAgent: string | null;
  assignee: TaskAssignee;
  cwd: string;
  key: string | null;
  createdAt: number;
  updatedAt: number;
  flow: TaskFlow;
}

export interface TaskEvent {
  seq: number;
  at: number;
  kind: TaskEventKind;
  entry: number;
  revision: number;
  text: string;
  column: string | null;
  to: string | null;
  exit: string | null;
  by: string | null;
  confidence: number | null;
  executor: string | null;
  session: string | null;
}

export const TASK_EVENT_KINDS = ["created", "moved", "started", "ended", "stopped", "failed", "verdict", "waiting", "asked", "note"] as const;
export type TaskEventKind = (typeof TASK_EVENT_KINDS)[number];

export const MAX_TASK_EVENTS = 200;
export const MAX_TASK_COMMENTS = 200;
export const MAX_COMMENT_CHARS = 8_000;

export const COMMENT_KINDS = ["question", "stop", "report", "comment"] as const;
export type CommentKind = (typeof COMMENT_KINDS)[number];

export interface TaskComment {
  id: string;
  at: number;
  kind: CommentKind;
  author: string;
  text: string;
  sessionId: string | null;
  request: { kind: "permission" | "elicitation"; id: string } | null;
  entry: number;
  delivered: boolean;
  files?: TaskFile[];
}

export interface TaskTombstone {
  id: string;
  epoch: number;
  movedTo: string;
  at: number;
  workdir: string | null;
  branch: string | null;
}

export const TOMBSTONE_KEEP_MS = 30 * 24 * 60 * 60 * 1000;

export interface TaskAttachment {
  taskId: string;
  sessionId: string;
  attachedAt: number;
}

export interface TaskStore {
  list(): TaskRecord[];
  get(id: string): TaskRecord | null;
  byKey(key: string): TaskRecord | null;
  save(task: TaskRecord): void;
  remove(id: string): void;
  attachments(): TaskAttachment[];
  attach(taskId: string, sessionId: string, at: number): void;
  detach(sessionId: string): void;
  events(taskId: string): TaskEvent[];
  addEvent(taskId: string, event: Omit<TaskEvent, "seq">): TaskEvent;
  comments(taskId: string): TaskComment[];
  saveComment(taskId: string, comment: TaskComment): void;
  tombstones(): TaskTombstone[];
  tombstone(stone: TaskTombstone): void;
  retire(id: string): void;
  forgetTombstone(id: string): void;
}

export interface BoardRevision {
  revision: number;
  hash: string;
  text: string;
  at: number;
}

export const MAX_BOARD_REVISIONS = 20;

export interface BoardConfigStore {
  current(): BoardRevision | null;
  list(): BoardRevision[];
  save(revision: BoardRevision): void;
}

export class MemoryBoardConfigStore implements BoardConfigStore {
  private readonly rows: BoardRevision[] = [];

  current(): BoardRevision | null {
    return this.rows.at(-1) ?? null;
  }

  list(): BoardRevision[] {
    return [...this.rows];
  }

  save(revision: BoardRevision): void {
    const at = this.rows.findIndex((row) => row.revision === revision.revision);
    if (at >= 0) this.rows.splice(at, 1);
    this.rows.push(revision);
    this.rows.sort((a, b) => a.revision - b.revision);
    while (this.rows.length > MAX_BOARD_REVISIONS) this.rows.shift();
  }
}

export class MemoryTaskStore implements TaskStore {
  private readonly tasks = new Map<string, TaskRecord>();
  private readonly bySession = new Map<string, TaskAttachment>();
  private readonly history = new Map<string, TaskEvent[]>();
  private readonly feed = new Map<string, TaskComment[]>();
  private readonly stones = new Map<string, TaskTombstone>();
  private seq = 0;

  list(): TaskRecord[] {
    return [...this.tasks.values()].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
  }

  get(id: string): TaskRecord | null {
    return this.tasks.get(id) ?? null;
  }

  byKey(key: string): TaskRecord | null {
    for (const task of this.tasks.values()) if (task.key === key) return task;
    return null;
  }

  save(task: TaskRecord): void {
    this.tasks.set(task.id, { ...task, createdAt: this.tasks.get(task.id)?.createdAt ?? task.createdAt });
  }

  remove(id: string): void {
    this.tasks.delete(id);
    this.history.delete(id);
    this.feed.delete(id);
    for (const [sessionId, attachment] of this.bySession) {
      if (attachment.taskId === id) this.bySession.delete(sessionId);
    }
  }

  events(taskId: string): TaskEvent[] {
    return [...(this.history.get(taskId) ?? [])];
  }

  addEvent(taskId: string, event: Omit<TaskEvent, "seq">): TaskEvent {
    const stored = { ...event, seq: ++this.seq };
    const list = this.history.get(taskId) ?? [];
    list.push(stored);
    while (list.length > MAX_TASK_EVENTS) list.shift();
    this.history.set(taskId, list);
    return stored;
  }

  comments(taskId: string): TaskComment[] {
    return [...(this.feed.get(taskId) ?? [])];
  }

  saveComment(taskId: string, comment: TaskComment): void {
    const list = (this.feed.get(taskId) ?? []).filter((one) => one.id !== comment.id);
    list.push(comment);
    list.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
    while (list.length > MAX_TASK_COMMENTS) list.shift();
    this.feed.set(taskId, list);
  }

  tombstones(): TaskTombstone[] {
    return [...this.stones.values()];
  }

  tombstone(stone: TaskTombstone): void {
    this.stones.set(stone.id, stone);
  }

  retire(id: string): void {
    this.tasks.delete(id);
    this.history.delete(id);
    this.feed.delete(id);
  }

  forgetTombstone(id: string): void {
    this.stones.delete(id);
  }

  attachments(): TaskAttachment[] {
    return [...this.bySession.values()].sort((a, b) => a.attachedAt - b.attachedAt);
  }

  attach(taskId: string, sessionId: string, at: number): void {
    this.bySession.set(sessionId, { taskId, sessionId, attachedAt: at });
  }

  detach(sessionId: string): void {
    this.bySession.delete(sessionId);
  }
}
