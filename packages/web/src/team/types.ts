import type { Question } from "@reemoat/protocol";
export type { Question };
import type { BuilderTold } from "./agents/builder";
import type { GithubSettings, Repo } from "./git/types";
import type { Quiet } from "./automation/types";
import type { Category } from "./statuses";
import type { Given } from "./skills/types";
import type { PropertyValues, TeamProjectPlace, TeamProperty, TeamRunRepository, TeamRunUsage as RunUsage } from "@reemoat/protocol";
export type { PropertyType, PropertyValue, PropertyValues, TeamProperty } from "@reemoat/protocol";

/** A key of the workspace's statuses. */
export type TaskStatus = string;

export type RunStatus = "queued" | "claimed" | "waiting_folder" | "running" | "succeeded" | "failed" | "cancelled";

export interface Run {
  id: string;
  taskId: string;
  /** A run of a document, which has no task. */
  docId?: string | null;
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
  /** The status of the task when it was queued. */
  step?: string | null;
  /** Once it has ended; null or absent where nothing was reported. */
  usage?: RunUsage | null;
  startedBy?: string;
  /** The cause of the first try, kept through any retry. */
  firstCause?: string | null;
  /** Why it was started: `assign`, `status`, `comment`, `retry`, `blockers_done` or `child_done`. */
  cause?: string;
  triggerCommentId?: string | null;
  commentIds?: string[];
  given?: Given | null;
  try?: number;
  retryOf?: string | null;
  chain?: number;
  /** The run it was handed to while it waited. */
  movedTo?: string | null;
  logCleared?: { at: number; by: string } | null;
  /** While another run holds the folder; neither is told to a guest. */
  waiting?: { folder: string | null; by: string | null } | null;
  handover?: { branch: string | null; commits: number; leftovers: string | null; kept: string | null } | null;
  /** What stands in the run's own folder at its end; not told to a guest. */
  repositories?: TeamRunRepository[] | null;
}

export type ProjectPlace = TeamProjectPlace;

export interface PlaceBody {
  machineId: string;
  path: string;
  mode: FolderMode;
  label?: string;
}

export interface RunEvent {
  seq: number;
  at: number;
  kind: string;
  data: unknown;
}

export type Priority = "urgent" | "high" | "medium" | "low" | "none";

export const LABEL_COLORS = ["gray", "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink"] as const;
export type LabelColor = (typeof LABEL_COLORS)[number];

export interface Label {
  id: string;
  name: string;
  color: LabelColor;
}

export interface Task {
  id: string;
  number: number;
  title: string;
  description: string;
  status: TaskStatus;
  category?: Category;
  agentId: string | null;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  run: Run | null;
  outcome?: Outcome | null;
  projectId: string | null;
  /** `<prefix>-<number>`, as the server says it. */
  key: string;
  priority: Priority;
  /** A member it is given to; never beside `agentId`. */
  personId: string | null;
  parentId: string | null;
  stage: number | null;
  /** The ones the reader sees; `hiddenBlockers` counts the open ones they do not. */
  blockedBy: string[];
  hiddenBlockers: number;
  waiting: boolean;
  labelIds: string[];
  /** What is set of the living properties, by their ids. */
  properties?: PropertyValues;
  startOn: string | null;
  dueOn: string | null;
  /** Lower is higher in its column. */
  position: number;
  children: { total: number; closed: number };
  /** While set, `agentId` is this squad's leader. Never told to a guest. */
  squadId?: string | null;
  wakeup?: "planned" | "paused" | null;
  /** Null also where the original is not visible to the reader. */
  duplicateOf: string | null;
  /** Up on every change of the title or the description. */
  textRevision?: number;
  reactions?: Reaction[];
  /** The comment it was made a subtask out of. */
  fromCommentId?: string | null;
}

export interface Reaction {
  emoji: string;
  by: { type: "person" | "agent"; id: string }[];
}

export interface AgentMay {
  start: boolean;
  edit: boolean;
  access: boolean;
  secrets: boolean;
  /** Instructions and starters are written by the machine's owner; absent from an older server. */
  words?: boolean;
}

