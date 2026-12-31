import type { TeamModelUse, Vouch } from "@reemoat/protocol";

export const AGENT_IDS: readonly BuiltinAgentId[] = ["claude", "kimi", "codex", "opencode", "grok", "cursor"];
export type BuiltinAgentId = "claude" | "kimi" | "codex" | "opencode" | "grok" | "cursor";

export type AgentId = string;

export function isBuiltinAgentId(value: string): value is BuiltinAgentId {
  return (AGENT_IDS as readonly string[]).includes(value);
}

export type ToolKind =
  | "read"
  | "edit"
  | "delete"
  | "move"
  | "search"
  | "execute"
  | "think"
  | "fetch"
  | "switch_mode"
  | "other"
  | (string & {});

export type ToolCallStatus = "pending" | "in_progress" | "completed" | "failed";

export type PermissionOptionKind = "allow_once" | "allow_always" | "reject_once" | "reject_always";

export interface FileLocation {
  path: string;
  line: number | null;
}

export interface PermissionOptionSummary {
  optionId: string;
  name: string;
  kind: PermissionOptionKind;
}

export interface SessionStartedEvent {
  type: "session_started";
  agent: AgentId;
  sessionId: string;
  agentInfo: { name: string; version: string } | null;
  modes: AgentModes | null;
}

export interface AgentConfigChoice {
  value: string;
  name: string;
  description: string | null;
  group: string | null;
  resolved?: string;
}

export interface AgentConfigOption {
  id: string;
  name: string;
  description: string | null;
  category: string | null;
  kind: "select" | "boolean";
  value: string | boolean;
  choices: AgentConfigChoice[];
  truncated?: boolean;
  resolvedDefault?: string;
}

export interface AgentModes {
  current: string;
  available: { id: string; name: string; description: string | null }[];
}

export interface AgentConfig {
  modes: AgentModes | null;
  options: AgentConfigOption[];
}

export interface AgentConfigEvent extends AgentConfig {
  type: "agent_config";
}

export interface AgentCommand {
  name: string;
  description: string;
  hint: string | null;
}

export interface TextEvent {
  type: "text";
  role: "agent" | "user";
  thought: boolean;
  text: string;
  messageId?: string | null;
}

export interface ToolCallEvent {
  type: "tool_call";
  toolCallId: string;
  title: string;
  kind: ToolKind;
  status: ToolCallStatus;
  locations: FileLocation[];
  rawInput: unknown;
  parentToolCallId?: string | null;
  subagent?: boolean;
  endsDelegation?: boolean;
}

export interface ToolCallUpdateEvent {
  type: "tool_call_update";
  toolCallId: string;
  title: string | null;
  status: ToolCallStatus | null;
  locations: FileLocation[];
  rawInput?: unknown;
  content?: string[] | null;
  images?: StoredFileRef[] | null;
  parentToolCallId?: string | null;
  backgrounded?: boolean;
}

export interface FileChangeEvent {
  type: "file_change";
  path: string;
  oldText: string | null;
  newText: string;
  source: "diff" | "fs_write";
  toolCallId: string | null;
}

export interface PermissionRequestEvent {
  type: "permission_request";
  permissionId: string | null;
  toolCallId: string | null;
  title: string;
  options: PermissionOptionSummary[];
  decision: string | null;
}

export type AnswerResolvedBy =
  | "client"
  | "agent_withdrew"
  | "agent_gone"
  | "session_stopped"
  | "turn_ended"
  | "pump_failed"
  | "no_turn"
  | "turn_cancelled";

export interface PermissionResolvedEvent {
  type: "permission_resolved";
  permissionId: string;
  toolCallId: string | null;
  title: string;
  outcome: "selected" | "cancelled";
  optionId: string | null;
  by: AnswerResolvedBy;
}

export interface PlanEntry {
  content: string;
  priority: string;
  status: string;
}

export interface PlanEvent {
  type: "plan";
  entries: PlanEntry[];
}

export interface StoredFileRef {
  uploadId: string;
  name: string;
  mime: string | null;
  bytes: number;
}

export interface PromptAttachmentRef extends StoredFileRef {
  inlined: boolean;
}

export interface PeerOrigin {
  kind: "message" | "notice";
  name: string;
  ref: string;
  machineId: string | null;
  machineLabel: string | null;
  harness: string;
  messageId: string;
  hops: number;
}

export interface PromptEvent {
  type: "prompt";
  text: string;
  attachments?: PromptAttachmentRef[];
  from?: PeerOrigin | null;
  mentions?: PromptMention[];
  answers?: string;
  run?: string;
}

export interface PromptDeliveredEvent {
  type: "prompt_delivered";
  seqs: number[];
}

