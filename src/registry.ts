import { randomBytes } from "node:crypto";
import type * as acp from "@agentclientprotocol/sdk";
import type { TeamClaimedRun, TeamRunSettings } from "@reemoat/protocol";
import { Mask } from "./mask.js";
import type { RunServers } from "./team/ext.js";
import { AgentUnavailableError, ASK_NOTE_HARNESSES, QUESTION_TOOL_HARNESSES, type AgentId } from "./acp/agents.js";
import {
  isTerminalAsyncTaskState,
  keptOnDisk,
  outlivingAgent,
  withEarlierAgents,
  type AsyncTaskUsage,
  type BackgroundTask,
} from "./acp/asynctasks.js";
import { modelScopesControls, questionElicitation } from "./acp/cursor.js";
import { BUILTIN_CATALOGUE, type MachineCatalogue, type SystemId } from "./acp/systems.js";
import { resolveCwd } from "./browse.js";
import { makeScratch, reviveScratch } from "./scratch.js";
import {
  type BoardAppliedEvent,
  type BoardProposedEvent,
  MemoryEventStore,
  SessionLog,
  clampBlob,
  clip,
  endedWithDaemon,
  type MachineSettingKey,
  isAuthFailure,
  isPersistedGiveUp,
  isSessionPurpose,
  oldestAvailable,
  type AgentCommands,
  type CommandExitEvent,
  type CommandRunEvent,
  type AgentConfig,
  type AgentStateMemory,
  type AgentConfigOption,
  type AnsweredSend,
  type OpenQuestionRow,
  type QueuedRow,
  type AgentHandle,
  type AgentModes,
  type PeerOrigin,
  type AnswerResolvedBy,
  type ContextUsage,
  type ElicitationAnswer,
  type ElicitationField,
  type ElicitationForm,
  type EventStore,
  type ExitReason,
  type PermissionOptionSummary,
  type PersistedSession,
  type PromptMention,
  type ResumeGiveUp,
  type SessionEvent,
  type SessionExit,
  type SessionPurpose,
  type SessionStatus,
  type SessionStore,
  type SessionWorkspace,
  type StoredEvent,
  type StoredFileRef,
  type TaskProposal,
} from "./events.js";
import { BOARD_AGENT_NICKNAME, isNickname, MAX_NICKNAME_CHARS, MIN_NICKNAME_CHARS, normalizeNickname, pickNickname } from "./nickname.js";
import { BOARD_AGENT_NOTE } from "./board/agentNote.js";
import { LocalRuntime } from "./runtime/local.js";
import { probeExists } from "./stall.js";
import type { SessionRuntime } from "./runtime/types.js";
import {
  answerResult,
  answerText,
  ASK_NOTE,
  ASK_TOOL_NAME,
  parseAskArguments,
  type PosedQuestion,
  type PoseResult,
} from "./peers/ask.js";
import type { Meter, Totals } from "./spend.js";
import {
  clipElicitationMessage,
  ElicitationRefusedError,
  isAuthRequiredMessage,
  isSessionClosed,
  MAX_ELICITATION_MESSAGE_CHARS,
  ResumeUnsupportedError,
  Session,
  SessionForgottenError,
  toElicitationForm,
  type McpLaunch,
  type PendingElicitation,
  type PendingPermission,
  type SessionOptions,
} from "./session.js";
import { sendFileRefusal, sendFileSource, type SendFileResult } from "./peers/files.js";
import { inlinesImage, type KeepFileOptions, type KeepFileResult, type ResolveResult, type UploadRow } from "./uploads.js";
import {
  createWorkspace,
  resolveWorktreeRoot,
  DEFAULT_BRANCH_PREFIX,
  type WorkspaceWarning,
} from "./worktree.js";
import { describeError } from "./http.js";

const UNUSED_CONVERSATION_LOOKBACK = 64;
const MAX_LOOKBACK_BYTES = 1024 * 1024;

const START_TIMEOUT_MS = 45_000;
const SHUTDOWN_BUDGET_MS = 20_000;
const SHUTDOWN_SWEEP_MS = 3_000;
const KILL_CONFIRM_MS = 250;

const RELABELS_PARKED: readonly ExitReason[] = ["stopped", "agent_signed_out"];

const CEILING_PARK_FLOOR_MS = 2 * 60_000;

export const MAX_LIVE_SESSIONS = 64;

export const IDLE_PARK_MS = 30 * 60_000;

export const IDLE_PARK_SWEEP_MS = 60_000;

export const TURN_SILENCE_MS = 3 * 60 * 60_000;

export const WEDGED_CANCEL_MS = 15_000;

export const MAX_IDLE_RELEASE_MINUTES = 7 * 24 * 60;

export interface MachineSettingsPort {
  read(key: MachineSettingKey): string | null;
  write(key: MachineSettingKey, value: string): void;
}

export interface MachineSettingsView {
  idleReleaseMinutes: number;
  runCommands: boolean;
  runCommandsLocked: boolean;
}

export type RunCommandsState = "on" | "off" | "locked_off";

export const SESSION_CREATE_BURST = 16;

export const SESSION_CREATE_REFILL_MS = 120_000;

export type SessionLimitReason = "too_many_sessions" | "session_rate_limited";

export class SessionLimitError extends Error {
  constructor(
    readonly reason: SessionLimitReason,
    readonly retryAfterSeconds: number,
    message: string,
  ) {
    super(message);
    this.name = "SessionLimitError";
  }
}

export type NicknameRefusal = "nickname_taken" | "nickname_reserved" | "invalid_nickname";

export class NicknameError extends Error {
  constructor(
    readonly code: NicknameRefusal,
    message: string,
  ) {
    super(message);
    this.name = "NicknameError";
  }
}

export function invalidNickname(): NicknameError {
  return new NicknameError(
    "invalid_nickname",
    `a nickname is ${MIN_NICKNAME_CHARS} to ${MAX_NICKNAME_CHARS} lowercase latin letters, digits and single hyphens, starting with a letter`,
  );
}

function nicknameTaken(nickname: string): NicknameError {
  return new NicknameError("nickname_taken", `another session on this machine is already called ${nickname}`);
}

function nicknameReserved(nickname: string): NicknameError {
  return new NicknameError("nickname_reserved", `${nickname} is the board's config agent, started from Edit board`);
}

export class BoardAgentIsolatedError extends Error {
  readonly code = "board_agent_isolated";
  constructor() {
    super("the config agent takes no messages from other sessions, and sends none");
    this.name = "BoardAgentIsolatedError";
  }
}

const CANCELLED: acp.RequestPermissionResponse = { outcome: { outcome: "cancelled" } };

const MAX_PERMISSION_BLOB_BYTES = 8 * 1024;

const ELICITATION_CANCELLED: acp.CreateElicitationResponse = { action: "cancel" };

const MAX_ELICITATION_ANSWER_CHARS = 2_048;

export function awaitingHuman(session: SessionSnapshot): boolean {
  return session.pendingPermissions.length + session.pendingElicitations.length > 0;
}

export function usageWorthAnnouncing(before: ContextUsage, after: ContextUsage): boolean {
  if (before.size !== after.size) return true;
  if (before.cost?.amount !== after.cost?.amount) return true;
  if (before.cost?.currency !== after.cost?.currency) return true;
  if (after.size <= 0) return before.used !== after.used;
  return Math.round((before.used / before.size) * 100) !== Math.round((after.used / after.size) * 100);
}

export type ResumeTrigger = "boot" | "prompt";

export const MAX_RESUME_ATTEMPTS = 3;
export const RESUME_CONCURRENCY = 2;
export const RESUME_RETRY_MIN_MS = 2_000;
export const RESUME_RETRY_MAX_MS = 60_000;

export function autoResumable(
  exit: SessionExit | null,
  agentSessionId: string | null,
  trigger: ResumeTrigger,
): boolean {
  if (exit === null || agentSessionId === null) return false;
  switch (exit.reason) {
    case "daemon_shutdown":
    case "daemon_restarted":
    case "config_changed":
      return true;
    case "agent_exited":
      return trigger === "prompt";
    case "agent_signed_out":
      return trigger === "prompt";
    case "parked":
      return trigger === "prompt";
    case "stopped":
      return trigger === "prompt";
    case "start_failed":
    case "start_timeout":
    case "agent_kill_failed":
      return false;
  }
}

export function revivableByPrompt(reason: ExitReason, agentSessionId: string | null): boolean {
  return autoResumable(
    { reason, detail: null, at: 0, agentHandle: null, agentConfirmedDead: true },
    agentSessionId,
    "prompt",
  );
}

const MAX_AGENT_STATE_BYTES = 64 * 1024;

export function reduceAgentState(
  config: AgentConfig,
  commands: AgentCommands,
  tasks: readonly BackgroundTask[] = [],
): AgentStateMemory | null {
  const kept = keptOnDisk(tasks);
  const controls = reduceControls(config, commands);
  if (kept.length === 0) return controls;
  return {
    ...(controls ?? { config: { modes: null, options: [] }, commands: { commands: [], dropped: 0 } }),
    tasks: kept,
  };
}

function reduceControls(config: AgentConfig, commands: AgentCommands): AgentStateMemory | null {
  if (config.options.length === 0 && commands.commands.length === 0) return null;
  const reduced: AgentStateMemory = {
    config: {
      modes: config.modes,
      options: config.options.map((option) => ({
        ...option,
        choices: option.choices.map((choice) =>
          choice.value === option.value ? choice : { ...choice, description: null },
        ),
      })),
    },
    commands,
  };
  if (JSON.stringify(reduced).length > MAX_AGENT_STATE_BYTES) return null;
  return reduced;
}

export function resumeBackoffMs(attempt: number, random: () => number = Math.random): number {
  const capped = Math.min(RESUME_RETRY_MIN_MS * 2 ** Math.max(attempt - 1, 0), RESUME_RETRY_MAX_MS);
  return Math.floor(random() * capped);
}

export function describeResumeFailure(error: unknown): {
  code: string;
  status: 409 | 502 | 503 | 504;
  message: string;
} {
  const message = describeError(error);
  if (error instanceof ResumeUnavailableError) return { code: error.reason, status: 409, message };
  if (error instanceof SessionForgottenError) return { code: "agent_forgot_session", status: 409, message };
  if (error instanceof ResumeUnsupportedError) return { code: "resume_unsupported", status: 409, message };
  if (error instanceof AgentUnavailableError) return { code: "agent_unavailable", status: 503, message };
  if (error instanceof StartTimeoutError) return { code: "agent_start_timeout", status: 504, message };
  if (isAuthRequiredMessage(message)) {
    return { code: "agent_auth_required", status: 502, message };
  }
  return { code: "agent_launch_failed", status: 502, message };
}

export function sameCommands(before: AgentCommands, after: AgentCommands): boolean {
  if (before.dropped !== after.dropped) return false;
  if (before.commands.length !== after.commands.length) return false;
  return before.commands.every((command, index) => {
    const other = after.commands[index];
    return (
      other !== undefined &&
      command.name === other.name &&
      command.description === other.description &&
      command.hint === other.hint
    );
  });
}

export function sameBackgroundTasks(
  before: readonly BackgroundTask[],
  after: readonly BackgroundTask[],
): boolean {
  if (before.length !== after.length) return false;
  return before.every((task, index) => {
    const other = after[index];
    return (
      other !== undefined &&
      task.id === other.id &&
      task.name === other.name &&
      task.taskType === other.taskType &&
      task.description === other.description &&
      task.state === other.state &&
      task.summary === other.summary &&
      task.lastToolName === other.lastToolName &&
      task.canStop === other.canStop &&
      task.showInTranscript === other.showInTranscript &&
      task.outputFilePath === other.outputFilePath &&
      task.toolCallId === other.toolCallId &&
      task.startedAt === other.startedAt &&
      task.endedAt === other.endedAt &&
      sameTaskUsage(task.usage, other.usage)
    );
  });
}

function sameTaskUsage(before: AsyncTaskUsage | null, after: AsyncTaskUsage | null): boolean {
  if (before === null || after === null) return before === after;
  return before.totalTokens === after.totalTokens && before.toolUses === after.toolUses;
}

export function dedupeAliasChoices(option: AgentConfigOption): AgentConfigOption {
  const lastByDescription = new Map<string, string>();
  const lastByName = new Map<string, string>();
  for (const choice of option.choices) {
    const value = String(choice.value);
    const description = choice.description?.trim();
    if (description !== undefined && description.length > 0) lastByDescription.set(description, value);
    const name = choice.name.trim();
    if (name.length > 0 && !PLACEHOLDER_CHOICE_VALUES.has(value)) lastByName.set(name, value);
  }

  const aliasOf = new Map<string, string>();
  for (const choice of option.choices) {
    const value = String(choice.value);
    if (!PLACEHOLDER_CHOICE_VALUES.has(value)) continue;
    const description = choice.description?.trim();
    if (description === undefined || description.length === 0) continue;
    const byDescription = lastByDescription.get(description);
    const keeper = byDescription !== undefined && byDescription !== value ? byDescription : lastByName.get(description);
    if (keeper !== undefined) aliasOf.set(value, keeper);
  }
  if (aliasOf.size === 0) return option;

  const selected = typeof option.value === "string" ? (aliasOf.get(option.value) ?? option.value) : option.value;
  return {
    ...option,
    value: selected,
    choices: option.choices.filter((choice) => !aliasOf.has(String(choice.value))),
  };
}

export const ULTRACODE_CHOICE = "ultracode";

const XHIGH_CHOICE = "xhigh";

export function ultracodeOptionId(config: AgentConfig, agent: AgentId): string | null {
  if (agent !== "claude") return null;
  const option = config.options.find((candidate) => candidate.category === "thought_level");
  if (option === undefined || option.kind !== "select") return null;
  if (!option.choices.some((choice) => choice.value === XHIGH_CHOICE)) return null;
  if (option.choices.some((choice) => choice.value === ULTRACODE_CHOICE)) return null;
  return option.id;
}

export function withUltracode(config: AgentConfig, agent: AgentId, on: boolean): AgentConfig {
  const optionId = ultracodeOptionId(config, agent);
  if (optionId === null) return config;
  return {
    ...config,
    options: config.options.map((option) =>
      option.id !== optionId
        ? option
        : {
            ...option,
            value: on ? ULTRACODE_CHOICE : option.value,
            choices: [
              ...option.choices,
              {
                value: ULTRACODE_CHOICE,
                name: "Ultracode",
                description: "Highest effort, and every turn planned as a workflow of subagents",
                group: null,
              },
            ],
          },
    ),
  };
}

function snapshotConfig(config: AgentConfig, namespace: string | null, full = false): AgentConfig {
  return {
    modes:
      config.modes === null
        ? null
        : {
            current: config.modes.current,
            available: config.modes.available.map((mode) => ({
              id: mode.id,
              name: mode.name,
              description: null,
            })),
          },
    options: config.options
      .map(dedupeAliasChoices)
      .map((option) => narrowToSystem(option, namespace))
      .map((option) => (full ? option : clipChoices(option)))
      .map((option) => ({
      ...option,
      description: clipChoiceDescription(option.description),
      choices: option.choices.map((choice) => ({
        ...choice,
        description:
          choice.value === option.value ? clipChoiceDescription(choice.description) : null,
      })),
    })),
  };
}

export function narrowToSystem(option: AgentConfigOption, namespace: string | null): AgentConfigOption {
  if (namespace === null || option.category !== "model") return option;
  const kept = option.choices.filter(
    (choice) => choice.value === option.value || choice.value.startsWith(namespace),
  );
  return kept.length === option.choices.length ? option : { ...option, choices: kept };
}

const MAX_CHOICE_DESCRIPTION_CHARS = 120;

const MAX_SNAPSHOT_CHOICES = 40;

function clipChoices(option: AgentConfigOption): AgentConfigOption {
  if (option.choices.length <= MAX_SNAPSHOT_CHOICES) return option;
  const head = option.choices.slice(0, MAX_SNAPSHOT_CHOICES);
  if (!head.some((choice) => choice.value === option.value)) {
    const selected = option.choices.find((choice) => choice.value === option.value);
    if (selected !== undefined) head[head.length - 1] = selected;
  }
  return { ...option, choices: head, truncated: true };
}

function clipChoiceDescription(description: string | null): string | null {
  if (description === null) return null;
  const trimmed = description.trim();
  if (trimmed.length === 0) return null;
  return trimmed.length <= MAX_CHOICE_DESCRIPTION_CHARS
    ? trimmed
    : `${trimmed.slice(0, MAX_CHOICE_DESCRIPTION_CHARS - 1).trimEnd()}…`;
}

const PLACEHOLDER_CHOICE_VALUES = new Set(["default"]);

export const MAX_TITLE_CHARS = 120;

const DERIVED_TITLE_CHARS = 60;

export function normalizeTitle(raw: string, limit: number = MAX_TITLE_CHARS): string | null {
  const flattened = raw.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ");
  const collapsed = flattened.replace(/\s+/g, " ").trim();
  if (collapsed.length === 0) return null;
  return collapsed.length <= limit ? collapsed : `${collapsed.slice(0, limit - 1).trimEnd()}…`;
}

export function deriveSessionTitle(prompt: string): string | null {
  const firstLine = prompt.split(/\r?\n/).find((line) => line.trim().length > 0);
  if (firstLine === undefined) return null;
  const normalized = normalizeTitle(firstLine, DERIVED_TITLE_CHARS * 4);
  if (normalized === null) return null;
  if (normalized.length <= DERIVED_TITLE_CHARS) return normalized;
  const cut = normalized.slice(0, DERIVED_TITLE_CHARS - 1);
  const space = cut.lastIndexOf(" ");
  const body = space >= DERIVED_TITLE_CHARS - 13 ? cut.slice(0, space) : cut;
  return `${body.trimEnd()}…`;
}

export interface PendingPermissionSnapshot {
  permissionId: string;
  toolCallId: string | null;
  title: string;
  options: PermissionOptionSummary[];
  raisedAt: number;
  rawInput: unknown;
  content: unknown;
  outOfTurn: boolean;
}

export interface PendingElicitationSnapshot {
  elicitationId: string;
  toolCallId: string | null;
  message: string;
  fieldCount: number;
  raisedAt: number;
}

export const MAX_RESUME_ERROR_CODE_CHARS = 64;
export const MAX_RESUME_ERROR_MESSAGE_CHARS = 512;

export const MAX_EXIT_DETAIL_CHARS = MAX_RESUME_ERROR_MESSAGE_CHARS;