export type AgentAvatarValue = { emoji: string } | { image: string } | null;

export interface Starter {
  label: string;
  text: string;
}

export type AgentAccess = { mode: "private" } | { mode: "public_to"; targets: ({ type: "workspace" } | { type: "member"; id: string })[] };

/** All past `online` is told only to who may read the agent in full. */
export interface Agent {
  id: string;
  name: string;
  machineId: string;
  harness: string;
  /** Null: a folder of its own for each task. */
  cwd: string | null;
  /** It works in a folder of its own, which only the machine's owner is told. */
  ownFolder?: boolean;
  instructions: string;
  online: boolean;
  busy: boolean;
  archived?: boolean;
  mode?: FolderMode;
  maxRuns?: number;
  description?: string;
  avatar?: AgentAvatarValue;
  may?: AgentMay;
  starters?: Starter[];
  /** Null is the runtime's own default. */
  model?: string | null;
  effort?: string | null;
  envKeys?: number;
  access?: AgentAccess;
  toolDetails?: "everyone" | "restricted";
  owner?: { id: string; name: string };
  offlineSince?: number | null;
  /** When the runs going on are given up; null while its machine is there. */
  givesUpAt?: number | null;
  /** The provider holds it: no queued run is handed out until then. */
  held?: { code: "provider_quota" | "provider_auth"; until: number } | null;
  /** Why the reader cannot start it. */
  whyNot?: "archived" | "machine_removed" | "not_admitted" | null;
  /** Told only to who reads the agent in full. */
  waitLimit?: boolean;
  load?: "working" | "queued" | "idle";
  ready?: { state: "ok" | "wait" | "no"; reason: string | null };
  updatedAt?: number;
}

/** As one agent is read by itself: the list in the store keeps no arguments, which may hold secrets. */
export type AgentDetail = Agent & { args?: string[] };

export type FolderMode = "in_place" | "worktree";

export interface Machine {
  id: string;
  name: string;
  online: boolean;
  harnesses: { id: string; name: string }[];
  mine: boolean;
  ownerName?: string;
  offlineSince?: number | null;
  /** To its owner and staff; `held` means it takes no new work. */
  disk?: { free: number; total: number; held: boolean } | null;
  takesSettings?: boolean;
  /** While linked. */
  version?: string;
  /** The owner's own machine only. */
  update?: { state: string; reason: string; wanted: string | null };
}

/** A machine of the person's own, as the identity server names it. */
export interface OwnMachine {
  id: string;
  name: string;
  enrolled: boolean;
  overLimit: boolean;
  /** Not shown to this device, so listed nowhere and still the person's. */
  hidden?: boolean;
}

/** A code that links one machine; held by the open dialog alone. */
export interface Enrollment {
  machineId: string;
  code: string;
  expiresAt: number;
  address: string;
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
  chainLimit?: number;
  /** Its picture, by the tag it is read with. */
  avatar?: { image: string } | null;
  /** Whether closing subtasks starts the parent's agent. */
  childDone?: boolean;
  childDoneInstruction?: string;
  /** Hours in which no schedule fires, for every autopilot without its own. */
  quiet?: Quiet | null;
  /** Named for agents; empty to a guest. */
  repos?: Repo[];
  github?: GithubSettings;
}

export interface Member {
  userId: string;
  name: string;
  email: string | null;
  role: Role;
  joinedAt: number;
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
  /** Ran out unanswered. */
  expired?: true;
}

export type InvitationState = "pending" | "accepted" | "declined" | "expired";