export interface PromptMention {
  name: string;
  ref: string;
}

export interface UploadAccepted {
  upload: {
    uploadId: string;
    name: string;
    originalName: string;
    mime: string | null;
    bytes: number;
    createdAt: number;
    sessionBytes: number;
    sessionLimit: number;
    sessionCount: number;
    countLimit: number;
  };
}

export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
export const MAX_PROMPT_ATTACHMENTS = 10;

export interface CredentialWritten {
  saved?: boolean;
  removed?: boolean;
  restarting?: number;
}

export interface ImportAccepted {
  import: {
    path: string;
    name: string;
    entries: number;
    bytes: number;
  };
}

export const MAX_IMPORT_BYTES = 50 * 1024 * 1024;

export const MAX_ANSWER_CHARS = 2048;

export interface StatusEvent {
  type: "status";
  status: SessionStatus;
  exit: SessionExit | null;
}

export type PlainReason = "not_requested" | "not_a_repo" | "unborn_head" | "git_missing";

export interface WorkspaceEvent {
  type: "workspace";
  mode: "worktree" | "plain";
  root: string;
  requestedCwd: string;
  branch: string | null;
  baseCommit: string | null;
  plainReason: PlainReason | null;
  warnings: { code: string; message: string }[];
}

export interface TurnEndEvent {
  type: "turn_end";
  stopReason: string;
  usage: unknown;
  models?: TeamModelUse[];
}

export interface ContextClearedEvent {
  type: "context_cleared";
  agentSessionId: string;
  previousAgentSessionId: string;
  command?: string;
}

export interface FileSentEvent {
  type: "file_sent";
  file: StoredFileRef;
  toolCallId: string | null;
}

export interface TaskProposal {
  id: string;
  machineId: string | null;
  machine: string | null;
  project: string;
  agent: string | null;
  title: string;
  brief: string;
  column?: string | null;
  role?: string | null;
}

export interface TasksProposedEvent {
  type: "tasks_proposed";
  proposals: TaskProposal[];
}

export interface BoardProposedEvent {
  type: "board_proposed";
  id: string;
  text: string;
  revision: number;
  hash: string;
  why: string;
}

export interface BoardAppliedEvent {
  type: "board_applied";
  id: string;
  text: string;
  revision: number;
  hash: string;
  previousRevision: number;
  previousText: string | null;
  why: string;
}

export interface AgentLogEvent {
  type: "agent_log";
  line: string;
}

export interface OtherUpdateEvent {
  type: "other";
  sessionUpdate: string;
  raw: unknown;
}

export interface ErrorEvent {
  type: "error";
  message: string;
  data: unknown;
}

export interface CommandRunEvent {
  type: "command_run";
  runId: string;
  command: string;
  fromSeq: number;
  by: { subject: string; deviceId: string | null };
}

export interface CommandExitEvent {
  type: "command_exit";
  runId: string;
  code: number | null;
  signal: string | null;
  tail: string;
}

export interface RunExit {
  code: number | null;
  signal: string | null;
  endedAt: number;
}

export interface RunView {
  runId: string;
  sessionId: string;
  command: string;
  fromSeq: number;
  startedAt: number;
  exit: RunExit | null;
  cols: number;
  rows: number;
}

export interface RunsAvailable {
  available: boolean;
  reason: "off" | "locked_off" | "no_pty" | null;
}

export type SessionEvent =
  | SessionStartedEvent
  | AgentConfigEvent
  | TextEvent
  | ToolCallEvent
  | ToolCallUpdateEvent
  | FileChangeEvent
  | PermissionRequestEvent
  | PermissionResolvedEvent
  | ElicitationRequestEvent
  | ElicitationResolvedEvent
  | PlanEvent
  | PromptEvent
  | PromptDeliveredEvent
  | StatusEvent
  | WorkspaceEvent
  | TurnEndEvent
  | AgentLogEvent
  | ContextClearedEvent
  | FileSentEvent
  | TasksProposedEvent
  | BoardProposedEvent
  | BoardAppliedEvent
  | OtherUpdateEvent
  | CommandRunEvent
  | CommandExitEvent
  | ErrorEvent;

export type TaskStatus = "ready" | "running" | "needs_you" | "review" | "done";

export const TASK_STATUSES: readonly TaskStatus[] = ["needs_you", "running", "review", "ready", "done"];

export interface TaskSessionRef {
  id: string;
  agent: string;
  nickname: string;
  status: SessionStatus;
  attachedAt: number;
}

export type TaskAssignee = "nobody" | "agent" | "you";

export type TaskPhase = "needs_you" | "working" | "judging" | "moving" | "queued" | "waiting";

export type TaskRunState = "pending" | "working" | "ended" | "failed";