export interface SessionResumeState {
  state: "waiting" | "running" | "failed";
  attempts: number;
  error: { code: string; message: string } | null;
  at: number;
}

export function resumeGiveUpPersists(reason: ResumeGiveUp): boolean {
  return reason === "forgotten";
}

export interface SessionSnapshot {
  id: string;
  agent: AgentId;
  customAgent: string | null;
  cwd: string;
  workspace: SessionWorkspace;
  status: SessionStatus;
  agentSessionId: string | null;
  agentHandle: AgentHandle | null;
  turn: number | null;
  turnStartedAt: number | null;
  unpromptedSince: number | null;
  cancelRequestedAt: number | null;
  queuedPrompts: QueuedPrompt[];
  backgroundTasks: BackgroundTask[];
  reportsBackgroundTasks: boolean;
  midTurnDelivery: "steer" | "queue" | null;
  marksDelivery: true;
  keyedSends: true;
  lastEventAt: number | null;
  createdAt: number;
  agentConfig: AgentConfig;
  commandsRevision: number;
  title: string | null;
  nickname: string;
  pinned: boolean;
  peerMessages: boolean;
  purpose: SessionPurpose | null;
  rank: number | null;
  contextUsage: ContextUsage | null;
  firstSeq: number;
  lastSeq: number;
  dropped: number;
  pendingPermissions: PendingPermissionSnapshot[];
  pendingElicitations: PendingElicitationSnapshot[];
  exit: SessionExit | null;
  resume?: SessionResumeState;
  reduced?: SnapshotReduction;
}

export interface SnapshotReduction {
  pendingPermissions: number;
  pendingElicitations: number;
  blobs: boolean;
}

export type DecisionWord = "allow" | "allow_always" | "reject" | "reject_always";
export type PermissionAnswer = { optionId: string } | { decision: DecisionWord } | { cancel: true };

export type PermissionResult =
  | {
      kind: "ok";
      permissionId: string;
      outcome: "selected" | "cancelled";
      optionId: string | null;
      seq: number | null;
      delivered: "sent" | "agent_gone";
    }
  | {
      kind: "already_answered";
      permissionId: string;
      outcome: "selected" | "cancelled";
      optionId: string | null;
      at: number;
      by: AnswerResolvedBy;
    }
  | { kind: "expired"; permissionId: string }
  | { kind: "not_found" }
  | { kind: "invalid_option"; options: PermissionOptionSummary[] }
  | { kind: "no_matching_option"; options: PermissionOptionSummary[] };

export type ElicitationAnswerBody =
  | { content: Record<string, ElicitationContentValue> }
  | { decline: true }
  | { cancel: true };

export type ElicitationContentValue = string | number | boolean | string[];

export interface ElicitationProblem {
  key: string;
  code:
    | "unknown_field"
    | "missing"
    | "wrong_type"
    | "not_an_option"
    | "too_short"
    | "too_long"
    | "too_small"
    | "too_large"
    | "too_few"
    | "too_many"
    | "duplicate";
  detail: string;
}

export type ElicitationResult =
  | {
      kind: "ok";
      elicitationId: string;
      action: "accept" | "decline" | "cancel";
      seq: number | null;
      delivered: "sent" | "agent_gone";
    }
  | {
      kind: "already_answered";
      elicitationId: string;
      action: "accept" | "decline" | "cancel";
      at: number;
      by: AnswerResolvedBy;
    }
  | { kind: "expired"; elicitationId: string }
  | { kind: "not_found" }
  | { kind: "invalid_content"; problems: ElicitationProblem[]; fields: ElicitationField[] };

export type AgentConfigResult =
  | { kind: "ok"; config: AgentConfig }
  | { kind: "busy"; status: SessionStatus }
  | { kind: "turn_in_flight"; status: SessionStatus }
  | { kind: "not_ready"; status: SessionStatus }
  | { kind: "terminal"; status: SessionStatus }
  | { kind: "unknown_option"; options: AgentConfigOption[] }
  | { kind: "invalid_value"; option: AgentConfigOption }
  | { kind: "unknown_mode"; modes: AgentModes | null };

export type PromptResult =
  | { kind: "accepted"; turn: number; seq: number }
  | { kind: "turn_in_flight"; status: SessionStatus }
  | { kind: "busy"; status: SessionStatus }
  | { kind: "not_ready"; status: SessionStatus }
  | { kind: "terminal"; status: SessionStatus; exit: SessionExit | null };

export type MidTurnResult =
  | { kind: "steered"; turn: number; seq: number }
  | { kind: "queued"; id: string; seq: number; position: number }
  | { kind: "accepted"; turn: number; seq: number }
  | { kind: "queue_full"; limit: number }
  | { kind: "busy"; status: SessionStatus }
  | { kind: "not_ready"; status: SessionStatus }
  | { kind: "terminal"; status: SessionStatus; exit: SessionExit | null };

export type PeerMidTurnResult = MidTurnResult | { kind: "messaging_off"; where: "machine" | "conversation" };

export interface QueuedPrompt {
  id: string;
  seq: number;
  at: number;
}

export interface MentionNote {
  text: string;
  mentions: PromptMention[];
}

export type PromptMarker = { answers: string } | { run: string };

interface QueuedEntry extends QueuedPrompt {
  text: string;
  attachments: readonly UploadRow[];
  note: string | null;
  peer: boolean;
  order: number;
}

export const MAX_QUEUED_PROMPTS = 8;

export const MAX_ANSWERED_SENDS = 8;

export const MAX_QUEUED_PEER_PROMPTS = 4;

export const PEER_WAKE_REASONS: readonly ExitReason[] = [
  "parked",
  "config_changed",
  "agent_exited",
  "daemon_restarted",
  "daemon_shutdown",
];

export type Waker = "person" | "peer";

export function stoppedBeforeDelivery(count: number): string {
  return count === 1
    ? "the session stopped before this message reached the agent"
    : `the session stopped before ${count} messages reached the agent`;
}

export function peerMessagesOffBeforeDelivery(count: number, where: "machine" | "conversation"): string {
  const place = where === "machine" ? "on this machine" : "for this conversation";
  return count === 1
    ? `agent messaging was switched off ${place} before a message from another agent reached the agent`
    : `agent messaging was switched off ${place} before ${count} messages from other agents reached the agent`;
}

export function clearedWithBackgroundWork(count: number): string {
  return count === 1
    ? "one background task was still running in the conversation this cleared"
    : `${count} background tasks were still running in the conversation this cleared`;
}

export function stoppedWithBackgroundWork(count: number): string {
  return count === 1
    ? "the agent was still running one background task when it was shut down"
    : `the agent was still running ${count} background tasks when it was shut down`;
}

export type ClearResult =
  | { kind: "cleared"; seq: number }
  | { kind: "busy"; status: SessionStatus }
  | { kind: "not_ready"; status: SessionStatus }
  | { kind: "terminal"; status: SessionStatus; exit: SessionExit | null };

export type CancelResult =
  | { kind: "cancelled"; turn: number | null; settled: boolean }
  | { kind: "no_turn"; status: SessionStatus }
  | { kind: "busy"; status: SessionStatus }
  | { kind: "not_ready"; status: SessionStatus }
  | { kind: "terminal"; status: SessionStatus; exit: SessionExit | null };

export type StopTaskResult =
  | { kind: "answered"; stopped: boolean }
  | { kind: "no_task" }
  | { kind: "failed"; detail: string }
  | { kind: "not_ready"; status: SessionStatus }
  | { kind: "terminal"; status: SessionStatus; exit: SessionExit | null };

export class StartTimeoutError extends Error {
  constructor(
    readonly sessionId: string,
    readonly timeoutMs: number,
  ) {
    super(
      `agent did not start within ${timeoutMs / 1000}s. The session is recorded as ${sessionId}; ` +
        "it will be disposed if the agent turns up late.",
    );
    this.name = "StartTimeoutError";
  }
}

export type ResumeUnavailableReason = "session_live" | "no_agent_session_id";

export class ResumeUnavailableError extends Error {
  constructor(
    readonly sessionId: string,
    readonly reason: ResumeUnavailableReason,
  ) {
    super(
      reason === "session_live"
        ? "this session has not ended; stop it before resuming"
        : "this session has no agent session id, so there is nothing to reattach to",
    );
    this.name = "ResumeUnavailableError";
  }
}

interface PendingRecord {
  info: PendingPermissionSnapshot;
  resolve: (response: acp.RequestPermissionResponse) => void;
}

interface ResolutionRecord {
  outcome: "selected" | "cancelled";
  optionId: string | null;
  at: number;
  by: AnswerResolvedBy;
}

interface PendingElicitationRecord {
  info: PendingElicitationSnapshot;
  form: ElicitationForm;
  resolve: (response: acp.CreateElicitationResponse, from: "plugin" | null) => void;
  posed?: PosedQuestion;
}

interface ElicitationResolutionRecord {
  action: "accept" | "decline" | "cancel";
  at: number;
  by: AnswerResolvedBy;
}

export type SessionWatcher = (snapshot: SessionSnapshot) => void;

export interface SessionMetaChange {
  title?: string | null;
  pinned?: boolean;
  rank?: number | null;
  nickname?: string;
  peerMessages?: boolean;
}

export interface ManagedSessionInit {
  createdAt?: number;
  agentSessionId?: string | null;
  agentHandle?: AgentHandle | null;
  exit?: SessionExit | null;
  turnCounter?: number;
  lastEventAt?: number | null;
  askSeq?: number;
  askSalt?: string;
  resumeGaveUp?: ResumeGiveUp | null;
  title?: string | null;
  pinned?: boolean;
  rank?: number | null;
  peerMessagesOff?: boolean;
  agentState?: AgentStateMemory | null;
  ultracode?: boolean | null;
  openQuestion?: OpenQuestionRow | null;
  queued?: QueuedRow | null;
  answeredSends?: readonly AnsweredSend[];
  totals?: Totals | null;
}

export type PeerMcpServers = (sessionId: string, capabilities: acp.McpCapabilities, launch: McpLaunch) => acp.McpServer[];

export interface ManagedSessionOptions {
  nickname: string;
  purpose?: SessionPurpose | null;
  teamRun?: boolean;
  teamChat?: boolean;
  teamDoc?: boolean;
  teamChannel?: boolean;
  teamImport?: boolean;
  teamBuilder?: boolean;
  sessionStore?: SessionStore | null;
  makeRoomForWake?: () => Promise<void>;
  restore?: ManagedSessionInit;
  runtime?: SessionRuntime;
  uploads?: UploadsPort | null;
  elicitationAllowed?: () => boolean;
  ultracodeDefault?: () => boolean;
  wedgedCancelMs?: () => number;
  customAgent?: string | null;
  resolveCustomAgent?: (id: string) => { harness: AgentId; system: SystemId; model: string } | null;
  machineCatalogue?: () => MachineCatalogue;
  onWarning?: (detail: string) => void;
  peerMcpServers?: PeerMcpServers;
  onPeerMessagesOff?: (sessionId: string) => void;
  deliverAnswer?: (managed: ManagedSession, text: string, answers: string, from: "plugin" | null) => Promise<void>;
  deliverRunOutput?: (managed: ManagedSession, text: string, runId: string) => Promise<void>;
}

export interface UploadsPort {
  resolve(sessionId: string, uploadIds: readonly string[]): ResolveResult;
  blocksFor(rows: readonly UploadRow[], caps: { image: boolean }): Promise<acp.ContentBlock[]>;
  markConsumed(sessionId: string, uploadIds: readonly string[]): void;
  keepAgentImage(sessionId: string, mime: string, data: string): StoredFileRef | null;
  keepAgentFile(sessionId: string, sourcePath: string, options?: KeepFileOptions): Promise<KeepFileResult>;
}

export class ManagedSession {
  readonly createdAt: number;
  readonly log: SessionLog;

  private session: Session | null = null;
  private startPromise: Promise<Session> | null = null;
  private startAbandoned = false;
  private stopRequested = false;
  private authRestartArmed = true;
  private stopping: Promise<void> | null = null;
  private exitRecord: SessionExit | null = null;
  private resuming: Promise<void> | null = null;
  private quietResume = false;

  private resumeAttempts = 0;
  private lastResumeFailureAt: number | null = null;
  private resumeError: { code: string; message: string } | null = null;
  private resumeGivenUp: ResumeGiveUp | null = null;

  private turn: number | null = null;
  private turnCounter: number;
  private turnStartedAt: number | null = null;
  private cancelRequestedAt: number | null = null;
  private cancelWatch: ReturnType<typeof setTimeout> | null = null;
  private unpromptedCancelWatch: ReturnType<typeof setTimeout> | null = null;
  private queuedPrompts: QueuedEntry[] = [];
  private answeredSends: readonly AnsweredSend[] = [];
  private readonly sendsUnderWay = new Map<string, Promise<unknown>>();
  private acceptOrder = 0;
  private readonly warn: ((detail: string) => void) | null = null;
  private queueSeq = 0;
  private midTurnAccepted = 0;
  private midTurnPeerAccepted = 0;
  private peerDrop: { generation: number; where: "machine" | "conversation" } = { generation: 0, where: "machine" };
  private peerTurns = 0;
  private peerDepthValue = 0;
  private readonly peerMcpServers: PeerMcpServers | null;
  private readonly onPeerMessagesOff: ((sessionId: string) => void) | null;
  private readonly deliverAnswer:
    | ((managed: ManagedSession, text: string, answers: string, from: "plugin" | null) => Promise<void>)
    | null;
  private readonly deliverRunOutput: ((managed: ManagedSession, text: string, runId: string) => Promise<void>) | null;
  private posedWaiter: { elicitationId: string; settle: (answer: string | null) => void } | null = null;
  private lastEventAt: number | null = null;
  private lastAgentEventAt: number | null = null;

  private parkedAtSignOut = false;

  private clearing = false;

  get restarting(): boolean {
    return this.restart !== null;
  }

  private get replacingConfig(): boolean {
    return this.clearing || this.restarting || this.resuming !== null;
  }

  whenRestarted(): Promise<void> {
    return this.restart?.done ?? Promise.resolve();
  }

  whenResumed(): Promise<void> {
    return this.resuming?.catch(() => {}) ?? Promise.resolve();
  }

  private restart: { readonly config: AgentConfig; readonly done: Promise<void> } | null = null;
  private stopDuringRestart: ExitReason | null = null;

  private wakeConfig: AgentConfig | null = null;

  private get snapshotConfigSource(): AgentConfig {
    const held = this.restart?.config ?? this.wakeConfig ?? null;
    if (held === null || held.options.length === 0) return this.agentConfigState;
    if (this.agentConfigState.options.length === 0) return this.agentConfigState;
    return held;
  }

  private restoredAgentSessionId: string | null;
  private restoredAgentHandle: AgentHandle | null;

  private agentConfigState: AgentConfig = { modes: null, options: [] };
  private unsubscribeConfig: (() => void) | null = null;

  private agentCommandsState: AgentCommands = { commands: [], dropped: 0 };
  private commandsRevisionValue = 0;
  private unsubscribeCommands: (() => void) | null = null;

  private titleValue: string | null;
  private nicknameValue: string;
  private pinnedValue: boolean;
  private peerMessagesOffValue: boolean;
  private purposeValue: SessionPurpose | null;
  private runSettings: TeamRunSettings | null = null;
  private runAuthor: Record<string, string> = {};
  private servers: RunServers | null = null;
  private mask: Mask | null = null;
  private keyMask: Mask | null = null;
  private githubEnv: Record<string, string> = {};
  readonly teamRun: boolean;
  readonly teamChat: boolean;
  readonly teamDoc: boolean;
  readonly teamBuilder: boolean;
  teamChannel: boolean;
  teamImport: boolean;
  private rankValue: number | null;

  private ultracodeChoice: boolean | null;
  private heldTotals: Totals | null = null;
  private readonly ultracodeDefault: () => boolean;

  private contextUsageState: ContextUsage | null = null;
  private unsubscribeUsage: (() => void) | null = null;
  private backgroundTasksState: readonly BackgroundTask[] = [];
  private readonly liveRuns = new Set<string>();
  private earlierTasks: readonly BackgroundTask[] = [];
  private reportsBackgroundTasksState = false;
  private unsubscribeBackgroundTasks: (() => void) | null = null;
  private unpromptedSinceState: number | null = null;
  private unsubscribeUnprompted: (() => void) | null = null;

  private readonly sessionStore: SessionStore | null;
  private readonly makeRoomForWake: (() => Promise<void>) | null;

  private readonly pending = new Map<string, PendingRecord>();
  private readonly resolved = new Map<string, ResolutionRecord>();
  private askSeq: number;
  private readonly askSalt: string;

  private readonly pendingElicitations = new Map<string, PendingElicitationRecord>();
  private readonly resolvedElicitations = new Map<string, ElicitationResolutionRecord>();

  private readonly watchers = new Set<SessionWatcher>();
  private readonly runtime: SessionRuntime;
  private readonly uploads: UploadsPort | null;
  private readonly elicitationAllowed: () => boolean;
  private readonly wedgedCancelMs: () => number;

  private readonly keepAgentImage = (mime: string, data: string): StoredFileRef | null =>
    this.uploads?.keepAgentImage(this.id, mime, data) ?? null;

  readonly customAgent: string | null;
  private readonly machineCatalogue: () => MachineCatalogue;
  private readonly resolveCustomAgent: (
    id: string,
  ) => { harness: AgentId; system: SystemId; model: string } | null;