export interface OwnInvitation extends Invitation {
  workspace: { id: string; name: string; slug: string };
  state: InvitationState;
  inviter?: { name: string };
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

export interface ProjectFolder {
  id: string;
  parentId: string | null;
  name: string;
}

export interface Project {
  /** Not told to a guest. */
  folderId?: string | null;
  id: string;
  name: string;
  /** One emoji; null is none. */
  icon: string | null;
  access: Access;
  /** The caller is in its list. */
  mine: boolean;
  manager: string | null;
  /** Not told to a guest. */
  description?: string;
  status: ProjectStatus;
  priority: Priority;
  leadType: LeadType | null;
  leadId: string | null;
  startOn: string | null;
  dueOn: string | null;
  archived: boolean;
  /** Null or left out: the default one. */
  processId?: string | null;
  createdBy: string;
  progress: { total: number; done: number; cancelled: number };
  following?: boolean;
}

export const PROJECT_STATUSES = ["planned", "in_progress", "paused", "completed", "cancelled"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
export type LeadType = "person" | "agent";

export interface PrivateProject {
  id: string;
  name: string;
  people: Member[];
}

export type FeedEvent =
  | { seq: number; kind: "comment.created" | "comment.changed"; data: Comment }
  | { seq: number; kind: "comment.deleted"; data: { id: string; taskId: string } }
  | { seq: number; kind: "history.added"; data: { taskId: string; entry: TimelineEntry } }
  | { seq: number; kind: "hidden" }
  | { seq: number; kind: "agent_builder.draft"; data: BuilderTold }
  | { seq: number; kind: "workspace.changed"; data: Partial<Workspace> & { id: string } }
  | { seq: number; kind: "member.added" | "member.changed" | "member.removed"; data: Member }
  | { seq: number; kind: "project.created" | "project.changed" | "project.people"; data: Omit<Project, "mine"> & { mine: boolean; people?: string[] } }
  | { seq: number; kind: "folder.changed"; data: ProjectFolder }
  | { seq: number; kind: "folder.deleted"; data: { id: string } }
  | { seq: number; kind: "project.gone" | "task.gone" | "task.deleted" | "label.deleted" | "property.deleted"; data: { id: string } }
  | { seq: number; kind: "property.created" | "property.changed"; data: TeamProperty }
  | { seq: number; kind: "label.created" | "label.changed"; data: Label }
  | { seq: number; kind: "agent.created"; data: Agent }
  | { seq: number; kind: "task.created" | "task.changed"; data: Task }
  | { seq: number; kind: "run.changed"; data: Run }
  | { seq: number; kind: "launch.changed"; data: { taskId: string } }
  | { seq: number; kind: "chat.changed" | "chat.deleted"; data: { chatId: string } }
  | { seq: number; kind: "messenger.changed"; data: { botId: string; agentId: string } }
  | { seq: number; kind: "messenger.linked"; data: { botId: string } }
  | { seq: number; kind: "run.events"; data: { run: string; last: number } }
  | { seq: number; kind: "inbox.changed" | "unread.changed" | "subscribers.changed"; data: { taskId: string | null } }
  | { seq: number; kind: "preferences.changed"; data: Record<string, never> }
  | { seq: number; kind: "view.changed" | "view.deleted"; data: { id: string } }
  | { seq: number; kind: "pins.changed" | "view_preferences.changed"; data: Record<string, never> }
  | { seq: number; kind: "doc.changed"; data: { id: string; revision: number } }
  | { seq: number; kind: "doc.deleted"; data: { id: string } }
  | { seq: number; kind: "docs.tree"; data: Record<string, never> }
  | { seq: number; kind: "process.changed" | "process.deleted"; data: { id: string } }
  | { seq: number; kind: "doc.comments"; data: { docId: string } }
  | { seq: number; kind: "autopilot.changed" | "autopilot.deleted"; data: { id: string } }
  | { seq: number; kind: "autopilot.firing"; data: { autopilotId: string; fireId: string; status: string } }
  | { seq: number; kind: "wakeups.changed"; data: { taskId: string } }
  | { seq: number; kind: "squad.changed" | "squad.deleted"; data: { id: string } }
  | { seq: number; kind: "skill.changed" | "skill.deleted"; data: { id: string } }
  | { seq: number; kind: "extensions.changed"; data: { agentId: string } }
  | { seq: number; kind: "server.changed" | "server.deleted"; data: { id: string } }
  | { seq: number; kind: "account.changed"; data: { serverId: string } }
  | { seq: number; kind: "git.changed"; data: Record<string, never> }
  | { seq: number; kind: "status.changed"; data: Record<string, never> }
  | { seq: number; kind: "checkin.changed"; data: { projectId: string } }
  | { seq: number; kind: "limits.changed"; data: Record<string, never> }
  | { seq: number; kind: "plan.changed"; data: { machineId: string } }
  | { seq: number; kind: "pulls.changed"; data: { taskId: string } };

export type MentionType = "agent" | "member" | "squad" | "all" | "skill";

export interface TeamFile {
  id: string;
  name: string;
  size: number;
  type: string;
  width: number | null;
  height: number | null;
  /** Both null for a draft, seen by its uploader alone. */
  taskId: string | null;
  commentId: string | null;
  by: { type: "person" | "agent"; id: string };
  createdAt: number;
}

export interface Comment {
  id: string;
  taskId: string;
  parentId: string | null;
  author: { type: "person" | "agent" | "system"; id: string };
  kind: "comment" | "progress_update" | "system";
  text: string;
  mentions: { type: MentionType; id: string }[];
  runId: string | null;
  revision: number;
  createdAt: number;
  editedAt: number | null;
  resolved: { at: number; by: unknown } | null;
  deleted: boolean;
  /** The program that wrote it in its person's name. */
  via?: { client: string };
  files?: TeamFile[];
  pinned?: { at: number; by: unknown } | null;
  system: { code: string; runId?: string; targets?: string[]; detail?: { code: string | null; message: string | null; reason?: string } } | null;
  reactions?: Reaction[];
  subtaskIds?: string[];
  question?: Question;
}

export interface Outcome {
  type: "agent";
  id: string;
  status: "queued" | "coalesced" | "deferred" | "blocked";
  reason: string | null;
  runId: string | null;
}

export interface HistoryEvent {
  type: "event";
  id: string;
  at: number;
  kind: string;
  actor: { type: string; id: string };
  data: unknown;
  via?: { client: string };
}

export type TimelineEntry = { type: "comment"; comment: Comment } | HistoryEvent;

export interface Start {
  index: number;
  agentId: string;
  reason: "assign" | "status";
}

export interface InboxRow {
  /** The document's id where the row is about one, as the inbox routes take it. */
  taskId: string;
  docId?: string | null;
  projectId?: string | null;
  autopilotId?: string | null;
  /** A row about what an agent waits to have accepted. */
  agentId?: string | null;
  key: string;
  title: string;
  unread: boolean;
  kind: string | null;
  level: string | null;
  actor: { type: string; id: string } | null;
  at: number;
  commentId: string | null;
  runId: string | null;
  excerpt: string | null;
  details: unknown;
  snoozedUntil: number | null;
  archivedAt: number | null;
  target: { commentId?: string; runId?: string };
  /** Of all its unread notices, not the newest alone. */
  unreadKinds?: string[];
  /** Of all its notices, read or not. */
  kinds?: string[];
  actors?: string[];
}

export type RowAction = "read" | "unread" | "archive" | "unarchive";
export type BulkAction = "read-all" | "archive-read" | "archive-all" | "archive-completed";

export interface Follower {
  userId: string;
  reason: string;
  delivery: "all" | "key_updates" | "delegated";
}

export type Subscribing = "subscribe" | "unsubscribe" | "unsubscribe/subtree" | "unsubscribe/undo";

/** Groups take "all" or "muted", `others_issues` "key_updates" or "all", the auto-archive switches a boolean. */
export type Preferences = Record<string, string | boolean>;

export const isOpen = (status: string): boolean => status === "queued" || status === "claimed" || status === "waiting_folder" || status === "running";

export const isActive = (run: Run | null): boolean => run !== null && isOpen(run.status);

export interface KeptFolder {
  name: string;
  run: string;
  task: string;
  branch: string;
  bytes: number;
  since: number;
  why: string;
}