export interface TaskRunView {
  n: number;
  column: string;
  state: TaskRunState;
  executor: string | null;
  session: string | null;
  startedAt: number | null;
}

export interface TaskCodeView {
  branch: string;
  head: string | null;
  holder: string;
}

export interface TaskExitButton {
  name: string;
  label: string;
  to: string;
}

export interface TaskFile {
  id: string;
  name: string;
  mime: string | null;
  bytes: number;
}

export interface TaskSnapshot {
  id: string;
  title: string;
  brief: string;
  status: TaskStatus;
  column?: string;
  phase?: TaskPhase;
  epoch?: number;
  run?: TaskRunView | null;
  code?: TaskCodeView | null;
  waitingSince?: number | null;
  holder?: string;
  exits?: TaskExitButton[];
  reason?: string | null;
  budget?: number;
  labels?: string[];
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
  sessions: TaskSessionRef[];
  files?: TaskFile[];
  rank?: number | null;
}

export interface TaskTombstoneView {
  id: string;
  epoch: number;
  movedTo: string;
  at: number;
}

export interface TaskList {
  tasks: TaskSnapshot[];
  now: number;
  instanceId: string;
  board?: number;
  boardRevision?: number;
  boardHash?: string;
  tombstones?: TaskTombstoneView[];
}

export interface BoardDocument {
  version: number;
  revision: number;
  hash: string;
  text: string;
  board?: unknown;
}

export interface BoardWritten {
  version: number;
  revision: number;
  hash: string;
  text: string;
  changed: boolean;
}

export type TaskCommentKind = "question" | "stop" | "report" | "comment";

export interface TaskCommentView {
  id: string;
  at: number;
  kind: TaskCommentKind;
  author: string;
  text: string;
  sessionId: string | null;
  request: { kind: "permission" | "elicitation"; id: string } | null;
  entry: number;
  delivered: boolean;
  files?: TaskFile[];
  state: "open" | "closed" | null;
  pending: unknown;
}