  constructor(
    readonly id: string,
    readonly agent: AgentId,
    readonly workspace: SessionWorkspace,
    store: EventStore,
    options: ManagedSessionOptions,
  ) {
    this.customAgent = options.customAgent ?? null;
    this.resolveCustomAgent = options.resolveCustomAgent ?? (() => null);
    this.machineCatalogue = options.machineCatalogue ?? (() => BUILTIN_CATALOGUE);
    const onWarning = options.onWarning;
    this.warn = onWarning ?? null;
    this.log = new SessionLog(
      id,
      store,
      onWarning === undefined
        ? undefined
        : (_listener, error) =>
            onWarning(`a stream listener on ${id} threw and was dropped: ${describeError(error)}`),
    );
    this.sessionStore = options.sessionStore ?? null;
    this.makeRoomForWake = options.makeRoomForWake ?? null;
    this.runtime = options.runtime ?? new LocalRuntime();
    this.uploads = options.uploads ?? null;
    this.elicitationAllowed = options.elicitationAllowed ?? (() => true);
    this.wedgedCancelMs = options.wedgedCancelMs ?? (() => WEDGED_CANCEL_MS);
    this.peerMcpServers = options.peerMcpServers ?? null;
    this.onPeerMessagesOff = options.onPeerMessagesOff ?? null;
    this.deliverAnswer = options.deliverAnswer ?? null;
    this.deliverRunOutput = options.deliverRunOutput ?? null;

    const init = options.restore ?? {};
    this.createdAt = init.createdAt ?? Date.now();
    this.restoredAgentSessionId = init.agentSessionId ?? null;
    this.restoredAgentHandle = init.agentHandle ?? null;
    this.exitRecord = init.exit ?? null;
    this.turnCounter = init.turnCounter ?? 0;
    this.lastEventAt = init.lastEventAt ?? null;
    this.askSeq = init.askSeq ?? 0;
    this.askSalt = init.askSalt ?? randomBytes(2).toString("hex").slice(0, 3);
    this.resumeGivenUp = init.resumeGaveUp ?? null;
    this.titleValue = init.title ?? null;
    this.nicknameValue = options.nickname;
    this.pinnedValue = init.pinned ?? false;
    this.rankValue = init.rank ?? null;
    this.purposeValue = options.purpose ?? null;
    this.teamRun = options.teamRun === true;
    this.teamChat = options.teamChat === true;
    this.teamDoc = options.teamDoc === true;
    this.teamBuilder = options.teamBuilder === true;
    this.teamChannel = options.teamChannel === true;
    this.teamImport = options.teamImport === true;
    this.peerMessagesOffValue = (init.peerMessagesOff ?? false) || this.purposeValue !== null;
    if (init.agentState != null) {
      this.agentConfigState = init.agentState.config;
      this.agentCommandsState = init.agentState.commands;
      if (this.agentConfigState.options.length > 0 || this.agentCommandsState.commands.length > 0) {
        this.commandsRevisionValue = 1;
      }
      this.earlierTasks = this.backgroundTasksState = init.agentState.tasks ?? [];
    }
    this.ultracodeChoice = init.ultracode ?? null;
    this.heldTotals = init.totals ?? null;
    this.ultracodeDefault = options.ultracodeDefault ?? (() => false);
    if (init.openQuestion != null) this.restorePosed(init.openQuestion);

    this.answeredSends = init.answeredSends ?? [];
    if (init.queued != null && init.queued.turn === this.turnCounter) this.restoreQueue(init.queued);

    this.touchSafe();
  }

  recordWorkspace(warnings: readonly WorkspaceWarning[]): void {
    this.safeAppend({
      type: "workspace",
      mode: this.workspace.mode,
      root: this.workspace.root,
      requestedCwd: this.workspace.requestedCwd,
      branch: this.workspace.git?.branch ?? null,
      baseCommit: this.workspace.git?.baseCommit ?? null,
      plainReason: this.workspace.plainReason,
      warnings: warnings.map((warning) => ({ code: warning.code, message: warning.message })),
    });
    this.touchSafe();
  }

  static restore(
    row: PersistedSession,
    store: EventStore,
    options: Omit<ManagedSessionOptions, "restore">,
  ): ManagedSession {
    return new ManagedSession(row.id, row.agent, row.workspace, store, {
      ...options,
      customAgent: row.customAgent,
      restore: {
        createdAt: row.createdAt,
        agentSessionId: row.agentSessionId,
        agentHandle: row.agentHandle,
        exit: row.exit,
        turnCounter: row.turnCounter,
        lastEventAt: row.lastEventAt,
        askSeq: row.askSeq,
        askSalt: row.askSalt,
        resumeGaveUp: isPersistedGiveUp(row.resumeGaveUp) ? row.resumeGaveUp : null,
        title: row.title,
        pinned: row.pinned,
        rank: row.rank,
        peerMessagesOff: row.peerMessagesOff,
        agentState:
          row.exit !== null && revivableByPrompt(row.exit.reason, row.agentSessionId)
            ? row.agentState
            : null,
        ultracode: row.ultracode,
        openQuestion: row.openQuestion ?? null,
        queued: row.queued ?? null,
        totals: row.totals ?? null,
        answeredSends: row.answeredSends ?? [],
      },
    });
  }

  get title(): string | null {
    return this.titleValue;
  }

  get nickname(): string {
    return this.nicknameValue;
  }

  get pinned(): boolean {
    return this.pinnedValue;
  }

  get peerMessages(): boolean {
    return !this.peerMessagesOffValue && !this.teamRun;
  }

  get purpose(): SessionPurpose | null {
    return this.purposeValue;
  }

  get rank(): number | null {
    return this.rankValue;
  }

  get cwd(): string {
    return this.workspace.root;
  }

  get requestedCwd(): string {
    return this.workspace.requestedCwd;
  }

  get status(): SessionStatus {
    if (this.exitRecord) {
      if (endedWithDaemon(this.exitRecord)) return "interrupted";
      switch (this.exitRecord.reason) {
        case "start_failed":
        case "start_timeout":
          return "failed";
        case "parked":
          return "parked";
        default:
          return "exited";
      }
    }
    if (this.stopRequested) return "stopping";
    if (this.awaitingCount > 0) return "blocked";
    if (this.turn !== null) return "running";
    if (this.unpromptedSinceState !== null) return "running";
    if (this.session === null) return "starting";
    return "idle";
  }

  get terminal(): boolean {
    return this.exitRecord !== null;
  }

  get turnsEnded(): number {
    return this.turn === null ? this.turnCounter : this.turnCounter - 1;
  }

  get resumable(): boolean {
    return this.terminal && this.agentSessionId !== null;
  }

  get exit(): SessionExit | null {
    return this.exitRecord;
  }

  get lastActivityAt(): number | null {
    return this.lastEventAt;
  }

  get lastAgentActivityAt(): number | null {
    return this.lastAgentEventAt;
  }

  parkable(now: number, idleMs: number): boolean {
    if (this.status !== "idle") return false;
    if (this.clearing || this.restarting) return false;
    if (this.queuedPrompts.length > 0) return false;
    if (this.hasLiveBackgroundWork) return false;
    if (this.agentSessionId === null) return false;
    if (this.resumeGivenUp !== null) return false;
    return now - (this.lastActivityAt ?? this.createdAt) >= idleMs;
  }

  wedged(now: number, silenceMs: number, awakeSince: number | null = null): boolean {
    if (this.turn === null) return false;
    return this.silentFor(now, silenceMs, Math.max(this.turnStartedAt ?? 0, awakeSince ?? 0));
  }

  abandonTurn(): boolean {
    return this.session?.abandonTurn() ?? false;
  }

  unpromptedGoneQuiet(now: number, silenceMs: number, awakeSince: number | null = null): boolean {
    if (this.turn !== null || this.unpromptedSinceState === null) return false;
    return this.silentFor(now, silenceMs, Math.max(this.unpromptedSinceState, awakeSince ?? 0));
  }

  endUnprompted(): void {
    this.session?.endUnprompted();
  }

  private silentFor(now: number, silenceMs: number, since: number): boolean {
    if (silenceMs <= 0) return false;
    if (this.status !== "running") return false;
    if (this.clearing || this.restarting) return false;
    if (this.hasLiveBackgroundWork) return false;
    const quietSince = Math.max(this.lastAgentEventAt ?? 0, since);
    return now - quietSince >= silenceMs;
  }

  get hasLiveBackgroundWork(): boolean {
    return this.backgroundTasksState.some((task) => !isTerminalAsyncTaskState(task.state));
  }

  get resumeAttemptCount(): number {
    return this.resumeAttempts;
  }

  get resumeAbandoned(): ResumeGiveUp | null {
    return this.resumeGivenUp;
  }

  get resumeSettled(): boolean {
    if (this.resumeGivenUp === null || !resumeGiveUpPersists(this.resumeGivenUp)) return false;
    return !this.conversationKnownEmpty();
  }

  noteResumeFailure(code: string, message: string): number {
    this.resumeAttempts += 1;
    this.lastResumeFailureAt = Date.now();
    this.resumeError = { code, message };
    this.touchSafe();
    return this.resumeAttempts;
  }

  deferResume(code: string, message: string): void {
    this.lastResumeFailureAt = Date.now();
    this.resumeError = { code, message };
    this.touchSafe();
  }

  abandonResume(reason: ResumeGiveUp, code: string, message: string): void {
    if (this.resumeGivenUp !== null) return;
    this.resumeGivenUp = reason;
    this.dropQueuedUndelivered();
    this.lastResumeFailureAt = Date.now();
    this.resumeError = { code, message };
    this.safeAppend({
      type: "error",
      message: `could not reattach an agent to this session: ${message}`,
      data: { code, reason },
    });
    this.touchSafe();
  }

  get agentSessionId(): string | null {
    return this.session?.sessionId ?? this.restoredAgentSessionId;
  }

  get agentHandle(): AgentHandle | null {
    return this.session?.handle ?? this.restoredAgentHandle;
  }

  private get awaitingCount(): number {
    return this.pending.size + this.pendingElicitations.size;
  }

  snapshot(options: { fullConfig?: boolean; listing?: boolean } = {}): SessionSnapshot {
    const stats = this.log.stats();
    return Object.freeze({
      id: this.id,
      agent: this.agent,
      customAgent: this.customAgent,
      cwd: this.cwd,
      workspace: { ...this.workspace, git: this.workspace.git && { ...this.workspace.git } },
      status: this.status,
      agentSessionId: this.agentSessionId,
      agentHandle: this.agentHandle,
      turn: this.turn,
      turnStartedAt: this.turnStartedAt,
      unpromptedSince: this.unpromptedSinceState,
      cancelRequestedAt: this.cancelRequestedAt,
      queuedPrompts: this.queuedPrompts.map((entry) => ({ id: entry.id, seq: entry.seq, at: entry.at })),
      backgroundTasks:
        options.listing === true
          ? this.backgroundTasksState.map((task) => ({ ...task, outputFilePath: null }))
          : [...this.backgroundTasksState],
      reportsBackgroundTasks: this.reportsBackgroundTasksState,
      midTurnDelivery: this.session === null ? null : this.session.supportsSteering ? "steer" : "queue",
      marksDelivery: true,
      keyedSends: true,
      lastEventAt: this.lastEventAt,
      createdAt: this.createdAt,
      title: this.titleValue,
      nickname: this.nicknameValue,
      pinned: this.pinnedValue,
      peerMessages: this.peerMessages,
      purpose: this.purposeValue,
      rank: this.rankValue,
      contextUsage:
        this.contextUsageState === null
          ? null
          : { ...this.contextUsageState, cost: this.contextUsageState.cost && { ...this.contextUsageState.cost } },
      agentConfig: snapshotConfig(
        withUltracode(this.snapshotConfigSource, this.agent, this.ultracodeWanted),
        this.modelNamespace,
        options.fullConfig === true,
      ),
      commandsRevision: this.commandsRevisionValue,
      firstSeq: oldestAvailable(stats),
      lastSeq: stats.lastSeq,
      dropped: stats.dropped,
      pendingPermissions: [...this.pending.values()].map((record) => ({
        ...record.info,
        options: [...record.info.options],
      })),
      pendingElicitations: [...this.pendingElicitations.values()].map((record) => ({
        ...record.info,
      })),
      exit: this.exitRecord === null ? null : { ...this.exitRecord },
      ...(this.resumeState === null ? {} : { resume: this.resumeState }),
    });
  }

  private get resumeState(): SessionResumeState | null {
    if (this.resuming !== null) {
      return { state: "running", attempts: this.resumeAttempts, error: null, at: Date.now() };
    }
    if (!this.terminal) return null;
    if (this.resumeGivenUp !== null) {
      return {
        state: "failed",
        attempts: this.resumeAttempts,
        error: this.resumeError && {
          code: this.resumeError.code.slice(0, MAX_RESUME_ERROR_CODE_CHARS),
          message: clip(this.resumeError.message, MAX_RESUME_ERROR_MESSAGE_CHARS),
        },
        at: this.lastResumeFailureAt ?? Date.now(),
      };
    }
    if (this.resumeAttempts === 0 && this.resumeError === null) return null;
    return {
      state: "waiting",
      attempts: this.resumeAttempts,
      error: this.resumeError && {
        code: this.resumeError.code.slice(0, MAX_RESUME_ERROR_CODE_CHARS),
        message: clip(this.resumeError.message, MAX_RESUME_ERROR_MESSAGE_CHARS),
      },
      at: this.lastResumeFailureAt ?? Date.now(),
    };
  }

  async clearContext(text: string): Promise<ClearResult> {
    if (this.terminal) return { kind: "terminal", status: this.status, exit: this.exitRecord };
    if (this.stopRequested) return { kind: "terminal", status: this.status, exit: null };
    const session = this.session;
    if (!session) return { kind: "not_ready", status: this.status };
    if (this.turn !== null || this.clearing || this.restarting) return { kind: "busy", status: this.status };
    if (this.unpromptedSinceState !== null || this.awaitingCount > 0) return { kind: "busy", status: this.status };

    const seq = this.safeAppend({ type: "prompt", text, attachments: [], from: null })?.seq ?? 0;
    this.heardFromPerson();
    this.clearing = true;
    this.touchSafe();

    try {
      const moved = await session.clearContext();
      this.restoredAgentSessionId = moved.next;
      this.earlierTasks = [];
      this.applyBackgroundTasks(session.backgroundTasks);
      this.safeAppend({
        type: "context_cleared",
        agentSessionId: moved.next,
        previousAgentSessionId: moved.previous,
        command: text,
      });
      if (moved.abandonedTasks > 0) {
        this.safeAppend({
          type: "error",
          message: clearedWithBackgroundWork(moved.abandonedTasks),
          data: null,
        });
      }
      this.applyAgentConfig(session.agentConfig);
      this.touchSafe();
      return { kind: "cleared", seq };
    } finally {
      this.clearing = false;
      this.deliverQueued();
    }
  }

  watch(watcher: SessionWatcher): () => void {
    this.watchers.add(watcher);
    return () => {
      this.watchers.delete(watcher);
    };
  }

  private get ultracodeWanted(): boolean {
    return this.ultracodeChoice ?? this.ultracodeDefault();
  }

  setRunSettings(settings: TeamRunSettings | null): void {
    this.runSettings = settings;
    const mask = Mask.of(settings);
    if (mask === null) return;
    this.mask = mask;
    this.redact();
  }

  setRunGithub(github: { env: Record<string, string>; mask: Mask } | null): void {
    this.githubEnv = github?.env ?? {};
    if (github === null) return;
    this.keyMask = github.mask;
    this.redact();
  }

  private spoken(text: string): string {
    const own = this.mask?.text(text) ?? text;
    return this.keyMask?.text(own) ?? own;
  }

  private redact(): void {
    this.log.redact = (event) => {
      const own = this.mask === null ? event : this.mask.value(event);
      return this.keyMask === null ? own : this.keyMask.value(own);
    };
  }

  setRunAuthor(author: TeamClaimedRun["author"] | null): void {
    const { name, email } = author ?? {};
    this.runAuthor = {
      ...(name === undefined ? {} : { GIT_AUTHOR_NAME: name, GIT_COMMITTER_NAME: name }),
      ...(email === undefined ? {} : { GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_EMAIL: email }),
    };
  }

  get runServers(): RunServers | null {
    return this.servers;
  }

  setRunServers(servers: RunServers | null): void {
    this.servers = servers;
    if (servers === null) return;
    const mask = Mask.of(this.runSettings, servers.secrets);
    if (mask === null) return;
    this.mask = mask;
    this.redact();
  }

  private get assembled(): { system?: SystemId; model?: string } {
    if (this.customAgent === null) return {};
    const one = this.resolveCustomAgent(this.customAgent);
    if (one === null) return {};
    if (one.harness !== this.agent) return {};
    return { system: one.system, model: one.model };
  }

  private get modelNamespace(): string | null {
    const system = this.assembled.system;
    if (system === undefined) return null;
    const spec = this.machineCatalogue().system(system);
    if (spec === null) return null;
    return spec.nativeHarness === this.agent ? spec.nativeModelPrefix : null;
  }

  private get launchOptions(): SessionOptions {
    return {
      agent: this.agent,
      ...this.assembled,
      ...(this.runSettings === null && Object.keys({ ...this.githubEnv, ...this.runAuthor }).length === 0
        ? {}
        : { launch: { env: { ...this.githubEnv, ...this.runSettings?.env, ...this.runAuthor }, args: this.runSettings?.args ?? [] } }),
      ...((this.runSettings?.model ?? null) === null ? {} : { model: this.runSettings!.model, requireModel: true }),
      cwd: this.cwd,
      sessionKey: this.id,
      permissions: this.resolvePermission,
      elicitations: this.asksPeople ? this.resolveElicitation : null,
      runtime: this.runtime,
      machine: this.machineCatalogue(),
      keepImage: this.keepAgentImage,
      ultracode: this.ultracodeWanted,
      draftOnly: this.teamBuilder,
      fullAccess: this.teamRun,
      mcpServers:
        this.peerMcpServers === null ? null : (capabilities, launch) => this.peerMcpServers!(this.id, capabilities, launch),
    };
  }

  async start(timeoutMs = START_TIMEOUT_MS): Promise<void> {
    this.safeAppend({ type: "status", status: "starting", exit: null });
    await this.launch(Session.start(this.launchOptions), timeoutMs);
  }

  private async launch(starting: Promise<Session>, timeoutMs: number): Promise<void> {
    this.startPromise = starting;

    starting.then(
      (session) => this.onStarted(starting, session),
      (error: unknown) => this.onStartFailed(starting, error),
    );

    const timeout = Symbol("timeout");
    let timer: NodeJS.Timeout | undefined;
    const expiry = new Promise<typeof timeout>((resolve) => {
      timer = setTimeout(() => resolve(timeout), timeoutMs);
    });
    const outcome = await Promise.race([
      starting.then(
        () => null,
        (error: unknown) => error ?? new Error("agent failed to start"),
      ),
      expiry,
    ]).finally(() => clearTimeout(timer));

    if (outcome === timeout) {
      this.startAbandoned = true;
      throw new StartTimeoutError(this.id, timeoutMs);
    }
    if (outcome !== null) throw outcome;
  }

  async resume(timeoutMs = START_TIMEOUT_MS, quiet = false): Promise<void> {
    if (this.resuming) return this.resuming;
    this.quietResume = quiet;
    this.resuming = this.doResume(timeoutMs, quiet);
    try {
      await this.resuming;
    } finally {
      this.resuming = null;
      this.quietResume = false;
    }
  }

  private onResumed(): void {
    this.resumeAttempts = 0;
    this.lastResumeFailureAt = null;
    this.resumeError = null;
    this.resumeGivenUp = null;
    this.touchSafe();
  }