export interface TaskEventView {
  seq: number;
  at: number;
  kind: string;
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

export interface TaskFeed {
  comments: TaskCommentView[];
  events: TaskEventView[];
}

export interface StoredEvent {
  readonly seq: number;
  readonly ts: number;
  readonly event: SessionEvent;
}

export type SessionStatus =
  | "starting"
  | "idle"
  | "running"
  | "blocked"
  | "stopping"
  | "exited"
  | "failed"
  | "interrupted"
  | "parked";

export const TERMINAL_STATUSES: readonly SessionStatus[] = [
  "exited",
  "failed",
  "interrupted",
  "parked",
];

export function isTerminal(status: SessionStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}

export const AGENT_LIVE_STATUSES: readonly SessionStatus[] = ["idle", "running", "blocked"];

export function hasLiveAgent(status: SessionStatus): boolean {
  return AGENT_LIVE_STATUSES.includes(status);
}

export interface MachineSettingsView {
  idleReleaseMinutes: number;
  runCommands?: boolean;
  runCommandsLocked?: boolean;
}

export type ExitReason =
  | "stopped"
  | "agent_exited"
  | "start_failed"
  | "start_timeout"
  | "daemon_shutdown"
  | "agent_kill_failed"
  | "daemon_restarted"
  | "config_changed"
  | "agent_signed_out"
  | "parked";

export const DAEMON_EXIT_REASONS: readonly ExitReason[] = [
  "daemon_restarted",
  "daemon_shutdown",
  "config_changed",
];

export const FINAL_EXIT_REASONS: readonly ExitReason[] = [
  "stopped",
  "agent_exited",
  "start_failed",
  "start_timeout",
  "agent_kill_failed",
  "agent_signed_out",
];

export function endedWithDaemon(exit: { reason: ExitReason } | null | undefined): boolean {
  if (exit === null || exit === undefined) return false;
  return !FINAL_EXIT_REASONS.includes(exit.reason);
}

export interface SessionResumeState {
  state: "waiting" | "running" | "failed";
  attempts: number;
  error: { code: string; message: string } | null;
  at: number;
}

export type AgentHandle = { kind: "local"; pid: number };

export interface SessionExit {
  reason: ExitReason;
  detail: string | null;
  at: number;
  agentHandle: AgentHandle | null;
  agentConfirmedDead: boolean;
}

export interface SessionWorkspace {
  mode: "worktree" | "plain";
  root: string;
  requestedCwd: string;
  git: {
    repoRoot: string;
    commonDir: string;
    branch: string | null;
    createdBranch: boolean;
    baseCommit: string;
  } | null;
  plainReason: PlainReason | null;
  createdAt: number;
  scratch?: boolean;
}

export interface PendingPermissionSnapshot {
  permissionId: string;
  toolCallId: string | null;
  title: string;
  options: PermissionOptionSummary[];
  raisedAt: number;
  rawInput: unknown;
  content: unknown;
  outOfTurn?: boolean;
}

export interface PendingElicitationSnapshot {
  elicitationId: string;
  toolCallId: string | null;
  message: string;
  fieldCount: number;
  raisedAt: number;
}

export interface ElicitationOption {
  value: string;
  label: string;
  description: string | null;
}

export interface ElicitationField {
  key: string;
  kind: "string" | "number" | "integer" | "boolean" | "multi_select";
  title: string | null;
  description: string | null;
  required: boolean;
  options: ElicitationOption[] | null;
  min: number | null;
  max: number | null;
  format: "email" | "uri" | "date" | "date-time" | null;
  default: string | number | boolean | string[] | null;
  alternativeTo?: string | null;
}

export interface ElicitationRequestEvent {
  type: "elicitation_request";
  elicitationId: string;
  toolCallId: string | null;
  message: string;
}

export interface ElicitationAnswerSummary {
  key: string;
  label: string;
  value: string;
}

export interface ElicitationResolvedEvent {
  type: "elicitation_resolved";
  elicitationId: string;
  toolCallId: string | null;
  message: string;
  action: "accept" | "decline" | "cancel";
  answers: ElicitationAnswerSummary[] | null;
  by: AnswerResolvedBy;
}

export interface QueuedPrompt {
  id: string;
  seq: number;
  at: number;
}

export type AsyncTaskState = "running" | "paused" | "completed" | "failed" | "stopped";

export interface AsyncTaskUsage {
  totalTokens: number;
  toolUses: number;
  durationMs: number;
}

export interface BackgroundTask {
  id: string;
  name: string;
  taskType: string;
  description: string;
  state: AsyncTaskState;
  summary: string | null;
  lastToolName: string | null;
  usage: AsyncTaskUsage | null;
  canStop: boolean;
  showInTranscript: boolean;
  outputFilePath: string | null;
  toolCallId: string | null;
  startedAt: number;
  endedAt: number | null;
}

export interface SnapshotReduction {
  pendingPermissions: number;
  pendingElicitations: number;
  blobs: boolean;
  onRecord?: string[];
}

export interface SessionSnapshot {
  id: string;
  agent: AgentId;
  customAgent?: string | null;
  cwd: string;
  workspace: SessionWorkspace;
  status: SessionStatus;
  agentSessionId: string | null;
  agentHandle: AgentHandle | null;
  turn: number | null;
  turnStartedAt: number | null;
  unpromptedSince?: number | null;
  cancelRequestedAt?: number | null;
  queuedPrompts?: QueuedPrompt[];
  backgroundTasks?: BackgroundTask[];
  reportsBackgroundTasks?: boolean;
  midTurnDelivery?: "steer" | "queue" | null;
  marksDelivery?: true;
  keyedSends?: true;
  lastEventAt: number | null;
  createdAt: number;
  firstSeq: number;
  lastSeq: number;
  dropped: number;
  pendingPermissions: PendingPermissionSnapshot[];
  pendingElicitations?: PendingElicitationSnapshot[];
  reduced?: SnapshotReduction;
  exit: SessionExit | null;
  agentConfig?: AgentConfig;
  commandsRevision?: number;
  contextUsage?: { used: number; size: number; cost: { amount: number; currency: string } | null } | null;
  title?: string | null;
  nickname?: string | null;
  pinned?: boolean;
  rank?: number | null;
  peerMessages?: boolean;
  purpose?: "board" | "board_retired" | null;
  resume?: SessionResumeState;
}

export function isResumable(session: SessionSnapshot): boolean {
  return isTerminal(session.status) && session.agentSessionId !== null;
}

export function isParked(session: SessionSnapshot): boolean {
  if (!isTerminal(session.status) || session.exit?.reason !== "parked") return false;
  return session.agentSessionId !== null;
}

export function parkedByOlderDaemon(session: SessionSnapshot): boolean {
  return isParked(session) && session.status !== "parked";
}

export function waitingForDaemon(session: SessionSnapshot): boolean {
  if (isParked(session)) return false;
  if (!isTerminal(session.status) || !endedWithDaemon(session.exit)) return false;
  return session.agentSessionId !== null && session.resume?.state !== "failed";
}

export function resumeStalled(session: SessionSnapshot): boolean {
  if (isParked(session)) return false;
  if (!isTerminal(session.status) || !endedWithDaemon(session.exit)) return false;
  return session.resume?.state === "failed" || session.agentSessionId === null;
}

export function showsAsEnded(session: SessionSnapshot): boolean {
  return (
    isTerminal(session.status) &&
    !isParked(session) &&
    !waitingForDaemon(session) &&
    !resumeStalled(session)
  );
}

export function workingUnprompted(session: SessionSnapshot): boolean {
  return (session.unpromptedSince ?? null) !== null;
}

export function workStartedAt(session: SessionSnapshot): number | null {
  return session.turnStartedAt ?? session.unpromptedSince ?? null;
}

export function showsWorking(session: SessionSnapshot): boolean {
  return (session.turn !== null || workingUnprompted(session)) && !needsHuman(session) && !isTerminal(session.status);
}

export function deliversQueued(session: SessionSnapshot): boolean {
  const waiting = session.queuedPrompts?.length ?? 0;
  return waiting > 0 && !needsHuman(session) && !isTerminal(session.status) && session.status !== "stopping";
}

export function mayStillReport(session: SessionSnapshot): boolean {
  return !isTerminal(session.status) && session.status !== "stopping";
}

export function canCancelTurn(session: SessionSnapshot): boolean {
  const engaged = session.turn !== null || workingUnprompted(session) || needsHuman(session);
  return engaged && !isTerminal(session.status) && session.status !== "stopping";
}

export function turnInFlight(session: SessionSnapshot): boolean {
  return session.turn !== null || workingUnprompted(session) || needsHuman(session);
}

export function cancelInFlight(session: SessionSnapshot): boolean {
  return (session.cancelRequestedAt ?? null) !== null && canCancelTurn(session);
}

export function answersRepeats(session: SessionSnapshot | undefined): boolean {
  return session?.keyedSends === true;
}

export function acceptsMidTurn(session: SessionSnapshot): boolean {
  const delivery = session.midTurnDelivery ?? null;
  return delivery === "steer" || delivery === "queue";
}

const NOTHING_WAITING: ReadonlySet<number> = new Set();

export function waitsBelow(session: SessionSnapshot): boolean {
  return session.marksDelivery === true;
}

export function queuedSeqs(session: SessionSnapshot): ReadonlySet<number> {
  const waiting = session.queuedPrompts ?? [];
  return waiting.length === 0 ? NOTHING_WAITING : new Set(waiting.map((entry) => entry.seq));
}

const NO_BACKGROUND_TASKS: readonly BackgroundTask[] = [];

export function backgroundTasksOf(session: SessionSnapshot): readonly BackgroundTask[] {
  return session.backgroundTasks ?? NO_BACKGROUND_TASKS;
}

export function taskFinished(state: AsyncTaskState): boolean {
  return state === "completed" || state === "failed" || state === "stopped";
}

export type HumanRequest =
  | { kind: "permission"; raisedAt: number; title: string; permission: PendingPermissionSnapshot }
  | { kind: "elicitation"; raisedAt: number; title: string; elicitation: PendingElicitationSnapshot };

export function humanRequests(session: SessionSnapshot): HumanRequest[] {
  const requests: HumanRequest[] = [];
  for (const permission of session.pendingPermissions) {
    requests.push({
      kind: "permission",
      raisedAt: permission.raisedAt,
      title: permission.title,
      permission,
    });
  }
  for (const elicitation of session.pendingElicitations ?? []) {
    requests.push({
      kind: "elicitation",
      raisedAt: elicitation.raisedAt,
      title: elicitation.message,
      elicitation,
    });
  }
  return requests.sort((a, b) => a.raisedAt - b.raisedAt);
}

export function needsHuman(session: SessionSnapshot): boolean {
  return waitingCount(session) > 0;
}

export function waitingCount(session: SessionSnapshot): number {
  const permissions = Math.max(session.pendingPermissions.length, session.reduced?.pendingPermissions ?? 0);
  const questions = Math.max(session.pendingElicitations?.length ?? 0, session.reduced?.pendingElicitations ?? 0);
  return permissions + questions;
}

export function oldestWait(session: SessionSnapshot): number {
  let oldest = Infinity;
  for (const permission of session.pendingPermissions) {
    if (permission.raisedAt < oldest) oldest = permission.raisedAt;
  }
  for (const elicitation of session.pendingElicitations ?? []) {
    if (elicitation.raisedAt < oldest) oldest = elicitation.raisedAt;
  }
  return oldest;
}

export function countsAsLive(session: SessionSnapshot): boolean {
  return !isTerminal(session.status) || waitingForDaemon(session);
}

export interface HelloFrame {
  type: "hello";
  instanceId: string;
  session: SessionSnapshot;
  firstSeq: number;
  lastSeq: number;
  since: number;
  gap: boolean;
}

export interface EventsFrame {
  type: "events";
  events: StoredEvent[];
}

export interface SnapshotFrame {
  type: "snapshot";
  session: SessionSnapshot;
}

export interface CaughtUpFrame {
  type: "caught_up";
  seq: number;
}

export interface LaggedFrame {
  type: "lagged";
  from: number;
  to: number;
  dropped: number;
  reason: "evicted" | "slow_consumer" | "backlog";
}

export interface ErrorFrame {
  type: "error";
  code: string;
  message: string;
}

export type StreamFrame = HelloFrame | EventsFrame | SnapshotFrame | CaughtUpFrame | LaggedFrame | ErrorFrame;

export interface DaemonHealth {
  ok: boolean;
  instanceId: string;
  startedAt: number;
  uptimeMs: number;
  shuttingDown: boolean;
  time: number;
  authMode: "shared_secret" | "signed" | "both";
  version?: string;
  protocol?: number;
  machineKey?: string;
  localOnly?: boolean;
}

export interface DeviceView {
  id: string;
  publicKey?: string;
  kind: "device" | "machine";
  label: string | null;
  platform: string | null;
  subject: string;
  ref: string | null;
  state: "known" | "pending";
  firstSeenAt: number;
  lastSeenAt: number;
  code: string | null;
}

export interface DevicesAnswer {
  lock: boolean;
  lockedByHand?: boolean;
  localOnly?: boolean;
  fingerprint: string | null;
  you: string | null;
  devices: DeviceView[];
}

export interface AgentAvailability {
  id: AgentId;
  displayName: string;
  settingsMode?: ClaudeSettingsMode | null;
  available: boolean;
  hint: string | null;
  loggedIn?: boolean | null;
  lastStartRefusal?: { at: number; routed: boolean; message: string } | null;
  login?: AgentLoginSupport;
  installable?: boolean;
  label?: string;
  contributedBy?: { pluginId: string; pluginName: string };
  proven?: "handshake" | "none";
}

export interface ClaudeSettingsMode {
  value: string;
  file: string;
}

export interface AgentCredentialSlot {
  envName: string;
  set: boolean;
  updatedAt: number | null;
}

export interface AgentLoginSupport {
  supported: boolean;
  blocked?: "no_flow" | "no_script" | "no_cli" | "interactive_pty" | null;
  needsInput: boolean;
  canSignOut?: boolean;
}

export interface AgentAuthInfo extends AgentAvailability {
  credentials: AgentCredentialSlot[];
}

export interface AgentAuthListing {
  os?: string;
  loginSupported: boolean;
  agents: AgentAuthInfo[];
}

export interface SystemInfo {
  id: string;
  displayName: string;
  apiType: string;
  routable?: boolean;
  protocols?: string[];
  signIn?: { account: string | null; at: number } | null;
  nativeHarness: AgentId | null;
  loginVia: AgentId | null;
  models: { id: string; name: string }[];
  nativeModelPrefix?: string | null;
  keyEnv?: string | null;
  keySet: boolean;
  keyUpdatedAt: number | null;
  contributedBy?: { pluginId: string; pluginName: string };
}

export interface AgentRouting {
  providerId: string;
  supported: string[];
  pinsModel?: boolean;
  hosts?: string[];
}

export interface AgentCapabilities {
  models: { id: string; name: string; description: string | null; group: string | null }[];
  routing: AgentRouting | null;
  cli?: { version: string | null; source: "override" | "path" } | null;
  error: string | null;
}

export interface CustomAgent {
  id: string;
  name: string;
  harness: AgentId;
  system: string;
  model: string;
  createdAt: number;
}

export interface AgentStripEntry {
  kind: "harness" | "custom";
  ref: string;
  hidden: boolean;
}

export interface LoginRunView {
  loginId: string;
  agent: AgentId;
  startedAt: number;
  done: boolean;
  exit: { code: number | null; signal: string | null } | null;
  dropped: number;
  cursor: number;
}

export interface LoginChunk extends LoginRunView {
  chunk: string;
  gap: boolean;
}

export type InstallOutcome =
  | "running"
  | "installed"
  | "failed"
  | "locked"
  | "timeout"
  | "cancelled"
  | "spawn_failed";

export type InstallPhase = "start" | "download" | "install" | "link" | "done" | "failed";

export interface InstallRunView {
  installId: string;
  agent: AgentId;
  startedAt: number;
  endedAt: number | null;
  done: boolean;
  outcome: InstallOutcome;
  exit: { code: number | null; signal: string | null } | null;
  phase: InstallPhase | null;
  detail: string | null;
  dropped: number;
  cursor: number;
  cancellable?: boolean;
}

export interface InstallChunk extends InstallRunView {
  chunk: string;
  gap: boolean;
}

export interface DirEntry {
  name: string;
  path: string;
  isGitRepo: boolean;
  entries: number | null;
}

export interface DirListing {
  path: string | null;
  parent: string | null;
  roots: string[];
  entries: DirEntry[];
}

export interface RootListing {
  roots: string[];
  recent: string[];
}

export interface EventsPage {
  events: StoredEvent[];
  firstSeq: number;
  lastSeq: number;
  dropped: number;
  gap: boolean;
}

export interface SessionList {
  sessions: SessionSnapshot[];
  now: number;
  instanceId: string;
  total?: number;
  truncated?: boolean;
  devicesPending?: number;
  lockedByHand?: boolean;
}

export interface WireError {
  error: { code: string; message: string; detail: unknown };
}

export type Scope = "session:read" | "session:write" | "machine:admin";

export function lastSeenText(at: number | null | undefined, now = Date.now()): string | null {
  if (at === undefined || at === null) return null;
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  if (seconds < 120) return null;
  if (seconds < 5400) return `last seen ${Math.round(seconds / 60)} min ago`;
  if (seconds < 129_600) return `last seen ${Math.round(seconds / 3600)} h ago`;
  return `last seen ${Math.round(seconds / 86_400)} days ago`;
}

export function enrolledByText(who: string | null | undefined): string | null {
  if (who === undefined || who === null || who.length === 0) return null;
  return `Enrolled by ${who}`;
}

export function ambiguousNames(machines: readonly { name: string }[]): ReadonlySet<string> {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const machine of machines) {
    const folded = machine.name.toLowerCase();
    if (seen.has(folded)) twice.add(folded);
    else seen.add(folded);
  }
  return twice;
}

export interface MachineRecord {
  id: string;
  name: string;
  enrolled: boolean;
  lastSeenAt?: number | null;
  owned?: boolean;
  overLimit?: boolean;
  ownerDisabled?: boolean;
  enrolledBy?: string | null;
  agentMessaging?: boolean;
  agentMessagingMachine?: boolean;
  agentMessagingIsolated?: boolean;
  visibility?: MachineVisibility;
  scopes: Scope[];
  relayUrl: string | null;
  relayOnline: boolean;
  key?: string | null;
}

export interface MachineVisibility {
  mode: "all" | "listed";
  devices: string[];
  agents: boolean;
}

export interface HiddenMachine {
  id: string;
  name: string;
  lastSeenAt: number | null;
}

export interface IssuedToken {
  token: string;
  expiresAt: number;
  scopes: Scope[];
  machine: {
    id: string;
    name: string;
    relayUrl: string | null;
    relayOnline: boolean;
    key?: string | null;
  };
  vouches?: Vouch[];
  serverTime?: number;
}

export interface MachineLinkGrant {
  id: string;
  token: string;
  expiresAt: number;
  target: { id: string; name: string; key: string; relayUrl: string | null };
  vouches?: Vouch[];
}

export interface MachineLinkAnswer {
  links: MachineLinkGrant[];
  messaging?: boolean;
  isolated?: boolean;
  policyAt?: number;
}