  private armForStart(): void {
    this.heldTotals = this.totals;
    this.exitRecord = null;
    this.parkedAtSignOut = false;
    this.stopRequested = false;
    this.stopping = null;
    this.startAbandoned = false;
    this.startPromise = null;
    this.session = null;
  }

  private conversationKnownEmpty(): boolean {
    if (this.turnCounter === 0) return true;

    const stats = this.log.stats();
    const from = Math.max(0, stats.lastSeq - UNUSED_CONVERSATION_LOOKBACK);
    let cleared = false;
    for (const stored of this.log.read(from, UNUSED_CONVERSATION_LOOKBACK + 1, MAX_LOOKBACK_BYTES)) {
      const type = stored.event.type;
      if (type === "context_cleared") cleared = true;
      else if (type === "prompt") cleared = false;
    }
    return cleared;
  }

  get meter(): Meter | null {
    return this.session?.meter ?? null;
  }

  private get totals(): Totals | null {
    return this.session?.meter.totals ?? this.heldTotals;
  }

  private async doResume(timeoutMs: number, quiet: boolean): Promise<void> {
    const agentSessionId = this.agentSessionId;
    if (agentSessionId === null) throw new ResumeUnavailableError(this.id, "no_agent_session_id");
    if (!this.terminal) throw new ResumeUnavailableError(this.id, "session_live");

    if (!quiet) {
      const before = this.exitRecord;
      await this.makeRoomForWake?.().catch(() => {});
      if (this.exitRecord !== before) throw new ResumeUnavailableError(this.id, "session_live");
    }

    const previousExit = this.exitRecord;
    const own = [(this.runSettings?.model ?? null) === null ? null : "model", (this.runSettings?.effort ?? null) === null ? null : "thought_level"];
    const wantedConfig = { ...this.agentConfigState, options: this.agentConfigState.options.filter((one) => !own.includes(one.category)) };
    this.armForStart();

    if (!quiet) {
      this.safeAppend({ type: "status", status: "starting", exit: null });
    }
    this.touchSafe();

    const empty = this.conversationKnownEmpty();
    this.wakeConfig = wantedConfig;
    try {
      await this.launch(
        empty
          ? Session.start(this.launchOptions)
          : Session.resume({ ...this.launchOptions, agentSessionId, totals: this.heldTotals }),
        timeoutMs,
      );
      this.onResumed();
      await this.session?.restoreConfig(wantedConfig);
    } catch (error) {
      if (previousExit) {
        this.exitRecord = previousExit;
        if (!quiet) {
          this.safeAppend({ type: "status", status: this.status, exit: this.exitRecord });
        }
        this.touchSafe();
      }
      throw error;
    } finally {
      this.wakeConfig = null;
      if (this.session !== null) this.applyAgentConfig(this.session.agentConfig);
      else this.touchSafe();
    }
    this.deliverQueued();
  }

  private onStarted(launch: Promise<Session>, session: Session): void {
    if (this.startPromise !== launch) {
      void session.dispose().catch(() => {});
      return;
    }

    this.session = session;
    this.restoredAgentSessionId = session.sessionId;
    this.restoredAgentHandle = session.handle;

    void session.exited.then(
      () => this.onAgentGone(session),
      () => this.onAgentGone(session),
    );

    if (this.stopRequested || this.startAbandoned) {
      void session.dispose().catch(() => {});
      return;
    }

    this.unsubscribeConfig?.();
    this.applyAgentConfig(session.agentConfig);
    this.unsubscribeConfig = session.onConfigChanged((config) => {
      if (this.session !== session) return;
      this.applyAgentConfig(config);
    });

    this.unsubscribeUsage?.();
    const initialUsage = session.contextUsage;
    if (initialUsage !== null) this.applyContextUsage(initialUsage);
    this.unsubscribeUsage = session.onUsageChanged((usage) => {
      if (this.session !== session) return;
      this.applyContextUsage(usage);
    });

    this.unsubscribeCommands?.();
    const initialCommands = session.agentCommands;
    if (initialCommands.commands.length > 0) this.applyAgentCommands(initialCommands);
    this.unsubscribeCommands = session.onCommandsChanged((commands) => {
      if (this.session !== session) return;
      this.applyAgentCommands(commands);
    });

    this.unsubscribeBackgroundTasks?.();
    this.reportsBackgroundTasksState = session.reportsBackgroundTasks;
    this.applyBackgroundTasks(session.backgroundTasks);
    this.unsubscribeBackgroundTasks = session.onBackgroundTasksChanged((tasks) => {
      if (this.session !== session) return;
      this.applyBackgroundTasks(tasks);
    });

    this.unsubscribeUnprompted?.();
    this.disarmUnpromptedCancelWatch();
    this.unpromptedSinceState = session.unpromptedSince;
    this.unsubscribeUnprompted = session.onUnpromptedChanged((since) => {
      if (this.session !== session) return;
      this.applyUnprompted(since);
    });

    this.safeAppend({ type: "status", status: "idle", exit: null });
    this.startIdleDrain(session);
    this.touchSafe();
  }

  private startIdleDrain(session: Session): void {
    session.drainBetweenTurns((event) => {
      if (this.session !== session || this.stopRequested) return;

      if (event.type === "agent_log" || event.type === "other") {
        this.lastEventAt = this.lastAgentEventAt = Date.now();
        return;
      }

      try {
        this.record(event);
      } catch {}
    });
  }

  private applyAgentConfig(config: AgentConfig): void {
    this.agentConfigState = config;
    if (this.wakeConfig !== null) return;
    this.safeAppend({ type: "agent_config", modes: config.modes, options: config.options });
    this.touchSafe();
  }


  private applyAgentCommands(commands: AgentCommands): void {
    if (sameCommands(this.agentCommandsState, commands)) return;
    this.agentCommandsState = commands;
    this.commandsRevisionValue += 1;
    this.touchSafe();
  }

  get agentCommands(): AgentCommands {
    return this.agentCommandsState;
  }

  get commandsRevision(): number {
    return this.commandsRevisionValue;
  }

  private applyContextUsage(usage: ContextUsage): void {
    const before = this.contextUsageState;
    this.contextUsageState = usage;
    if (before !== null && !usageWorthAnnouncing(before, usage)) return;
    this.touchSafe();
  }

  private applyUnprompted(since: number | null): void {
    this.unpromptedSinceState = since;
    if (since === null) this.disarmUnpromptedCancelWatch();
    if (since === null && this.turn === null) this.cancelRequestedAt = null;
    this.touchSafe();
  }

  private applyBackgroundTasks(tasks: readonly BackgroundTask[]): void {
    const before = this.backgroundTasksState;
    const merged = withEarlierAgents(tasks, this.earlierTasks);
    this.backgroundTasksState = merged;
    if (sameBackgroundTasks(before, merged)) return;
    this.touchSafe();
  }

  setMeta(change: SessionMetaChange): SessionSnapshot {
    if (change.title !== undefined) {
      this.titleValue = change.title === null ? null : normalizeTitle(change.title);
    }
    if (change.nickname !== undefined) this.nicknameValue = change.nickname;
    if (change.pinned !== undefined) this.pinnedValue = change.pinned;
    if (change.rank !== undefined) this.rankValue = change.rank;
    if (change.peerMessages !== undefined) {
      const switchedOff = !change.peerMessages && !this.peerMessagesOffValue;
      this.peerMessagesOffValue = !change.peerMessages;
      if (switchedOff) {
        this.dropQueuedPeer("conversation");
        this.onPeerMessagesOff?.(this.id);
      }
    }
    this.touchSafe();
    return this.snapshot();
  }

  setPurpose(purpose: SessionPurpose, nickname: string): void {
    this.purposeValue = purpose;
    this.nicknameValue = nickname;
    this.touchSafe();
  }

  private get configIsDeferred(): boolean {
    if (this.exitRecord === null) return false;
    return revivableByPrompt(this.exitRecord.reason, this.agentSessionId);
  }

  private recordDeferredConfig(next: AgentConfig): AgentConfigResult {
    this.applyAgentConfig(next);
    return { kind: "ok", config: this.snapshot().agentConfig };
  }

  async setConfigOption(configId: string, value: string | boolean): Promise<AgentConfigResult> {
    if (this.replacingConfig) return { kind: "busy", status: this.status };
    if (this.configIsDeferred) {
      const deferredUltracodeId = ultracodeOptionId(this.agentConfigState, this.agent);
      if (deferredUltracodeId !== null && configId === deferredUltracodeId) {
        const wanted = value === ULTRACODE_CHOICE;
        if (wanted !== this.ultracodeWanted) {
          this.ultracodeChoice = wanted;
          this.touchSafe();
        }
        if (wanted) return { kind: "ok", config: this.snapshot().agentConfig };
      }
      const option = this.agentConfigState.options.find((candidate) => candidate.id === configId);
      if (option === undefined) return { kind: "unknown_option", options: this.agentConfigState.options };
      if (option.kind === "boolean" && typeof value !== "boolean") return { kind: "invalid_value", option };
      if (option.kind === "select" && (typeof value !== "string" || !option.choices.some((c) => c.value === value))) {
        return { kind: "invalid_value", option };
      }
      const chosen = this.agentConfigState.options.map((candidate) =>
        candidate.id === configId ? { ...candidate, value } : candidate,
      );
      if (option.category !== "model" || !modelScopesControls(this.agent)) {
        return this.recordDeferredConfig({ modes: this.agentConfigState.modes, options: chosen });
      }
      this.recordDeferredConfig({
        modes: this.agentConfigState.modes,
        options: chosen.filter((candidate) => candidate.id === configId || candidate.category === "mode"),
      });
      if (this.exitRecord?.reason === "parked") await this.resume();
      return { kind: "ok", config: this.snapshot().agentConfig };
    }
    if (this.terminal || this.stopRequested) return { kind: "terminal", status: this.status };
    if (!this.session) return { kind: "not_ready", status: this.status };

    const ultracodeId = ultracodeOptionId(this.agentConfigState, this.agent);
    if (ultracodeId !== null && configId === ultracodeId) {
      const wanted = value === ULTRACODE_CHOICE;
      if (wanted !== this.ultracodeWanted) {
        if (this.turn !== null || this.unpromptedSinceState !== null || this.awaitingCount > 0) {
          return { kind: "turn_in_flight", status: this.status };
        }
        await this.applyUltracode(wanted);
      }
      if (wanted) return { kind: "ok", config: this.snapshot().agentConfig };
    }

    const session = this.session;
    if (!session) return { kind: "not_ready", status: this.status };

    const option = this.agentConfigState.options.find((candidate) => candidate.id === configId);
    if (option === undefined) return { kind: "unknown_option", options: this.agentConfigState.options };
    if (option.kind === "boolean" && typeof value !== "boolean") {
      return { kind: "invalid_value", option };
    }
    if (option.kind === "select" && (typeof value !== "string" || !option.choices.some((c) => c.value === value))) {
      return { kind: "invalid_value", option };
    }

    await session.setConfigOption(configId, value);
    return { kind: "ok", config: this.snapshot().agentConfig };
  }

  private async applyUltracode(next: boolean): Promise<void> {
    this.ultracodeChoice = next;
    this.touchSafe();
    if (this.agentSessionId === null) return;
    await this.restartAgent();
  }

  private async restartAgent(): Promise<void> {
    const wanted = this.agentConfigState;

    let finished!: () => void;
    this.restart = {
      config: wanted,
      done: new Promise<void>((resolve) => {
        finished = resolve;
      }),
    };
    try {
      await this.stop("config_changed");
      const stoppedBy = this.stopDuringRestart;
      this.stopDuringRestart = null;
      if (stoppedBy !== null && this.exitRecord !== null) {
        this.exitRecord = { ...this.exitRecord, reason: stoppedBy, at: Date.now() };
        this.safeAppend({ type: "status", status: this.status, exit: this.exitRecord });
        return;
      }
      await this.resume();

      await this.session?.restoreConfig(wanted).catch(() => {});
    } finally {
      this.restart = null;
      this.touchSafe();
      this.deliverQueued();
      if (this.session === null) this.dropQueuedUndelivered();
      finished();
    }
  }

  get takesCredentialChange(): boolean {
    if (this.terminal || this.stopRequested) return false;
    if (this.session === null || this.agentSessionId === null) return false;
    if (this.turn !== null || this.unpromptedSinceState !== null) return false;
    if (this.awaitingCount > 0) return false;
    return !this.clearing && !this.restarting;
  }

  async applyCredentialChange(): Promise<void> {
    if (!this.takesCredentialChange) return;
    await this.restartAgent();
  }

  async setMode(modeId: string): Promise<AgentConfigResult> {
    const session = this.session;
    if (this.replacingConfig) return { kind: "busy", status: this.status };
    if (this.configIsDeferred) {
      const option = this.agentConfigState.options.find((candidate) => candidate.category === "mode");
      const known =
        this.agentConfigState.modes?.available.some((mode) => mode.id === modeId) === true ||
        option?.choices.some((choice) => choice.value === modeId) === true;
      if (!known) return { kind: "unknown_mode", modes: this.agentConfigState.modes };
      return this.recordDeferredConfig({
        modes:
          this.agentConfigState.modes === null
            ? null
            : { ...this.agentConfigState.modes, current: modeId },
        options: this.agentConfigState.options.map((candidate) =>
          candidate.category === "mode" ? { ...candidate, value: modeId } : candidate,
        ),
      });
    }
    if (this.terminal || this.stopRequested) return { kind: "terminal", status: this.status };
    if (!session) return { kind: "not_ready", status: this.status };

    const option = this.agentConfigState.options.find((candidate) => candidate.category === "mode");
    const known =
      this.agentConfigState.modes?.available.some((mode) => mode.id === modeId) === true ||
      option?.choices.some((choice) => choice.value === modeId) === true;
    if (!known) return { kind: "unknown_mode", modes: this.agentConfigState.modes };

    await session.setMode(modeId);
    return { kind: "ok", config: this.snapshot().agentConfig };
  }

  private onStartFailed(launch: Promise<Session>, error: unknown): void {
    if (this.startPromise !== launch) return;
    if (this.exitRecord) return;
    this.exitRecord = {
      reason: this.startAbandoned ? "start_timeout" : "start_failed",
      detail: clip(this.spoken(describeError(error)), MAX_EXIT_DETAIL_CHARS),
      at: Date.now(),
      agentHandle: null,
      agentConfirmedDead: true,
    };
    if (!this.quietResume) {
      this.safeAppend({ type: "status", status: this.status, exit: this.exitRecord });
    }
    this.touchSafe();
  }

  private onAgentGone(session: Session): void {
    if (this.session !== session) return;
    if (this.stopRequested || this.terminal) return;
    void this.stop("agent_exited").catch(() => {});
  }

  stop(reason: ExitReason = "stopped"): Promise<void> {
    if (RELABELS_PARKED.includes(reason) && this.exitRecord?.reason === "parked") {
      this.stopRequested = true;
      this.stopping ??= Promise.resolve();
      if (reason === "agent_signed_out") this.parkedAtSignOut = true;
      this.exitRecord = { ...this.exitRecord, reason, at: Date.now() };
      this.safeAppend({ type: "status", status: this.status, exit: this.exitRecord });
      this.touchSafe();
      return Promise.resolve();
    }
    if (this.stopping && this.restart !== null && reason !== "config_changed") this.stopDuringRestart ??= reason;
    if (this.stopping) return this.stopping;
    this.stopRequested = true;
    this.stopping = this.doStop(reason);
    return this.stopping;
  }

  returnToParked(): boolean {
    if (!this.parkedAtSignOut) return false;
    this.parkedAtSignOut = false;
    if (this.exitRecord === null || this.exitRecord.reason !== "agent_signed_out") return false;
    this.exitRecord = { ...this.exitRecord, reason: "parked", at: Date.now() };
    this.safeAppend({ type: "status", status: this.status, exit: this.exitRecord });
    this.touchSafe();
    return true;
  }

  private async doStop(reason: ExitReason): Promise<void> {
    this.disarmCancelWatch();
    this.touchSafe();

    if (this.startPromise) {
      try {
        await this.startPromise;
      } catch {}
    }

    this.sweepPending("session_stopped", reason !== "stopped" && revivableByPrompt(reason, this.agentSessionId));

    const comingBack =
      reason === "daemon_shutdown" || reason === "daemon_restarted" || reason === "config_changed";
    if (!comingBack) this.dropQueuedUndelivered();

    this.unsubscribeConfig?.();
    this.unsubscribeConfig = null;
    if (!revivableByPrompt(reason, this.agentSessionId)) {
      this.agentConfigState = { modes: null, options: [] };
    }

    this.unsubscribeUsage?.();
    this.unsubscribeUsage = null;
    this.contextUsageState = null;

    this.unsubscribeBackgroundTasks?.();
    this.unsubscribeBackgroundTasks = null;
    const abandoned = this.backgroundTasksState.filter(
      (task) => !isTerminalAsyncTaskState(task.state),
    ).length;
    if (abandoned > 0 && reason !== "parked") {
      this.safeAppend({ type: "error", message: stoppedWithBackgroundWork(abandoned), data: null });
    }
    this.earlierTasks = revivableByPrompt(reason, this.agentSessionId)
      ? outlivingAgent(this.backgroundTasksState, Date.now())
      : [];
    this.backgroundTasksState = this.earlierTasks;
    this.reportsBackgroundTasksState = false;

    this.unsubscribeUnprompted?.();
    this.unsubscribeUnprompted = null;
    this.unpromptedSinceState = null;
    this.disarmUnpromptedCancelWatch();

    this.unsubscribeCommands?.();
    this.unsubscribeCommands = null;
    if (!revivableByPrompt(reason, this.agentSessionId)) {
      const withdrawn: AgentCommands = { commands: [], dropped: 0 };
      if (!sameCommands(this.agentCommandsState, withdrawn)) {
        this.agentCommandsState = withdrawn;
        this.commandsRevisionValue += 1;
      }
    }

    const session = this.session;
    const handle = session?.handle ?? null;
    let confirmedDead = true;
    let detail: string | null = null;

    if (session) {
      try {
        await session.dispose();
      } catch (error) {
        detail = describeError(error);
      }
      if (handle !== null && (await this.runtime.alive(handle)) !== "dead") {
        await this.runtime.kill(handle, "SIGKILL");
        await delay(KILL_CONFIRM_MS);
        confirmedDead = (await this.runtime.alive(handle)) === "dead";
      }
    }

    this.exitRecord ??= {
      reason,
      detail,
      at: Date.now(),
      agentHandle: handle,
      agentConfirmedDead: confirmedDead,
    };
    this.safeAppend({ type: "status", status: this.status, exit: this.exitRecord });
    this.touchSafe();
  }