export interface MachinePermissions {
  agentMessaging: boolean;
  isolated: boolean;
  policyAt: number;
}

export interface PeerMessagingState {
  policy: boolean;
  isolated: boolean;
  env: boolean;
  policyAt: number;
  tasks?: boolean;
}

export type PeerStatus = "working" | "idle" | "waiting_for_user" | "asleep" | "starting";

export interface PeerRow {
  name: string;
  ref: string;
  address: string;
  machine: { label: string | null; isThis: boolean };
  harness: string;
  status: PeerStatus;
  title: string | null;
  folder: string;
  self: boolean;
}

export interface MentionListing {
  agents: PeerRow[];
  unreachable: { machine: string; reason: string }[];
}

export interface Me {
  id: string;
  name: string;
  isAdmin: boolean;
  via?: "api_key" | "session";
  hasPassword?: boolean;
  passwordChangedAt?: number | null;
  email?: string | null;
  emailVerified?: boolean;
  mustChangePassword?: boolean;
  mustChangePasswordReason?: string | null;
  machineCount?: number;
  machineLimit?: number | null;
  canAddMachine?: boolean;
  permissions?: { agentMessaging: boolean };
}

export interface SessionToken {
  token: string;
  sessionId: string;
  expiresAt: number;
  user: Me;
  serverTime?: number;
}

export interface SessionRecord {
  id: string;
  createdAt: number;
  expiresAt: number;
  lastSeenAt: number;
  ip?: string | null;
  userAgent?: string | null;
  deviceId?: string | null;
  deviceName?: string | null;
  current: boolean;
}

export interface EnrollmentCode {
  code: string;
  machineId?: string;
  expiresAt: number;
  controlPlaneUrl: string;
}

export interface CreatedMachine {
  machine: MachineRecord;
  enrollment: { code: string; expiresAt: number };
  controlPlaneUrl: string;
}

export interface AdminUser {
  id: string;
  name: string;
  isAdmin: boolean;
  createdAt: number;
  disabled: boolean;
  hasPassword: boolean;
  sessions: number;
  email?: string | null;
  emailVerified?: boolean;
  mustChangePassword?: boolean;
}

export interface CreatedUser {
  id: string;
  name: string;
  isAdmin: boolean;
  invited: boolean;
  password?: string;
  email?: string;
  mailQueued?: boolean;
  mustChangePassword?: boolean;
}

export type PluginScope =
  | "sessions.read"
  | "sessions.write"
  | "files.read"
  | "store"
  | "net"
  | "model"
  | "harness"
  | "system";

export const PLUGIN_SCOPE_TEXT: Record<PluginScope, string> = {
  "sessions.read": "read your sessions and transcripts",
  "sessions.write": "control sessions, and answer agents' questions",
  "files.read": "read files in a session's workspace",
  store: "keep its own data here",
  net: "reach the hosts it lists",
  model: "ask your agents, at your cost",
  harness: "add an agent that runs a program it names",
  system: "add a provider your saved keys are sent to",
};