  markInterrupted(agentConfirmedDead: boolean, detail: string | null): void {
    if (this.exitRecord) return;
    this.exitRecord = {
      reason: "daemon_restarted",
      detail,
      at: Date.now(),
      agentHandle: this.restoredAgentHandle,
      agentConfirmedDead,
    };
    this.safeAppend({ type: "status", status: this.status, exit: this.exitRecord });
    this.touchSafe();
  }

  prompt(
    text: string,
    attachments: readonly UploadRow[] = [],
    from: PeerOrigin | "plugin" | null = null,
    note: MentionNote | null = null,
    marker: PromptMarker | null = null,
  ): PromptResult {
    if (this.terminal) return { kind: "terminal", status: this.status, exit: this.exitRecord };
    if (this.stopRequested) return { kind: "terminal", status: this.status, exit: null };
    const session = this.session;
    if (!session) return { kind: "not_ready", status: this.status };
    if (this.clearing || this.restarting) return { kind: "busy", status: this.status };
    if (this.turn !== null) return { kind: "turn_in_flight", status: this.status };

    const turn = this.armTurn();
    const seq = this.recordPrompt(session, text, attachments, from, note, marker);
    this.runTurn(session, text, attachments, turn, this.noteFor(session, from, note));
    return { kind: "accepted", turn, seq };
  }

  private noteFor(session: Session, from: PeerOrigin | "plugin" | null, note: MentionNote | null): string | null {
    const asks = from === null && ASK_NOTE_HARNESSES.includes(this.agent) && this.takesPosedQuestions && session.holdsPeerServer;
    const parts = [note?.text ?? null, asks ? ASK_NOTE : null, from === null && this.purposeValue === "board" ? BOARD_AGENT_NOTE : null];
    const kept = parts.filter((part): part is string => part !== null);
    return kept.length === 0 ? null : kept.join("\n");
  }

  async submit(text: string, from: PeerOrigin): Promise<PeerMidTurnResult> {
    const result = this.prompt(text, [], from);
    if (result.kind === "turn_in_flight") return await this.sendMidTurn(text, [], from);
    return result;
  }

  notePeersPaused(limit: number): void {
    this.safeAppend({
      type: "error",
      message: `stopped taking work from other agents after ${limit} turns in a row with no message from you; send anything to lift it`,
      data: null,
    });
    this.touchSafe();
  }

  dropQueuedPeer(where: "machine" | "conversation"): number {
    this.peerDrop = { generation: this.peerDrop.generation + 1, where };
    const dropped = this.queuedPrompts.filter((entry) => entry.peer).length;
    if (dropped === 0) return 0;
    this.queuedPrompts = this.queuedPrompts.filter((entry) => !entry.peer);
    this.safeAppend({ type: "error", message: peerMessagesOffBeforeDelivery(dropped, where), data: null });
    this.touchSafe();
    return dropped;
  }

  notePeerMessagesOff(unsent: number, why: "off" | "isolated" = "off"): void {
    const reason = why === "off" ? "agent messaging was switched off" : "this machine's sessions were isolated";
    this.safeAppend({
      type: "error",
      message:
        unsent === 1
          ? `a message to an agent on another machine was not sent: ${reason}`
          : `${unsent} messages to agents on other machines were not sent: ${reason}`,
      data: null,
    });
    this.touchSafe();
  }

  get peerTurnsSinceHuman(): number {
    return this.peerTurns;
  }

  get peerDepth(): number {
    return this.peerDepthValue;
  }

  sendMidTurn(
    text: string,
    attachments?: readonly UploadRow[],
    from?: "plugin" | null,
    note?: MentionNote | null,
    marker?: PromptMarker | null,
  ): Promise<MidTurnResult>;
  sendMidTurn(text: string, attachments: readonly UploadRow[], from: PeerOrigin): Promise<PeerMidTurnResult>;
  async sendMidTurn(
    text: string,
    attachments: readonly UploadRow[] = [],
    from: PeerOrigin | "plugin" | null = null,
    note: MentionNote | null = null,
    marker: PromptMarker | null = null,
  ): Promise<PeerMidTurnResult> {
    if (this.terminal) return { kind: "terminal", status: this.status, exit: this.exitRecord };
    if (this.stopRequested) return { kind: "terminal", status: this.status, exit: null };
    const session = this.session;
    if (!session) return { kind: "not_ready", status: this.status };
    if (this.clearing || this.restarting) return { kind: "busy", status: this.status };

    const turn = this.turn;
    if (turn === null) return this.asMidTurn(this.prompt(text, attachments, from, note, marker));

    if (this.queuedPrompts.length + this.midTurnAccepted >= MAX_QUEUED_PROMPTS) {
      return { kind: "queue_full", limit: MAX_QUEUED_PROMPTS };
    }
    const peer = from !== null && from !== "plugin";
    if (peer) {
      const held = this.queuedPrompts.filter((entry) => entry.peer).length;
      if (held + this.midTurnPeerAccepted >= MAX_QUEUED_PEER_PROMPTS) {
        return { kind: "queue_full", limit: MAX_QUEUED_PEER_PROMPTS };
      }
      this.midTurnPeerAccepted += 1;
    }

    this.midTurnAccepted += 1;
    const order = ++this.acceptOrder;
    const dropGeneration = this.peerDrop.generation;
    const noteText = this.noteFor(session, from, note);
    try {
      const seq = this.recordPrompt(session, text, attachments, from, note, marker);

      let promptRequired = false;
      if (session.supportsSteering && this.cancelRequestedAt === null) {
        const extra = [...(await this.attachmentBlocks(session, attachments)), ...noteBlocks(noteText)];
        if (this.cancelRequestedAt === null) {
          const outcome = await session.steer(text, extra);
          if (outcome === "injected") {
            this.touchSafe();
            return { kind: "steered", turn, seq };
          }
          if (outcome === "started_new_turn") {
            this.warn?.(`${this.id}: a steered message started a turn this daemon cannot see end`);
            this.touchSafe();
            return { kind: "steered", turn, seq };
          }
          promptRequired = outcome === "prompt_required";
        }
      }

      if (this.terminal || this.stopRequested) {
        this.safeAppend({ type: "error", message: stoppedBeforeDelivery(1), data: null });
        return { kind: "terminal", status: this.status, exit: this.exitRecord };
      }

      if (peer && this.peerDrop.generation !== dropGeneration) {
        const { where } = this.peerDrop;
        this.safeAppend({ type: "error", message: peerMessagesOffBeforeDelivery(1, where), data: null });
        this.touchSafe();
        return { kind: "messaging_off", where };
      }

      if (promptRequired && this.turn === null && !this.clearing && !this.restarting) {
        const live = this.session;
        if (live !== null) {
          const started = this.armTurn();
          this.runTurn(live, text, attachments, started, noteText);
          return { kind: "accepted", turn: started, seq };
        }
      }

      if (this.queuedPrompts.length >= MAX_QUEUED_PROMPTS) {
        this.safeAppend({
          type: "error",
          message: "too many messages were already waiting, so this one was not queued",
          data: null,
        });
        return { kind: "queue_full", limit: MAX_QUEUED_PROMPTS };
      }

      this.queueSeq += 1;
      const entry: QueuedEntry = {
        id: `q_${this.queueSeq}`,
        seq,
        at: Date.now(),
        text,
        attachments,
        note: noteText,
        peer,
        order,
      };
      const ahead = this.queuedPrompts.findIndex((queued) => queued.order > order);
      const position = ahead === -1 ? this.queuedPrompts.length : ahead;
      this.queuedPrompts.splice(position, 0, entry);
      this.touchSafe();
      this.deliverQueued();
      return { kind: "queued", id: entry.id, seq, position };
    } finally {
      this.midTurnAccepted -= 1;
      if (peer) this.midTurnPeerAccepted -= 1;
    }
  }

  private asMidTurn(result: PromptResult): MidTurnResult {
    return result.kind === "turn_in_flight" ? { kind: "busy", status: result.status } : result;
  }

  private armTurn(): number {
    this.turnCounter += 1;
    const turn = this.turnCounter;
    this.turn = turn;
    this.turnStartedAt = Date.now();
    this.cancelRequestedAt = null;
    this.authRestartArmed = true;
    return turn;
  }

  private recordPrompt(
    session: Session,
    text: string,
    attachments: readonly UploadRow[],
    from: PeerOrigin | "plugin" | null,
    note: MentionNote | null,
    marker: PromptMarker | null,
  ): number {
    if (from === null || from === "plugin") {
      if (this.titleValue === null) this.titleValue = deriveSessionTitle(text);
    }
    if (from === null) {
      this.heardFromPerson();
    } else if (from !== "plugin") {
      this.peerTurns += 1;
      this.peerDepthValue = Math.max(this.peerDepthValue, from.hops);
    }

    const caps = { image: session.acceptsImages };
    const refs =
      attachments.length === 0
        ? null
        : attachments.map((row) => ({
            uploadId: row.uploadId,
            name: row.name,
            mime: row.mime,
            bytes: row.bytes,
            inlined: inlinesImage(row.mime, row.bytes, caps),
          }));

    const logged = from === "plugin" ? null : from;
    const mentions = from === null && note !== null && note.mentions.length > 0 ? { mentions: note.mentions } : {};
    const seq = this.safeAppend({ type: "prompt", text, attachments: refs, from: logged, ...mentions, ...marker })?.seq ?? 0;

    if (attachments.length > 0) {
      this.uploads?.markConsumed(
        this.id,
        attachments.map((row) => row.uploadId),
      );
    }
    return seq;
  }

  private heardFromPerson(): void {
    this.peerTurns = 0;
    this.peerDepthValue = 0;
  }

  private async attachmentBlocks(
    session: Session,
    attachments: readonly UploadRow[],
  ): Promise<acp.ContentBlock[]> {
    if (attachments.length === 0 || !this.uploads) return [];
    return await this.uploads.blocksFor(attachments, { image: session.acceptsImages });
  }

  private runTurn(
    session: Session,
    text: string,
    attachments: readonly UploadRow[],
    turn: number,
    note: string | null,
  ): void {
    void this.pump(session, text, attachments, turn, note).catch(() => {
    });
    this.touchSafe();
  }

  private restoreQueue(row: QueuedRow): void {
    for (const { seq, at, note, peer } of row.entries) {
      const event = seq > 0 ? this.log.read(seq - 1, 1, MAX_LOOKBACK_BYTES).find((stored) => stored.seq === seq)?.event : undefined;
      if (event?.type !== "prompt") continue;
      const files = (event.attachments ?? []).flatMap((file) => {
        const found = this.uploads?.resolve(this.id, [file.uploadId]);
        return found?.ok === true ? found.rows : [];
      });
      this.queueSeq += 1;
      this.acceptOrder += 1;
      this.queuedPrompts.push({
        id: `q_${this.queueSeq}`,
        seq,
        at,
        text: event.text,
        attachments: files,
        note,
        peer,
        order: this.acceptOrder,
      });
    }
    const lost = row.entries.length - this.queuedPrompts.length;
    if (lost > 0) this.safeAppend({ type: "error", message: stoppedBeforeDelivery(lost), data: null });
  }

  settleRestoredQueue(): void {
    if (this.queuedPrompts.length === 0 || autoResumable(this.exitRecord, this.agentSessionId, "boot")) return;
    this.dropQueuedUndelivered();
    this.touchSafe();
  }

  get waitingMessages(): number {
    return this.queuedPrompts.length;
  }

  get hasMessageUnderWay(): boolean {
    return this.sendsUnderWay.size > 0 || this.midTurnAccepted > 0;
  }

  async sendOnce<T>(key: string, send: () => Promise<T>): Promise<{ sent: T } | { answered: Record<string, unknown> }> {
    for (;;) {
      const before = this.answeredSends.find((one) => one.key === key);
      if (before !== undefined) return { answered: before.answer };
      const ahead = this.sendsUnderWay.get(key);
      if (ahead === undefined) break;
      await ahead.catch(() => undefined);
    }
    const mine = send();
    this.sendsUnderWay.set(key, mine);
    try {
      return { sent: await mine };
    } finally {
      this.sendsUnderWay.delete(key);
    }
  }

  recordAnsweredSend(key: string, answer: Record<string, unknown>): void {
    this.answeredSends = [...this.answeredSends, { key, answer }].slice(-MAX_ANSWERED_SENDS);
    try {
      this.sessionStore?.put(this.persistedRow(this.snapshot()));
    } catch {}
  }

  private dropQueuedUndelivered(): void {
    const dropped = this.queuedPrompts.length;
    if (dropped === 0) return;
    this.queuedPrompts = [];
    this.safeAppend({ type: "error", message: stoppedBeforeDelivery(dropped), data: null });
  }

  private deliverQueued(): void {
    if (this.queuedPrompts.length === 0) return;
    if (this.terminal || this.stopRequested) return;
    if (this.clearing || this.restarting) return;
    if (this.turn !== null) return;
    const session = this.session;
    if (!session) return;

    const entry = this.queuedPrompts.shift();
    if (entry === undefined) return;
    let text = entry.text;
    const seqs = [entry.seq];
    while (entry.peer && this.queuedPrompts[0]?.peer === true) {
      const next = this.queuedPrompts.shift()!;
      text += `\n\n${next.text}`;
      seqs.push(next.seq);
    }
    const delivered = seqs.filter((seq) => seq > 0);
    if (delivered.length > 0) this.safeAppend({ type: "prompt_delivered", seqs: delivered });
    const turn = this.armTurn();
    this.runTurn(session, text, entry.attachments, turn, entry.note);
  }

  async cancelTurn(): Promise<CancelResult> {
    if (this.terminal) return { kind: "terminal", status: this.status, exit: this.exitRecord };
    if (this.stopRequested) return { kind: "terminal", status: this.status, exit: null };
    const session = this.session;
    if (!session) return { kind: "not_ready", status: this.status };
    if (this.clearing || this.restarting) return { kind: "busy", status: this.status };
    const turn = this.turn;
    if (turn === null) return await this.cancelWithoutTurn(session);

    this.cancelRequestedAt = Date.now();
    this.touchSafe();
    this.watchCancel(turn);

    try {
      await session.cancelTurn();
    } catch {} finally {
      if (this.turn === turn) this.sweepPending("turn_cancelled");
      this.touchSafe();
    }

    const settled = await session.awaitTurnEnd();
    return { kind: "cancelled", turn, settled };
  }

  private watchCancel(turn: number): void {
    const ms = this.wedgedCancelMs();
    if (ms <= 0 || this.cancelWatch !== null) return;
    this.cancelWatch = setTimeout(() => {
      this.cancelWatch = null;
      if (this.turn === turn && this.cancelRequestedAt !== null) this.replaceWedgedAgent(ms);
    }, ms);
    this.cancelWatch.unref?.();
  }

  private disarmCancelWatch(): void {
    if (this.cancelWatch === null) return;
    clearTimeout(this.cancelWatch);
    this.cancelWatch = null;
  }

  private replaceWedgedAgent(ms: number): void {
    const session = this.session;
    if (session === null || this.terminal || this.stopRequested || this.restarting) return;
    if (this.hasLiveBackgroundWork) return;
    if (!session.abandonTurn("cancelled")) return;
    this.warn?.(`${this.id}: the agent kept a cancelled turn open for ${ms} ms; replacing it`);
    void this.restartAgent().catch(() => undefined);
  }

  private async cancelWithoutTurn(session: Session): Promise<CancelResult> {
    const working = this.unpromptedSinceState !== null;
    if (!working && this.awaitingCount === 0) return { kind: "no_turn", status: this.status };

    if (working) {
      this.cancelRequestedAt = Date.now();
      this.watchUnpromptedCancel(session);
    }
    this.touchSafe();

    try {
      await session.cancelTurn();
    } catch {} finally {
      if (this.turn === null) this.sweepPending("turn_cancelled");
      this.touchSafe();
    }

    const settled = working ? await session.awaitUnpromptedEnd() : true;
    return { kind: "cancelled", turn: null, settled };
  }

  private watchUnpromptedCancel(session: Session): void {
    const ms = this.wedgedCancelMs();
    if (ms <= 0 || this.unpromptedCancelWatch !== null) return;
    this.unpromptedCancelWatch = setTimeout(() => {
      this.unpromptedCancelWatch = null;
      if (this.session !== session || this.turn !== null || this.cancelRequestedAt === null) return;
      this.warn?.(`${this.id}: the agent never marked the end of work it was asked to stop ${ms} ms ago; reading it as ended`);
      session.endUnprompted();
    }, ms);
    this.unpromptedCancelWatch.unref?.();
  }

  private disarmUnpromptedCancelWatch(): void {
    if (this.unpromptedCancelWatch === null) return;
    clearTimeout(this.unpromptedCancelWatch);
    this.unpromptedCancelWatch = null;
  }

  async stopBackgroundTask(asyncTaskId: string): Promise<StopTaskResult> {
    if (this.terminal) return { kind: "terminal", status: this.status, exit: this.exitRecord };
    const session = this.session;
    if (session === null || this.stopRequested) return { kind: "not_ready", status: this.status };
    if (!this.backgroundTasksState.some((task) => task.id === asyncTaskId)) {
      return { kind: "no_task" };
    }
    try {
      return { kind: "answered", stopped: await session.stopAsyncTask(asyncTaskId) };
    } catch (error) {
      return { kind: "failed", detail: describeError(error) };
    }
  }

  private async pump(
    session: Session,
    text: string,
    attachments: readonly UploadRow[],
    turn: number,
    note: string | null,
  ): Promise<void> {
    let failed = false;
    try {
      const extra = [...(await this.attachmentBlocks(session, attachments)), ...noteBlocks(note)];
      if (this.turn === turn && this.cancelRequestedAt !== null) {
        this.record({ type: "turn_end", stopReason: "cancelled", usage: null });
        return;
      }
      let errored = false;
      for await (const event of session.prompt(text, extra)) {
        errored = event.type === "error" && !isSessionClosed(event);
        try {
          this.record(event);
        } catch {}
      }
      if (errored && !this.stopRequested) {
        this.record({ type: "turn_end", stopReason: "agent_error", usage: null });
      }
    } catch (error) {
      failed = true;
      try {
        this.record({
          type: "error",
          message: describeError(error),
          data: null,
        });
      } catch {}
    } finally {
      if (this.turn === turn) {
        this.turn = null;
        this.turnStartedAt = null;
        this.cancelRequestedAt = null;
        this.disarmCancelWatch();
        const live = this.session;
        if (live !== null && this.queuedPrompts.length === 0) this.startIdleDrain(live);
      }
      if (failed) this.onAgentUnusable();
      this.touchSafe();
      this.deliverQueued();
    }
  }

  private record(event: SessionEvent): void {
    this.lastEventAt = this.lastAgentEventAt = Date.now();
    if (this.stopRequested && event.type === "error") return;
    if (event.type === "text") this.log.appendText(event);
    else this.log.append(event);
    if (isAuthFailure(event)) this.onAgentUnusable();
  }

  private onAgentUnusable(): void {
    if (this.terminal || this.stopRequested) return;
    if (this.restarting) return;
    if (!this.authRestartArmed) return;
    this.authRestartArmed = false;
    void this.restartAgent().catch(() => undefined);
  }

  private readonly resolvePermission = (
    request: PendingPermission,
    signal: AbortSignal,
  ): Promise<acp.RequestPermissionResponse> => {
    const refusal = this.refusalReason();
    if (refusal) return Promise.resolve(this.recordRefusal(request, refusal));

    const permissionId = this.mintPermissionId();
    const info: PendingPermissionSnapshot = {
      permissionId,
      toolCallId: request.toolCallId,
      title: request.title,
      options: request.options,
      raisedAt: Date.now(),
      rawInput: clampBlob(request.rawInput, MAX_PERMISSION_BLOB_BYTES),
      content: clampBlob(request.content, MAX_PERMISSION_BLOB_BYTES),
      outOfTurn: this.turn === null,
    };

    let resolve!: (response: acp.RequestPermissionResponse) => void;
    const parked = new Promise<acp.RequestPermissionResponse>((capture) => {
      resolve = capture;
    });

    this.pending.set(permissionId, { info, resolve });
    this.safeAppend({
      type: "permission_request",
      permissionId,
      toolCallId: request.toolCallId,
      title: request.title,
      options: request.options,
      decision: null,
    });

    if (signal.aborted) {
      this.settle(permissionId, CANCELLED, "agent_withdrew");
    } else {
      signal.addEventListener(
        "abort",
        () => this.settle(permissionId, CANCELLED, "agent_withdrew"),
        { once: true },
      );
    }

    this.touchSafe();
    return parked;
  };

  private refusalReason(): AnswerResolvedBy | null {
    if (this.terminal || this.stopRequested) return "session_stopped";
    return null;
  }

  private recordRefusal(
    request: PendingPermission,
    by: AnswerResolvedBy,
  ): acp.RequestPermissionResponse {
    const permissionId = this.mintPermissionId();
    this.safeAppend({
      type: "permission_request",
      permissionId,
      toolCallId: request.toolCallId,
      title: request.title,
      options: request.options,
      decision: null,
    });
    this.resolved.set(permissionId, { outcome: "cancelled", optionId: null, at: Date.now(), by });
    this.safeAppend({
      type: "permission_resolved",
      permissionId,
      toolCallId: request.toolCallId,
      title: request.title,
      outcome: "cancelled",
      optionId: null,
      by,
    });
    return CANCELLED;
  }

  answerPermission(permissionId: string, answer: PermissionAnswer): PermissionResult {
    const record = this.pending.get(permissionId);
    if (!record) {
      const prior = this.resolved.get(permissionId);
      if (prior) return { kind: "already_answered", permissionId, ...prior };
      return this.looksLikeOurs("perm", permissionId)
        ? { kind: "expired", permissionId }
        : { kind: "not_found" };
    }

    const pick = chooseOption(answer, record.info.options);
    if (pick.kind !== "ok") return { kind: pick.kind, options: [...record.info.options] };

    const settled = this.settle(permissionId, pick.response, "client");
    if (!settled) return { kind: "not_found" };
    return {
      kind: "ok",
      permissionId,
      outcome: settled.outcome,
      optionId: settled.optionId,
      seq: settled.seq,
      delivered: this.session !== null && !this.terminal ? "sent" : "agent_gone",
    };
  }

  private settle(
    permissionId: string,
    response: acp.RequestPermissionResponse,
    by: AnswerResolvedBy,
  ): { outcome: "selected" | "cancelled"; optionId: string | null; seq: number | null } | null {
    const record = this.pending.get(permissionId);
    if (!record) return null;
    this.pending.delete(permissionId);

    const outcome = response.outcome.outcome === "selected" ? "selected" : "cancelled";
    const optionId = response.outcome.outcome === "selected" ? response.outcome.optionId : null;
    this.resolved.set(permissionId, { outcome, optionId, at: Date.now(), by });

    try {
      record.resolve(response);
    } catch {}

    let seq: number | null = null;
    try {
      seq = this.log.append({
        type: "permission_resolved",
        permissionId,
        toolCallId: record.info.toolCallId,
        title: record.info.title,
        outcome,
        optionId,
        by,
      }).seq;
    } catch {}
    this.touchSafe();
    return { outcome, optionId, seq };
  }

  private sweepPending(by: AnswerResolvedBy, keepPosed = false): void {
    for (const permissionId of [...this.pending.keys()]) {
      this.settle(permissionId, CANCELLED, by);
    }
    for (const [elicitationId, record] of [...this.pendingElicitations]) {
      if (keepPosed && record.posed !== undefined) continue;
      this.settleElicitation(elicitationId, ELICITATION_CANCELLED, by);
    }
  }

  private readonly resolveElicitation = (
    request: PendingElicitation,
    signal: AbortSignal,
  ): Promise<acp.CreateElicitationResponse> => {
    const refusal = this.refusalReason();
    if (refusal) return Promise.resolve(this.recordElicitationRefusal(request, refusal));

    const elicitationId = this.mintElicitationId();
    const info: PendingElicitationSnapshot = {
      elicitationId,
      toolCallId: request.toolCallId,
      message: request.message,
      fieldCount: request.form.fields.length,
      raisedAt: Date.now(),
    };

    let resolve!: (response: acp.CreateElicitationResponse) => void;
    const parked = new Promise<acp.CreateElicitationResponse>((capture) => {
      resolve = capture;
    });

    this.pendingElicitations.set(elicitationId, { info, form: request.form, resolve });
    this.safeAppend({
      type: "elicitation_request",
      elicitationId,
      toolCallId: request.toolCallId,
      message: request.message,
    });

    if (signal.aborted) {
      this.settleElicitation(elicitationId, ELICITATION_CANCELLED, "agent_withdrew");
    } else {
      signal.addEventListener(
        "abort",
        () => this.settleElicitation(elicitationId, ELICITATION_CANCELLED, "agent_withdrew"),
        { once: true },
      );
    }

    this.touchSafe();
    return parked;
  };

  private recordElicitationRefusal(
    request: PendingElicitation,
    by: AnswerResolvedBy,
  ): acp.CreateElicitationResponse {
    const elicitationId = this.mintElicitationId();
    this.safeAppend({
      type: "elicitation_request",
      elicitationId,
      toolCallId: request.toolCallId,
      message: request.message,
    });
    this.resolvedElicitations.set(elicitationId, { action: "cancel", at: Date.now(), by });
    this.safeAppend({
      type: "elicitation_resolved",
      elicitationId,
      toolCallId: request.toolCallId,
      message: request.message,
      action: "cancel",
      answers: null,
      by,
    });
    return ELICITATION_CANCELLED;
  }

  private get asksPeople(): boolean {
    return this.elicitationAllowed() && (!this.teamRun || this.agent === "cursor");
  }

  get takesPosedQuestions(): boolean {
    return !this.teamBuilder && QUESTION_TOOL_HARNESSES.includes(this.agent) && this.asksPeople;
  }

  get sendsFiles(): boolean {
    return !this.teamBuilder && this.uploads !== null;
  }

  async sendFile(args: Record<string, unknown>, signal: AbortSignal | null = null): Promise<SendFileResult> {
    const uploads = this.uploads;
    if (uploads === null) return { ok: false, message: "sending files is not available on this machine" };
    if (this.terminal || this.stopRequested) return { ok: false, message: "this session is not running" };
    const source = sendFileSource(args, this.cwd);
    if (typeof source === "string") return { ok: false, message: source };
    const asked = String(args["path"]);
    const toolCallId = this.session?.claimSentFileCall(asked) ?? null;
    const kept = await uploads.keepAgentFile(this.id, source.path, {
      signal,
      kept: (row) => {
        if (this.terminal || this.stopRequested) return false;
        this.safeAppend({ type: "file_sent", file: sentRef(row), toolCallId });
        return true;
      },
    });
    if (kept.kind !== "ok") return { ok: false, message: sendFileRefusal(kept, source.path) };
    this.touchSafe();
    return { ok: true, file: sentRef(kept.row), path: source.path };
  }

  proposeTasks(proposals: readonly TaskProposal[]): boolean {
    if (this.terminal || this.stopRequested) return false;
    const appended = this.safeAppend({ type: "tasks_proposed", proposals: [...proposals] });
    this.touchSafe();
    return appended !== null;
  }

  proposeBoard(event: Omit<BoardProposedEvent, "type">): boolean {
    if (this.terminal || this.stopRequested) return false;
    const appended = this.safeAppend({ type: "board_proposed", ...event });
    this.touchSafe();
    return appended !== null;
  }

  boardApplied(event: Omit<BoardAppliedEvent, "type">): void {
    this.safeAppend({ type: "board_applied", ...event });
    this.touchSafe();
  }

  poseQuestion(
    posed: PosedQuestion,
    waitMs: number,
    signal: AbortSignal | null = null,
    named: string | null = null,
  ): Promise<PoseResult> {
    if (!this.takesPosedQuestions) return refusedPose("questions to the user are switched off on this machine");
    if (this.terminal || this.stopRequested) return refusedPose("this session is not running");
    if (this.openQuestionRow() !== null) return refusedPose("your previous question is still waiting for an answer");
    const built = posedForm(posed);
    if (typeof built === "string") return refusedPose(built);
    const elicitationId = this.mintElicitationId();
    const toolCallId = this.session?.claimPosedCall(named) ?? null;
    this.openPosed(elicitationId, toolCallId, posed, built, Date.now());
    this.safeAppend({ type: "elicitation_request", elicitationId, toolCallId, message: built.message });
    this.touchSafe();
    return new Promise((resolve) => {
      const finish = (answer: string | null): void => {
        if (this.posedWaiter?.elicitationId !== elicitationId) return;
        this.posedWaiter = null;
        clearTimeout(timer);
        signal?.removeEventListener("abort", detach);
        resolve({ ok: true, answer });
      };
      const detach = (): void => finish(null);
      const timer = setTimeout(detach, waitMs);
      timer.unref();
      signal?.addEventListener("abort", detach, { once: true });
      this.posedWaiter = { elicitationId, settle: finish };
      if (signal?.aborted === true) detach();
    });
  }

  private restorePosed(row: OpenQuestionRow): void {
    const posed = parseAskArguments({ title: row.title ?? undefined, questions: row.questions });
    if (typeof posed === "string") return;
    const built = posedForm(posed);
    if (typeof built === "string") return;
    this.openPosed(row.elicitationId, row.toolCallId ?? null, posed, built, row.raisedAt);
  }

  private openPosed(
    elicitationId: string,
    toolCallId: string | null,
    posed: PosedQuestion,
    built: { form: ElicitationForm; message: string },
    raisedAt: number,
  ): void {
    this.pendingElicitations.set(elicitationId, {
      info: { elicitationId, toolCallId, message: built.message, fieldCount: built.form.fields.length, raisedAt },
      form: built.form,
      posed,
      resolve: (response, from) => this.sendPosedAnswer(elicitationId, posed, response, from),
    });
  }

  private sendPosedAnswer(
    elicitationId: string,
    posed: PosedQuestion,
    response: acp.CreateElicitationResponse,
    from: "plugin" | null,
  ): void {
    const waiter = this.posedWaiter;
    if (waiter !== null && waiter.elicitationId === elicitationId) {
      waiter.settle(answerResult(posed, response));
      return;
    }
    const text = answerText(posed, response);
    if (text === null || this.deliverAnswer === null) return;
    void this.deliverAnswer(this, text, elicitationId, from).catch((error: unknown) =>
      this.noteAnswerUndelivered(describeError(error)),
    );
  }

  noteAnswerUndelivered(why: string): void {
    this.safeAppend({
      type: "error",
      message: `your answer to the agent's question was not delivered (${why}); send it as a message`,
      data: null,
    });
    this.touchSafe();
  }

  private openQuestionRow(): OpenQuestionRow | null {
    for (const record of this.pendingElicitations.values()) {
      if (record.posed === undefined) continue;
      return {
        elicitationId: record.info.elicitationId,
        ...(record.info.toolCallId === null ? {} : { toolCallId: record.info.toolCallId }),
        title: record.posed.title,
        questions: record.posed.questions,
        raisedAt: record.info.raisedAt,
      };
    }
    return null;
  }

  elicitationForm(elicitationId: string): ElicitationForm | null {
    return this.pendingElicitations.get(elicitationId)?.form ?? null;
  }

  answerElicitation(elicitationId: string, answer: ElicitationAnswerBody, from: "plugin" | null = null): ElicitationResult {
    const record = this.pendingElicitations.get(elicitationId);
    if (!record) {
      const prior = this.resolvedElicitations.get(elicitationId);
      if (prior) return { kind: "already_answered", elicitationId, ...prior };
      return this.looksLikeOurs("elic", elicitationId)
        ? { kind: "expired", elicitationId }
        : { kind: "not_found" };
    }

    let response: acp.CreateElicitationResponse;
    let answers: ElicitationAnswer[] | null = null;
    if ("content" in answer) {
      const problems = validateElicitationContent(record.form, answer.content);
      if (problems.length > 0) {
        return { kind: "invalid_content", problems, fields: [...record.form.fields] };
      }
      response = { action: "accept", content: answer.content };
      answers = renderAnswers(record.form, answer.content);
    } else if ("decline" in answer) {
      response = { action: "decline" };
    } else {
      response = ELICITATION_CANCELLED;
    }

    const settled = this.settleElicitation(elicitationId, response, "client", answers, from);
    if (!settled) return { kind: "not_found" };
    return {
      kind: "ok",
      elicitationId,
      action: settled.action,
      seq: settled.seq,
      delivered: record.posed !== undefined || (this.session !== null && !this.terminal) ? "sent" : "agent_gone",
    };
  }

  private settleElicitation(
    elicitationId: string,
    response: acp.CreateElicitationResponse,
    by: AnswerResolvedBy,
    answers: ElicitationAnswer[] | null = null,
    from: "plugin" | null = null,
  ): { action: "accept" | "decline" | "cancel"; seq: number | null } | null {
    const record = this.pendingElicitations.get(elicitationId);
    if (!record) return null;
    this.pendingElicitations.delete(elicitationId);

    const action =
      response.action === "accept" ? "accept" : response.action === "decline" ? "decline" : "cancel";
    this.resolvedElicitations.set(elicitationId, { action, at: Date.now(), by });

    try {
      record.resolve(response, from);
    } catch {}

    let seq: number | null = null;
    try {
      seq = this.log.append({
        type: "elicitation_resolved",
        elicitationId,
        toolCallId: record.info.toolCallId,
        message: record.info.message,
        action,
        answers:
          action === "accept" && answers !== null
            ? answers.map((entry) => ({
                ...entry,
                value: clip(entry.value, MAX_ELICITATION_ANSWER_CHARS),
              }))
            : null,
        by,
      }).seq;
    } catch {}
    this.touchSafe();
    return { action, seq };
  }

  private mintPermissionId(): string {
    this.askSeq += 1;
    return `perm-${this.askSeq}-${this.askSalt}`;
  }

  private mintElicitationId(): string {
    this.askSeq += 1;
    return `elic-${this.askSeq}-${this.askSalt}`;
  }

  private looksLikeOurs(prefix: "perm" | "elic", id: string): boolean {
    const match = new RegExp(`^${prefix}-(\\d+)-([0-9a-f]{3})$`).exec(id);
    if (!match) return false;
    return match[2] === this.askSalt && Number(match[1]) <= this.askSeq;
  }

  recordRun(event: CommandRunEvent | CommandExitEvent): StoredEvent | null {
    if (event.type === "command_run") this.liveRuns.add(event.runId);
    else this.liveRuns.delete(event.runId);
    return this.safeAppend(event);
  }

  get hasLiveRun(): boolean {
    return this.liveRuns.size > 0;
  }

  reportRun(runId: string, text: string): void {
    if (this.deliverRunOutput === null) return;
    this.liveRuns.add(runId);
    void this.deliverRunOutput(this, text, runId)
      .catch((error: unknown) => this.noteRunOutputUndelivered(describeError(error)))
      .finally(() => this.liveRuns.delete(runId));
  }

  noteRunOutputUndelivered(why: string): void {
    this.safeAppend({
      type: "error",
      message: `a command's output was not sent to the agent (${why}); its card still shows it`,
      data: null,
    });
    this.touchSafe();
  }

  private safeAppend(event: SessionEvent): StoredEvent | null {
    try {
      this.lastEventAt = Date.now();
      return this.log.append(event);
    } catch {
      return null;
    }
  }

  private touchSafe(): void {
    let snapshot: SessionSnapshot;
    try {
      snapshot = this.snapshot();
    } catch {
      return;
    }

    try {
      this.sessionStore?.put(this.persistedRow(snapshot));
    } catch {}

    for (const watcher of [...this.watchers]) {
      try {
        watcher(snapshot);
      } catch {
        this.watchers.delete(watcher);
      }
    }
  }

  private persistedRow(snapshot: SessionSnapshot): PersistedSession {
    return {
      id: this.id,
      agent: this.agent,
      customAgent: this.customAgent,
      createdAt: this.createdAt,
      workspace: this.workspace,
      agentSessionId: snapshot.agentSessionId,
      agentHandle: snapshot.agentHandle,
      status: snapshot.status,
      exit: snapshot.exit,
      turnCounter: this.turnCounter,
      lastEventAt: this.lastEventAt,
      askSeq: this.askSeq,
      askSalt: this.askSalt,
      resumeGaveUp:
        this.resumeGivenUp !== null && resumeGiveUpPersists(this.resumeGivenUp)
          ? this.resumeGivenUp
          : null,
      lastSeq: snapshot.lastSeq,
      dropped: snapshot.dropped,
      totals: this.totals,
      title: snapshot.title,
      nickname: snapshot.nickname,
      pinned: snapshot.pinned,
      rank: snapshot.rank,
      peerMessagesOff: !snapshot.peerMessages,
      ultracode: this.ultracodeChoice,
      agentState:
        snapshot.exit !== null &&
        revivableByPrompt(snapshot.exit.reason, snapshot.agentSessionId)
          ? reduceAgentState(this.agentConfigState, this.agentCommandsState, this.backgroundTasksState)
          : null,
      openQuestion: this.openQuestionRow(),
      purpose: this.purposeValue,
      teamRun: this.teamRun,
      teamChat: this.teamChat,
      teamDoc: this.teamDoc,
      teamBuilder: this.teamBuilder,
      queued:
        this.queuedPrompts.length === 0
          ? null
          : { turn: this.turnCounter, entries: this.queuedPrompts.map(({ seq, at, note, peer }) => ({ seq, at, note, peer })) },
      answeredSends: this.answeredSends,
    };
  }
}