export const PLUGIN_SCOPE_TEXT_MAX = 56;

export type PluginHook =
  | "session.created"
  | "turn.ended"
  | "session.ended"
  | "permission.requested"
  | "permission.resolved";

export interface PluginAction {
  id: string;
  title: string;
  on: "session" | "screen";
}

export interface HarnessContribution {
  id: string;
  name: string;
  command: string;
  args: string[];
  envNames: string[];
  routedModelEnv: string[];
  authHint: string | null;
}

export interface SystemContribution {
  id: string;
  name: string;
  apiType: string;
  baseUrl: string | null;
  authHeader: { name: string; prefix: string } | null;
  models: { id: string; name: string }[];
  nativeHarness: string | null;
  loginVia: string | null;
  nativeModelPrefix: string | null;
  keyEnv: string | null;
}

export interface ClassifierContribution {
  id: string;
  name: string;
}

export interface PluginContributions {
  screen: { title: string } | null;
  settings: boolean;
  actions: PluginAction[];
  hooks: PluginHook[];
  harnesses?: HarnessContribution[];
  systems?: SystemContribution[];
  classifiers?: ClassifierContribution[];
}

export type PluginState = "running" | "stopped" | "failed" | "starting";

export interface PluginSummary {
  id: string;
  name: string;
  version: string;
  description: string | null;
  scopes: PluginScope[];
  net: string[];
  contributes: PluginContributions;
  enabled: boolean;
  state: PluginState;
  failure: string | null;
  installedAt: number;
  updatedAt: number;
}

export interface PluginListing {
  plugins: PluginSummary[];
  api: number;
}

export interface PluginRowAction {
  id: string;
  label: string;
  tone: "plain" | "destructive";
  confirm: string | null;
}

export type PluginRowTone = "ok" | "warn" | "danger";

export type PluginOpen = { session: string } | { screen: true };

export interface PluginRow {
  id: string;
  title: string;
  subtitle: string | null;
  badge: string | null;
  tone: PluginRowTone | null;
  open: PluginOpen | null;
  actions: PluginRowAction[];
}

export type PluginFieldKind = "text" | "password" | "number" | "toggle" | "select";

export type PluginSurface = "screen" | "settings";

export const PLUGIN_SETTINGS_BLOCK_TYPES: readonly PluginBlock["type"][] = ["text", "notice", "form"];

export const PLUGIN_SETTINGS_FIELD_KINDS: readonly PluginFieldKind[] = ["text", "toggle", "select"];

export interface PluginFieldOption {
  value: string;
  label: string;
}

export interface PluginField {
  key: string;
  label: string;
  kind: PluginFieldKind;
  value: string | null;
  options: PluginFieldOption[];
  placeholder: string | null;
  help: string | null;
}

export type PluginBlock =
  | { type: "text"; text: string; tone: "default" | "muted" }
  | { type: "notice"; text: string; tone: "default" | "danger" }
  | { type: "list"; rows: PluginRow[]; empty: string }
  | { type: "columns"; columns: { title: string; rows: PluginRow[] }[] }
  | { type: "form"; fields: PluginField[]; submit: string; action: string };

export interface PluginView {
  title: string | null;
  refreshMs: number | null;
  blocks: PluginBlock[];
}

export type PluginResult =
  | { kind: "view"; view: PluginView }
  | { kind: "toast"; text: string; tone: "default" | "danger" };

export interface PluginInstalled {
  plugin: PluginSummary;
  replaced: string | null;
}