function refusedPose(message: string): Promise<PoseResult> {
  return Promise.resolve({ ok: false, message });
}

function posedForm(posed: PosedQuestion): { form: ElicitationForm; message: string } | string {
  if (posed.questions.some((one) => one.prompt.length > MAX_ELICITATION_MESSAGE_CHARS)) {
    return `a question may be at most ${MAX_ELICITATION_MESSAGE_CHARS} characters`;
  }
  const request = questionElicitation({ toolCallId: ASK_TOOL_NAME, ...posed }, "");
  try {
    return { form: toElicitationForm(request.requestedSchema), message: clipElicitationMessage(request.message) };
  } catch (error) {
    if (error instanceof ElicitationRefusedError) return error.message;
    throw error;
  }
}

export interface CreateSessionOptions {
  agent: AgentId;
  customAgent?: string | null;
  cwd: string;
  worktree?: WorktreePolicy;
  branch?: string | null;
  from?: string | null;
  origin?: string | null;
  worktreeRoot?: string;
  scratch?: boolean;
  scratchBase?: string;
  nickname?: string | null;
  purpose?: SessionPurpose | null;
  teamRun?: boolean;
  teamChat?: boolean;
  teamDoc?: boolean;
  teamChannel?: boolean;
  teamImport?: boolean;
  teamBuilder?: boolean;
  runSettings?: TeamRunSettings | null;
  runAuthor?: TeamClaimedRun["author"] | null;
  runGithub?: { env: Record<string, string>; mask: Mask } | null;
  runServers?: RunServers | null;
}

export type WorktreePolicy = "auto" | "require" | "never";

export interface WorkspacePolicy {
  worktreeRoot: string;
  branchPrefix: string;
  defaultMode: WorktreePolicy;
}

const DEFAULT_WORKSPACE_POLICY: WorkspacePolicy = {
  worktreeRoot: resolveWorktreeRoot(undefined),
  branchPrefix: DEFAULT_BRANCH_PREFIX,
  defaultMode: "auto",
};

export interface RestoreOptions {
  reapOrphans?: boolean;
}

export interface RestoreReport {
  restored: number;
  interrupted: number;
  reaped: number;
}

export interface AutoResumeOptions {
  enabled?: boolean;
  concurrency?: number;
  maxAttempts?: number;
  timeoutMs?: number;
  random?: () => number;
  delay?: (ms: number) => Promise<void>;
  onOutcome?: (outcome: AutoResumeOutcome) => void;
}

export type AutoResumeResult =
  | "resumed"
  | "skipped"
  | "workspace_missing"
  | "workspace_unresponsive"
  | "unsupported"
  | "forgotten"
  | "failed"
  | "attempts_exhausted"
  | "agent_missing";

export interface AutoResumeOutcome {
  sessionId: string;
  result: AutoResumeResult;
  attempt: number;
  detail: string | null;
}

export interface AutoResumeReport {
  considered: number;
  resumed: number;
  skipped: number;
  failed: number;
  deferred: number;
}

export type SessionObserver = (
  managed: ManagedSession,
  arrival: "created" | "restored",
  origin: string | null,
) => void;

export class SessionRegistry {
  private readonly sessions = new Map<string, ManagedSession>();
  private readonly reservedNicknames = new Set<string>();
  private peerMcpServersBy: PeerMcpServers | null = null;
  private peerMessagesOffBy: ((sessionId: string) => void) | null = null;
  private readonly observers = new Set<SessionObserver>();
  private shuttingDown = false;
  private autoResumeAllowed = true;
  private elicitationAllowed = true;

  private resolveCustomAgentBy: (
    id: string,
  ) => { harness: AgentId; system: SystemId; model: string } | null = () => null;

  private ultracodeByDefault = false;

  private machine: MachineCatalogue = BUILTIN_CATALOGUE;

  setMachineCatalogue(machine: MachineCatalogue): void {
    this.machine = machine;
  }

  get machineCatalogue(): MachineCatalogue {
    return this.machine;
  }

  private maxLiveSessions = MAX_LIVE_SESSIONS;
  private idleParkMs = IDLE_PARK_MS;
  private turnSilenceMs = TURN_SILENCE_MS;
  private wedgedCancelMs = WEDGED_CANCEL_MS;
  private ceilingParkFloorMs = CEILING_PARK_FLOOR_MS;
  private storedIdleParkMs: number | null = null;
  private settingsStore: MachineSettingsPort | null = null;
  private storedRunCommands: boolean | null = null;
  private runCommandsLocked = false;
  private createBurst = SESSION_CREATE_BURST;
  private createRefillMs = SESSION_CREATE_REFILL_MS;
  private createTokens = SESSION_CREATE_BURST;
  private createTokensAt = Date.now();

  constructor(
    private readonly store: EventStore = new MemoryEventStore(),
    private readonly sessionStore: SessionStore | null = null,
    private readonly policy: WorkspacePolicy = DEFAULT_WORKSPACE_POLICY,
    private readonly runtime: SessionRuntime = new LocalRuntime(),
    private readonly uploads: UploadsPort | null = null,
    private readonly onWarning: ((detail: string) => void) | undefined = undefined,
  ) {}

  setCustomAgents(
    resolve: (id: string) => { harness: AgentId; system: SystemId; model: string } | null,
  ): void {
    this.resolveCustomAgentBy = resolve;
  }

  watchSessions(observer: SessionObserver): () => void {
    this.observers.add(observer);
    return () => {
      this.observers.delete(observer);
    };
  }

  private announce(managed: ManagedSession, arrival: "created" | "restored", origin: string | null): void {
    for (const observer of this.observers) {
      try {
        observer(managed, arrival, origin);
      } catch (error) {
        this.onWarning?.(`session observer threw: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  get workspacePolicy(): WorkspacePolicy {
    return this.policy;
  }

  get sessionRuntime(): SessionRuntime {
    return this.runtime;
  }

  get isShuttingDown(): boolean {
    return this.shuttingDown;
  }

  get autoResumeEnabled(): boolean {
    return this.autoResumeAllowed;
  }

  setAutoResume(enabled: boolean): void {
    this.autoResumeAllowed = enabled;
  }

  get elicitationEnabled(): boolean {
    return this.elicitationAllowed;
  }

  setElicitation(enabled: boolean): void {
    this.elicitationAllowed = enabled;
  }

  get ultracodeDefault(): boolean {
    return this.ultracodeByDefault;
  }

  setUltracode(enabled: boolean): void {
    this.ultracodeByDefault = enabled;
  }

  setSessionLimits(limits: {
    live?: number;
    burst?: number;
    refillMs?: number;
    idleParkMs?: number;
    ceilingFloorMs?: number;
    turnSilenceMs?: number;
    wedgedCancelMs?: number;
  }): void {
    if (limits.live !== undefined) this.maxLiveSessions = Math.max(1, limits.live);
    if (limits.idleParkMs !== undefined) this.idleParkMs = Math.max(0, limits.idleParkMs);
    if (limits.ceilingFloorMs !== undefined) this.ceilingParkFloorMs = Math.max(0, limits.ceilingFloorMs);
    if (limits.turnSilenceMs !== undefined) this.turnSilenceMs = Math.max(0, limits.turnSilenceMs);
    if (limits.wedgedCancelMs !== undefined) this.wedgedCancelMs = Math.max(0, limits.wedgedCancelMs);
    if (limits.burst !== undefined) {
      const previous = this.createBurst;
      this.createBurst = Math.max(1, limits.burst);
      this.createTokens = Math.min(this.createTokens + Math.max(0, this.createBurst - previous), this.createBurst);
    }
    if (limits.refillMs !== undefined) this.createRefillMs = Math.max(1, limits.refillMs);
  }

  get liveSessionCount(): number {
    let live = 0;
    for (const session of this.sessions.values()) if (!session.terminal) live += 1;
    return live;
  }

  get idleParkEnabled(): boolean {
    return this.effectiveIdleParkMs > 0;
  }

  get turnSilenceEnabled(): boolean {
    return this.turnSilenceMs > 0;
  }

  abandonWedgedTurns(now = Date.now(), awakeSince: number | null = null): string[] {
    if (this.turnSilenceMs <= 0 || this.shuttingDown) return [];
    const abandoned: string[] = [];
    for (const session of this.sessions.values()) {
      if (session.unpromptedGoneQuiet(now, this.turnSilenceMs, awakeSince)) session.endUnprompted();
      if (!session.wedged(now, this.turnSilenceMs, awakeSince)) continue;
      if (session.abandonTurn()) abandoned.push(session.id);
    }
    return abandoned;
  }

  private get effectiveIdleParkMs(): number {
    return this.storedIdleParkMs ?? this.idleParkMs;
  }

  setMachineSettingsStore(store: MachineSettingsPort | null): void {
    this.settingsStore = store;
    this.applyMachineSettings();
  }

  applyMachineSettings(): void {
    const raw = this.settingsStore?.read("idleReleaseMinutes") ?? null;
    const minutes = raw === null ? Number.NaN : Number.parseInt(raw, 10);
    this.storedIdleParkMs =
      Number.isInteger(minutes) && minutes >= 0 && minutes <= MAX_IDLE_RELEASE_MINUTES
        ? minutes * 60_000
        : null;
    const runs = this.settingsStore?.read("runCommands") ?? null;
    this.storedRunCommands = runs === "true" ? true : runs === "false" ? false : null;
  }

  setRunCommandsLocked(locked: boolean): void {
    this.runCommandsLocked = locked;
  }

  get runCommandsState(): RunCommandsState {
    if (this.runCommandsLocked) return "locked_off";
    return this.storedRunCommands === false ? "off" : "on";
  }

  machineSettings(): MachineSettingsView {
    return {
      idleReleaseMinutes: Math.round(this.effectiveIdleParkMs / 60_000),
      runCommands: this.runCommandsState === "on",
      runCommandsLocked: this.runCommandsLocked,
    };
  }

  private parkCandidates(now: number, idleMs: number): ManagedSession[] {
    const ready: ManagedSession[] = [];
    for (const session of this.sessions.values()) {
      if (session.parkable(now, idleMs)) ready.push(session);
    }
    return ready.sort(
      (a, b) => (a.lastActivityAt ?? a.createdAt) - (b.lastActivityAt ?? b.createdAt),
    );
  }

  async parkIdleSessions(now = Date.now()): Promise<string[]> {
    if (this.effectiveIdleParkMs <= 0 || this.shuttingDown) return [];
    const parked: string[] = [];
    for (const session of this.parkCandidates(now, this.effectiveIdleParkMs)) {
      if (this.shuttingDown) break;
      if (!session.parkable(now, this.effectiveIdleParkMs)) continue;
      await session.stop("parked");
      parked.push(session.id);
    }
    return parked;
  }

  private async releaseOneSlot(): Promise<boolean> {
    if (this.liveSessionCount < this.maxLiveSessions) return true;
    if (this.effectiveIdleParkMs <= 0) return false;
    const [oldest] = this.parkCandidates(Date.now(), this.ceilingParkFloorMs);
    if (oldest === undefined) return false;
    await oldest.stop("parked");
    return true;
  }

  private canReleaseOneSlot(): boolean {
    if (this.liveSessionCount < this.maxLiveSessions) return true;
    if (this.effectiveIdleParkMs <= 0) return false;
    return this.parkCandidates(Date.now(), this.ceilingParkFloorMs).length > 0;
  }

  private async makeRoomForWake(): Promise<void> {
    if (this.liveSessionCount < this.maxLiveSessions) return;
    if (this.takeCreateSlot(Date.now()) > 0) return;
    await this.releaseOneSlot();
  }

  private takeCreateSlot(now: number): number {
    const elapsed = now - this.createTokensAt;
    const gained = Math.floor(elapsed / this.createRefillMs);
    if (gained > 0) {
      this.createTokens = Math.min(this.createBurst, this.createTokens + gained);
      this.createTokensAt += gained * this.createRefillMs;
    }
    if (this.createTokens <= 0) {
      const wait = this.createRefillMs - (now - this.createTokensAt);
      return Math.max(1, Math.ceil(wait / 1000));
    }
    this.createTokens -= 1;
    return 0;
  }

  private async deliverAnswer(managed: ManagedSession, text: string, answers: string, from: "plugin" | null): Promise<void> {
    await this.deliverMarked(managed, text, { answers }, from, "person", (why) => managed.noteAnswerUndelivered(why));
  }

  private async deliverRunOutput(managed: ManagedSession, text: string, runId: string): Promise<void> {
    await this.deliverMarked(managed, text, { run: runId }, null, "peer", (why) => managed.noteRunOutputUndelivered(why));
  }

  private async deliverMarked(
    managed: ManagedSession,
    text: string,
    marker: PromptMarker,
    from: "plugin" | null,
    waker: Waker,
    undelivered: (why: string) => void,
  ): Promise<void> {
    const ready = await this.readyForMessage(managed, waker);
    if (ready !== "ready") {
      undelivered(ready === "workspace_missing" ? "its folder is gone" : "its folder is not answering");
      return;
    }
    const first = managed.prompt(text, [], from, null, marker);
    const result = first.kind === "turn_in_flight" ? await managed.sendMidTurn(text, [], from, null, marker) : first;
    switch (result.kind) {
      case "accepted":
      case "steered":
      case "queued":
        return;
      case "queue_full":
        undelivered(`${result.limit} messages are already waiting`);
        return;
      case "busy":
        undelivered("the session was being cleared or restarted");
        return;
      case "not_ready":
      case "terminal":
        undelivered("the agent is not running");
        return;
    }
  }

  async readyForMessage(
    managed: ManagedSession,
    waker: Waker,
  ): Promise<"ready" | "workspace_missing" | "workspace_unresponsive"> {
    await managed.whenRestarted();
    await reviveScratch(managed.workspace);
    const present = await probeExists(managed.workspace.root);
    if (present === null) return "workspace_unresponsive";
    if (present === false) return "workspace_missing";
    await this.wakeForPrompt(managed, waker);
    return "ready";
  }

  setPeerMcpServers(provide: PeerMcpServers | null): void {
    this.peerMcpServersBy = provide;
  }

  setPeerMessagesOff(notify: ((sessionId: string) => void) | null): void {
    this.peerMessagesOffBy = notify;
  }

  dropQueuedPeer(): void {
    for (const managed of this.list()) managed.dropQueuedPeer("machine");
  }

  wakesOnPrompt(managed: ManagedSession, waker: Waker): boolean {
    const reason = managed.exit?.reason;
    return (
      !this.shuttingDown &&
      managed.terminal &&
      (waker === "person" || (reason !== undefined && PEER_WAKE_REASONS.includes(reason))) &&
      (this.autoResumeEnabled || reason === "parked") &&
      !managed.resumeSettled &&
      autoResumable(managed.exit, managed.agentSessionId, "prompt")
    );
  }

  async wakeForPrompt(managed: ManagedSession, waker: Waker): Promise<void> {
    if (this.wakesOnPrompt(managed, waker)) {
      try {
        await managed.resume();
      } catch {}
      return;
    }
    await managed.whenResumed();
  }

  private takenNicknames(except: ManagedSession | null = null): Set<string> {
    const taken = new Set(this.reservedNicknames);
    for (const session of this.sessions.values()) if (session !== except) taken.add(session.nickname);
    return taken;
  }

  private reserveNickname(requested: string | null | undefined, purpose: SessionPurpose | null): string {
    const taken = this.takenNicknames();
    let nickname: string;
    if (requested == null) {
      nickname = pickNickname(taken);
    } else {
      const normalized = normalizeNickname(requested);
      if (normalized === null) throw invalidNickname();
      if (normalized === BOARD_AGENT_NICKNAME && purpose !== "board") throw nicknameReserved(normalized);
      if (taken.has(normalized)) throw nicknameTaken(normalized);
      nickname = normalized;
    }
    this.reservedNicknames.add(nickname);
    return nickname;
  }

  setMeta(managed: ManagedSession, change: SessionMetaChange): SessionSnapshot {
    if (change.peerMessages === true && managed.purpose !== null) throw new BoardAgentIsolatedError();
    if (change.nickname === undefined) return managed.setMeta(change);
    const nickname = normalizeNickname(change.nickname);
    if (nickname === null) throw invalidNickname();
    if (managed.purpose === "board" && nickname !== managed.nickname) throw nicknameReserved(managed.nickname);
    if (nickname === BOARD_AGENT_NICKNAME && managed.purpose !== "board") throw nicknameReserved(nickname);
    if (this.takenNicknames(managed).has(nickname)) throw nicknameTaken(nickname);
    return managed.setMeta({ ...change, nickname });
  }

  async retireBoardAgent(managed: ManagedSession): Promise<void> {
    if (managed.purpose !== "board") return;
    managed.setPurpose("board_retired", pickNickname(this.takenNicknames(managed)));
    await managed.stop();
  }

  reinstateBoardAgent(managed: ManagedSession): void {
    if (managed.purpose !== "board_retired" || this.takenNicknames(managed).has(BOARD_AGENT_NICKNAME)) return;
    managed.setPurpose("board", BOARD_AGENT_NICKNAME);
  }

  async create(options: CreateSessionOptions): Promise<ManagedSession> {
    const nickname = this.reserveNickname(options.nickname, options.purpose ?? null);
    try {
      return await this.createReserved(options, nickname);
    } finally {
      this.reservedNicknames.delete(nickname);
    }
  }

  private async createReserved(options: CreateSessionOptions, nickname: string): Promise<ManagedSession> {
    if (!this.canReleaseOneSlot()) {
      throw new SessionLimitError(
        "too_many_sessions",
        0,
        `this machine is limited to ${this.maxLiveSessions} live sessions (REEMOAT_MAX_LIVE_SESSIONS) and every one of them is busy; wait for one to finish, or stop one`,
      );
    }
    const wait = options.teamRun === true ? 0 : this.takeCreateSlot(Date.now());
    if (wait > 0) {
      throw new SessionLimitError(
        "session_rate_limited",
        wait,
        `too many sessions created recently; try again in ${wait}s`,
      );
    }
    if (!(await this.releaseOneSlot())) {
      throw new SessionLimitError(
        "too_many_sessions",
        0,
        `this machine is limited to ${this.maxLiveSessions} live sessions (REEMOAT_MAX_LIVE_SESSIONS) and every one of them is busy; wait for one to finish, or stop one`,
      );
    }

    const cwd = options.scratch === true ? null : await resolveCwd(options.cwd);
    this.runtime.describe(options.agent);

    const availability = await this.runtime.availability();
    const agentState = availability.find((entry) => entry.id === options.agent);
    if (agentState && !agentState.available) {
      throw new AgentUnavailableError(
        agentState.hint ?? `${options.agent} is not available in this runtime`,
      );
    }

    const refusal = agentState?.lastStartRefusal ?? null;
    if (refusal !== null) {
      const preset = options.customAgent == null ? null : this.resolveCustomAgentBy(options.customAgent);
      const nativeHere =
        preset !== null && this.machine.system(preset.system)?.nativeHarness === options.agent;
      if (refusal.routed || options.customAgent == null || nativeHere) {
        throw new Error(refusal.message);
      }
    }

    const id = `s_${randomBytes(4).toString("hex")}`;
    const root = cwd ?? (await makeScratch(id, options.scratchBase));

    const made = await createWorkspace({
      cwd: root,
      sessionId: id,
      policy: cwd === null ? "never" : (options.worktree ?? this.policy.defaultMode),
      worktreeRoot: options.worktreeRoot ?? this.policy.worktreeRoot,
      branchPrefix: this.policy.branchPrefix,
      branchHint: options.branch ?? null,
      from: options.from ?? null,
      runner: this.runtime.git(),
    });
    const workspace = cwd === null ? { ...made.workspace, scratch: true } : made.workspace;
    const warnings = made.warnings;

    const managed = new ManagedSession(id, options.agent, workspace, this.store, {
      nickname,
      purpose: options.purpose ?? null,
      teamRun: options.teamRun === true,
      teamChat: options.teamChat === true,
      teamDoc: options.teamDoc === true,
      teamBuilder: options.teamBuilder === true,
      teamChannel: options.teamChannel === true,
      teamImport: options.teamImport === true,
      customAgent: options.customAgent ?? null,
      resolveCustomAgent: (id) => this.resolveCustomAgentBy(id),
      machineCatalogue: () => this.machine,
      sessionStore: this.sessionStore,
      makeRoomForWake: () => this.makeRoomForWake(),
      runtime: this.runtime,
      uploads: this.uploads,
      elicitationAllowed: () => this.elicitationAllowed,
      ultracodeDefault: () => this.ultracodeByDefault,
      wedgedCancelMs: () => this.wedgedCancelMs,
      onWarning: this.onWarning,
      peerMcpServers: (sessionId, capabilities, launch) => this.peerMcpServersBy?.(sessionId, capabilities, launch) ?? [],
      onPeerMessagesOff: (sessionId) => this.peerMessagesOffBy?.(sessionId),
      deliverAnswer: (managed, text, answers, from) => this.deliverAnswer(managed, text, answers, from),
      deliverRunOutput: (managed, text, runId) => this.deliverRunOutput(managed, text, runId),
    });
    this.sessions.set(id, managed);
    managed.recordWorkspace(warnings);
    this.announce(managed, "created", options.origin ?? null);

    managed.setRunSettings(options.runSettings ?? null);
    managed.setRunAuthor(options.runAuthor ?? null);
    managed.setRunGithub(options.runGithub ?? null);
    managed.setRunServers(options.runServers ?? null);
    try {
      await managed.start();
    } catch (error) {
      managed.setRunSettings(null);
      managed.setRunAuthor(null);
      managed.setRunGithub(null);
      managed.setRunServers(null);
      throw error;
    }
    return managed;
  }

  restore(options: RestoreOptions = {}): RestoreReport {
    if (!this.sessionStore) return { restored: 0, interrupted: 0, reaped: 0 };
    let interrupted = 0;
    let reaped = 0;
    const taken = this.takenNicknames();

    for (const row of [...this.sessionStore.list()].sort((a, b) => a.createdAt - b.createdAt)) {
      if (this.sessions.has(row.id)) continue;
      const purpose = isSessionPurpose(row.purpose) ? row.purpose : null;
      const kept = row.nickname !== null && isNickname(row.nickname) && !taken.has(row.nickname) && (row.nickname !== BOARD_AGENT_NICKNAME || purpose === "board");
      const nickname = kept ? row.nickname! : pickNickname(taken);
      taken.add(nickname);
      const managed = ManagedSession.restore(row, this.store, {
        nickname,
        purpose,
        teamRun: row.teamRun === true,
        teamChat: row.teamChat === true,
        teamDoc: row.teamDoc === true,
        teamBuilder: row.teamBuilder === true,
        sessionStore: this.sessionStore,
        makeRoomForWake: () => this.makeRoomForWake(),
        runtime: this.runtime,
        uploads: this.uploads,
        elicitationAllowed: () => this.elicitationAllowed,
        ultracodeDefault: () => this.ultracodeByDefault,
        wedgedCancelMs: () => this.wedgedCancelMs,
        resolveCustomAgent: (id) => this.resolveCustomAgentBy(id),
        machineCatalogue: () => this.machine,
        onWarning: this.onWarning,
        peerMcpServers: (sessionId, capabilities, launch) => this.peerMcpServersBy?.(sessionId, capabilities, launch) ?? [],
        onPeerMessagesOff: (sessionId) => this.peerMessagesOffBy?.(sessionId),
        deliverAnswer: (managed, text, answers, from) => this.deliverAnswer(managed, text, answers, from),
        deliverRunOutput: (managed, text, runId) => this.deliverRunOutput(managed, text, runId),
      });
      this.sessions.set(row.id, managed);
      this.announce(managed, "restored", null);
      if (row.exit !== null) {
        managed.settleRestoredQueue();
        continue;
      }

      const orphan = this.runtime.reap(row.agentHandle, row.createdAt, options.reapOrphans ?? true);
      if (orphan.killed) reaped += 1;
      managed.markInterrupted(orphan.confirmedDead, orphan.detail);
      managed.settleRestoredQueue();
      interrupted += 1;
    }

    return { restored: this.sessions.size, interrupted, reaped };
  }

  async autoResume(options: AutoResumeOptions = {}): Promise<AutoResumeReport> {
    const previous = this.resumePass ?? Promise.resolve();
    const run = previous.then(
      () => this.autoResumePass(options),
      () => this.autoResumePass(options),
    );
    this.resumePass = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private resumePass: Promise<void> | null = null;

  private async autoResumePass(options: AutoResumeOptions): Promise<AutoResumeReport> {
    const report: AutoResumeReport = { considered: 0, resumed: 0, skipped: 0, failed: 0, deferred: 0 };
    if (!(options.enabled ?? this.autoResumeAllowed)) return report;

    const maxAttempts = options.maxAttempts ?? MAX_RESUME_ATTEMPTS;
    const wait = options.delay ?? delay;
    const random = options.random ?? Math.random;
    const say = options.onOutcome ?? ((): void => {});

    const queue = [...this.sessions.values()]
      .filter(
        (session) =>
          !session.teamRun && !session.resumeSettled && autoResumable(session.exit, session.agentSessionId, "boot"),
      )
      .sort((a, b) => (b.lastActivityAt ?? b.createdAt) - (a.lastActivityAt ?? a.createdAt));
    report.considered = queue.length;

    const unsupported = new Set<AgentId>();
    let next = 0;

    const drive = async (session: ManagedSession): Promise<void> => {
      for (;;) {
        if (this.shuttingDown) return;

        if (unsupported.has(session.agent)) {
          session.abandonResume(
            "unsupported",
            "resume_unsupported",
            `${session.agent} cannot reattach to an earlier conversation`,
          );
          report.skipped += 1;
          say({ sessionId: session.id, result: "unsupported", attempt: 0, detail: null });
          return;
        }

        await reviveScratch(session.workspace);
        const present = await probeExists(session.workspace.root);
        if (present === false) {
          session.abandonResume("workspace_missing", "workspace_missing", `${session.workspace.root} is gone`);
          report.skipped += 1;
          say({ sessionId: session.id, result: "workspace_missing", attempt: 0, detail: null });
          return;
        }

        let failure: { code: string; message: string } | null = null;

        if (present === null) {
          failure = {
            code: "workspace_unresponsive",
            message: `${session.workspace.root} did not answer`,
          };
        } else {
          try {
            await session.resume(options.timeoutMs ?? START_TIMEOUT_MS, true);
            report.resumed += 1;
            say({
              sessionId: session.id,
              result: "resumed",
              attempt: session.resumeAttemptCount + 1,
              detail: null,
            });
            return;
          } catch (error) {
            const described = describeResumeFailure(error);
            if (error instanceof ResumeUnsupportedError) {
              unsupported.add(session.agent);
              session.abandonResume("unsupported", described.code, described.message);
              report.skipped += 1;
              say({ sessionId: session.id, result: "unsupported", attempt: 0, detail: described.message });
              return;
            }
            if (error instanceof SessionForgottenError) {
              session.abandonResume("forgotten", described.code, described.message);
              report.skipped += 1;
              say({ sessionId: session.id, result: "forgotten", attempt: 0, detail: described.message });
              return;
            }
            if (error instanceof AgentUnavailableError && error.installable) {
              session.deferResume(described.code, described.message);
              report.deferred += 1;
              say({ sessionId: session.id, result: "agent_missing", attempt: session.resumeAttemptCount, detail: described.message });
              return;
            }
            failure = described;
          }
        }

        const spent = session.noteResumeFailure(failure.code, failure.message);
        if (spent >= maxAttempts) {
          session.abandonResume("attempts_exhausted", failure.code, failure.message);
          report.failed += 1;
          say({ sessionId: session.id, result: "attempts_exhausted", attempt: spent, detail: failure.message });
          return;
        }
        say({ sessionId: session.id, result: "failed", attempt: spent, detail: failure.message });
        await wait(resumeBackoffMs(spent, random));
      }
    };

    const worker = async (): Promise<void> => {
      for (;;) {
        if (this.shuttingDown) return;
        const session = queue[next++];
        if (session === undefined) return;
        await drive(session);
      }
    };

    const width = Math.max(1, Math.min(options.concurrency ?? RESUME_CONCURRENCY, queue.length));
    await Promise.all(Array.from({ length: width }, () => worker()));
    return report;
  }

  get(id: string): ManagedSession | undefined {
    return this.sessions.get(id);
  }

  async signOutSessions(agent: AgentId): Promise<number> {
    const live = [...this.sessions.values()].filter(
      (session) =>
        session.agent === agent &&
        (!session.terminal || session.exit?.reason === "parked"),
    );
    for (const session of live) {
      await session.stop("agent_signed_out").catch(() => undefined);
    }
    return live.length;
  }

  reloadCredentials(agent: AgentId, revive = true): number {
    const mine = [...this.sessions.values()].filter((session) => session.agent === agent);
    const restarting = mine.filter((session) => session.takesCredentialChange);
    const returning = revive
      ? mine.filter((session) => session.terminal && session.exit?.reason === "agent_signed_out")
      : [];

    void (async () => {
      for (const session of restarting) {
        if (this.shuttingDown) return;
        await session.applyCredentialChange().catch(() => undefined);
      }
      for (const session of returning) {
        if (this.shuttingDown) return;
        if (!(session.terminal && session.exit?.reason === "agent_signed_out")) continue;
        if (session.returnToParked()) continue;
        await session.resume(START_TIMEOUT_MS, true).catch(() => undefined);
      }
    })();
    return restarting.length + returning.length;
  }

  list(): ManagedSession[] {
    return [...this.sessions.values()].sort((a, b) => a.createdAt - b.createdAt);
  }

  recentCwds(limit = 10): string[] {
    const seen: string[] = [];
    for (const session of [...this.sessions.values()].sort((a, b) => b.createdAt - a.createdAt)) {
      if (session.purpose !== null || session.workspace.scratch === true) continue;
      if (!seen.includes(session.requestedCwd)) seen.push(session.requestedCwd);
      if (seen.length >= limit) break;
    }
    return seen;
  }

  async stop(id: string): Promise<boolean> {
    const managed = this.sessions.get(id);
    if (!managed) return false;
    await managed.stop("stopped");
    return true;
  }

  async resume(id: string): Promise<ManagedSession | undefined> {
    const managed = this.sessions.get(id);
    if (!managed) return undefined;
    await managed.resume();
    return managed;
  }

  async shutdown(): Promise<void> {
    this.shuttingDown = true;
    const live = this.list().filter((session) => !session.terminal);
    const handles = live
      .map((session) => session.agentHandle)
      .filter((handle): handle is AgentHandle => handle !== null);

    await Promise.race([
      Promise.all(live.map((session) => session.stop("daemon_shutdown").catch(() => {}))),
      delay(SHUTDOWN_BUDGET_MS),
    ]);

    await Promise.race([
      Promise.all(handles.map((handle) => this.runtime.kill(handle, "SIGKILL").catch(() => {}))),
      delay(SHUTDOWN_SWEEP_MS),
    ]);
  }
}

type OptionPick =
  | { kind: "ok"; response: acp.RequestPermissionResponse }
  | { kind: "invalid_option" }
  | { kind: "no_matching_option" };

function chooseOption(answer: PermissionAnswer, options: PermissionOptionSummary[]): OptionPick {
  if ("cancel" in answer) return { kind: "ok", response: CANCELLED };

  if ("optionId" in answer) {
    const match = options.find((option) => option.optionId === answer.optionId);
    if (!match) return { kind: "invalid_option" };
    return { kind: "ok", response: { outcome: { outcome: "selected", optionId: match.optionId } } };
  }

  const preference: Record<DecisionWord, PermissionOptionSummary["kind"][]> = {
    allow: ["allow_once", "allow_always"],
    allow_always: ["allow_always", "allow_once"],
    reject: ["reject_once", "reject_always"],
    reject_always: ["reject_always", "reject_once"],
  };
  for (const kind of preference[answer.decision]) {
    const match = options.find((option) => option.kind === kind);
    if (match) {
      return { kind: "ok", response: { outcome: { outcome: "selected", optionId: match.optionId } } };
    }
  }
  return { kind: "no_matching_option" };
}

export function validateElicitationContent(
  form: ElicitationForm,
  content: Record<string, unknown>,
): ElicitationProblem[] {
  const problems: ElicitationProblem[] = [];
  const byKey = new Map(form.fields.map((field) => [field.key, field]));

  for (const key of Object.keys(content)) {
    if (byKey.has(key)) continue;
    problems.push({ key, code: "unknown_field", detail: "this form has no such field" });
  }

  for (const field of form.fields) {
    const present = Object.prototype.hasOwnProperty.call(content, field.key);
    if (!present) {
      if (field.required) {
        problems.push({ key: field.key, code: "missing", detail: "this field is required" });
      }
      continue;
    }
    validateField(field, content[field.key], problems);
  }

  return problems;
}

function validateField(
  field: ElicitationField,
  value: unknown,
  problems: ElicitationProblem[],
): void {
  const bad = (code: ElicitationProblem["code"], detail: string): void => {
    problems.push({ key: field.key, code, detail });
  };

  switch (field.kind) {
    case "string": {
      if (typeof value !== "string") return bad("wrong_type", "expected a string");
      if (value.length > MAX_ELICITATION_ANSWER_CHARS) {
        return bad("too_long", `answers are limited to ${MAX_ELICITATION_ANSWER_CHARS} characters`);
      }
      if (field.options !== null) {
        if (!field.options.some((option) => option.value === value)) {
          return bad("not_an_option", "that is not one of the choices offered");
        }
        return;
      }
      if (field.min !== null && value.length < field.min) {
        return bad("too_short", `at least ${field.min} characters`);
      }
      if (field.max !== null && value.length > field.max) {
        return bad("too_long", `at most ${field.max} characters`);
      }
      return;
    }

    case "number":
    case "integer": {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        return bad("wrong_type", "expected a number");
      }
      if (field.kind === "integer" && !Number.isInteger(value)) {
        return bad("wrong_type", "expected a whole number");
      }
      if (field.min !== null && value < field.min) return bad("too_small", `at least ${field.min}`);
      if (field.max !== null && value > field.max) return bad("too_large", `at most ${field.max}`);
      return;
    }

    case "boolean":
      if (typeof value !== "boolean") bad("wrong_type", "expected true or false");
      return;

    case "multi_select": {
      if (!Array.isArray(value)) return bad("wrong_type", "expected a list of choices");
      const seen = new Set<string>();
      for (const entry of value) {
        if (typeof entry !== "string") return bad("wrong_type", "expected a list of strings");
        if (seen.has(entry)) return bad("duplicate", "the same choice was given twice");
        seen.add(entry);
        if (!(field.options ?? []).some((option) => option.value === entry)) {
          return bad("not_an_option", "that is not one of the choices offered");
        }
      }
      if (field.min !== null && value.length < field.min) {
        return bad("too_few", `choose at least ${field.min}`);
      }
      if (field.max !== null && value.length > field.max) {
        return bad("too_many", `choose at most ${field.max}`);
      }
      return;
    }
  }
}

function renderAnswers(
  form: ElicitationForm,
  content: Record<string, ElicitationContentValue>,
): ElicitationAnswer[] {
  const answers: ElicitationAnswer[] = [];
  for (const field of form.fields) {
    if (!Object.prototype.hasOwnProperty.call(content, field.key)) continue;
    const value = content[field.key];
    const label = (raw: string): string =>
      field.options?.find((option) => option.value === raw)?.label ?? raw;
    const rendered = Array.isArray(value)
      ? value.map(label).join(", ")
      : typeof value === "string"
        ? label(value)
        : String(value);
    if (rendered.length === 0) continue;
    answers.push({ key: field.key, label: field.title ?? field.key, value: rendered });
  }
  return answers;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function noteBlocks(note: string | null): acp.ContentBlock[] {
  return note === null ? [] : [{ type: "text", text: note }];
}

function sentRef(row: UploadRow): StoredFileRef {
  return { uploadId: row.uploadId, name: row.name, mime: row.mime, bytes: row.bytes };
}
