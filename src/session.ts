import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute } from "node:path";
import * as acp from "@agentclientprotocol/sdk";
import { Meter, type Totals } from "./spend.js";
import {
  AcpClient,
  type ElicitationRequest,
  type NotificationListener,
  type SessionHandlers,
} from "./acp/client.js";
import { resolvedRow } from "./modelnames.js";
import type { AsyncTaskEdge, BackgroundTask } from "./acp/asynctasks.js";
import {
  ASYNC_TASK_UPDATES,
  MAX_ASYNC_TASK_NAME_CHARS,
  MAX_ASYNC_TASK_PATH_CHARS,
  MAX_ASYNC_TASK_TEXT_CHARS,
  MAX_ASYNC_TASK_TYPE_CHARS,
  MAX_TRACKED_ASYNC_TASKS,
  byLiveThenNewest,
  isTerminalAsyncTaskState,
  readAsyncTaskEdge,
  readBackgroundedMarker,
} from "./acp/asynctasks.js";
import { claudeToolName, endsDelegation, launchedInBackground, MAX_PARENT_ID_CHARS, toolCallLineage } from "./acp/subagents.js";
import {
  mergeTodos,
  planPermission as cursorPlanPermission,
  planResponse as cursorPlanResponse,
  questionElicitation as cursorQuestionElicitation,
  questionResponse as cursorQuestionResponse,
  readMcpToolCall,
  todosAsPlan,
  type CursorImageRequest,
  type CursorPlanRequest,
  type CursorPlanResponse,
  type CursorQuestionRequest,
  type CursorQuestionResponse,
  type CursorTodo,
  type CursorTodosRequest,
} from "./acp/cursor.js";
import {
  mcpElicitResponse,
  mcpElicitation,
  planPermission,
  planResponse,
  questionElicitation,
  questionResponse,
  type XaiMcpElicitRequest,
  type XaiMcpElicitResponse,
  type XaiPlanRequest,
  type XaiPlanResponse,
  type XaiQuestionRequest,
  type XaiQuestionResponse,
} from "./acp/xai.js";
import { askPastOwnTurn, kimiTurnFailure } from "./acp/kimi.js";
import { readSessionFailure, type SessionFailure } from "./acp/sessionfailure.js";
import { QUESTION_TOOL_HARNESSES, sessionMetaFor } from "./acp/agents.js";
import { doorOf } from "./acp/doors.js";
import { ASK_TOOL_NAME } from "./peers/ask.js";
import { PEER_SERVER_NAME } from "./peers/envelope.js";
import { SEND_FILE_TOOL_NAME } from "./peers/files.js";
import { DRAFT_TOOL_NAME } from "./team/tools.js";
import type { AgentRouting } from "./acp/systems.js";
import {
  BUILTIN_CATALOGUE,
  routedModelEnv,
  routedPairing,
  routeFor,
  routingHeaders,
  type MachineCatalogue,
  type SystemId,
} from "./acp/systems.js";
import type { AgentId, AgentLaunchConfig } from "./acp/agents.js";
import { clip, jsonBytes } from "./events.js";
import type {
  AgentCommand,
  AgentCommands,
  StoredFileRef,
  AgentConfig,
  AgentConfigChoice,
  AgentConfigOption,
  AgentModes,
  ContextUsage,
  ElicitationField,
  ElicitationForm,
  ElicitationOption,
  FileLocation,
  PermissionOptionSummary,
  SessionEvent,
} from "./events.js";
import { LocalRuntime } from "./runtime/local.js";
import type { AgentHandle, SessionRuntime, RunLaunch } from "./runtime/types.js";
import { describeError } from "./http.js";

const AUTH_REQUIRED = -32000;
const RESOURCE_NOT_FOUND = -32002;
const INTERNAL_ERROR = -32603;
const METHOD_NOT_FOUND = -32601;
const CANCEL_GRACE_MS = 5_000;
const CANCEL_SEND_TIMEOUT_MS = 1_000;
const CANCEL_SETTLE_MS = 1_500;
const CLOSE_TIMEOUT_MS = 2_000;
const STEER_METHOD = "_session/steering";

const EFFORT_METHOD = "_reemoat/effort";
const EFFORT_TIMEOUT_MS = 2_000;
const AUTO_MODE = "auto";

const DRAFT_MODES: Partial<Record<AgentId, string>> = { codex: "read-only", cursor: "ask", opencode: "plan", kimi: "plan" };

export const FULL_ACCESS_MODES: Partial<Record<AgentId, string>> = { claude: "bypassPermissions", codex: "agent-full-access" };

const ASYNC_TASK_STOP_METHOD = "_session/async_task/stop";

const ASYNC_TASK_STOP_TIMEOUT_MS = 10_000;
const TASK_STOPPED_PREFIX = "**Task stopped by user:** ";
const TASK_STOPPED_TEXT = "1 task stopped";
const STEER_TIMEOUT_MS = 10_000;

export type SteerOutcome = "injected" | "started_new_turn" | "prompt_required" | "unsupported";

const CYCLE_ORIGIN_META = "_claude/origin";
const RESOLVED_MODEL_META = "_reemoat/resolvedModel";

function marksCycleEnd(meta: unknown): boolean {
  if (typeof meta !== "object" || meta === null) return false;
  const origin = (meta as Record<string, unknown>)[CYCLE_ORIGIN_META];
  return typeof origin === "object" && origin !== null;
}

const NEW_SESSION_TIMEOUT_MS = 15_000;
const LAUNCH_SESSION_TIMEOUT_MS = 60_000;
const SET_CONFIG_TIMEOUT_MS = 15_000;
const MAX_AGENT_COMMANDS = 256;
const MAX_COMMAND_NAME_CHARS = 64;
const MAX_COMMAND_DESCRIPTION_CHARS = 200;
const MAX_COMMAND_HINT_CHARS = 100;

const MAX_ELICITATION_FIELDS = 24;
const MAX_ELICITATION_OPTIONS = 24;
const MAX_ELICITATION_FORM_BYTES = 32 * 1024;
const MAX_ELICITATION_VALUE_CHARS = 512;

export const MAX_ELICITATION_MESSAGE_CHARS = 4 * 1024;
const MAX_BUFFERED_EVENTS = 2_000;
const MAX_TOOL_OUTPUT_BYTES = 32 * 1024;

const MAX_IMAGES_PER_UPDATE = 8;

const MAX_PERMISSION_OPTIONS = 24;
const MAX_PERMISSION_OPTION_ID_CHARS = 256;
const MAX_PERMISSION_SNAPSHOT_BYTES = 8 * 1024;

const MAX_TOOL_LOCATIONS = 64;

const MAX_DELEGATED_CALLS = 512;
const MAX_POSED_CALLS = 64;
const MAX_TOOL_LOCATION_CHARS = 1_024;

export interface PendingPermission {
  toolCallId: string | null;
  title: string;
  options: PermissionOptionSummary[];
  rawInput: unknown;
  content: unknown;
}

export type PermissionResolver = (
  request: PendingPermission,
  signal: AbortSignal,
) => Promise<acp.RequestPermissionResponse>;

export interface PendingElicitation {
  toolCallId: string | null;
  message: string;
  form: ElicitationForm;
}

export type ElicitationResolver = (
  request: PendingElicitation,
  signal: AbortSignal,
) => Promise<acp.CreateElicitationResponse>;

export interface SessionOptions {
  agent: AgentId;
  cwd: string;
  permissions?: PermissionResolver;
  elicitations?: ElicitationResolver | null;
  runtime?: SessionRuntime;
  keepImage?: (mime: string, data: string) => StoredFileRef | null;
  ultracode?: boolean;
  draftOnly?: boolean;
  fullAccess?: boolean;
  system?: SystemId | null;
  model?: string | null;
  machine?: MachineCatalogue | null;
  mcpServers?: ((capabilities: acp.McpCapabilities, launch: McpLaunch) => acp.McpServer[]) | null;
  sessionKey?: string | null;
  launch?: RunLaunch | null;
  requireModel?: boolean;
}

export interface McpBearer {
  env: string;
  token: string;
}

export interface McpLaunch {
  bearer: McpBearer | null;
  gone: Promise<void>;
}

export interface ResumeOptions extends SessionOptions {
  agentSessionId: string;
  totals?: Totals | null;
}

export class SessionForgottenError extends Error {
  constructor(
    displayName: string,
    readonly agentSessionId: string,
  ) {
    super(
      `${displayName} no longer has the conversation ${agentSessionId}. The transcript here ` +
        "is intact, but the agent cannot be put back on it.",
    );
    this.name = "SessionForgottenError";
  }
}

export class SystemRoutingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SystemRoutingError";
  }
}

export class ModelNotPinnedError extends SystemRoutingError {
  constructor(message: string) {
    super(message);
    this.name = "ModelNotPinnedError";
  }
}

export class ResumeUnsupportedError extends Error {
  constructor(displayName: string) {
    super(
      `${displayName} supports neither session/resume nor session/load. The session's transcript is intact, ` +
        "but this agent cannot be reattached to it.",
    );
    this.name = "ResumeUnsupportedError";
  }
}

export class Session {
  private readonly queue = new EventQueue();
  private readonly diffedToolCalls = new Set<string>();
  private unregister: (() => void) | null = null;
  private unsubscribeLogs: (() => void) | null = null;
  private turnActive = false;
  private promptEpoch = 0;
  private spokeThisTurn = false;
  private readonly notEnding = new WeakSet<SessionEvent>();
  private cancelAsked = false;
  private disposed: Promise<void> | null = null;
  private config: AgentConfig = { modes: null, options: [] };
  private readonly configListeners = new Set<(config: AgentConfig) => void>();
  private asksEffort = false;
  private readonly effortByModel = new Map<string, string>();
  private effortAsking = false;
  private effortAgain = false;
  private usage: ContextUsage | null = null;
  meter = Meter.create();
  private readonly usageListeners = new Set<(usage: ContextUsage) => void>();
  private agentNumbersMessages = false;
  private unnumberedMessages = 0;
  private readonly asyncTasks = new Map<string, BackgroundTask>();
  private readonly asyncTaskListeners = new Set<(tasks: readonly BackgroundTask[]) => void>();
  private commandState: AgentCommands = { commands: [], dropped: 0 };
  private readonly commandListeners = new Set<(commands: AgentCommands) => void>();
  private marksCycleEnds = false;
  private unpromptedSinceValue: number | null = null;
  private readonly unpromptedListeners = new Set<(since: number | null) => void>();
  private readonly xaiInFlight = new Map<string, AbortController>();
  private cursorTodos: CursorTodo[] = [];
  private readonly delegatedCalls = new Set<string>();
  private readonly posedCalls = new Set<string>();
  private unclaimedPosedCall: string | null = null;
  private readonly sentFileCalls = new Map<string, { path: string | null; vouched: boolean; ended: boolean }>();
  private unclaimedSentFileCalls: string[] = [];

  private cwd = "";

  private sessionMeta: Record<string, unknown> | undefined;
  private mcpServers: acp.McpServer[] = [];

  private draftOnly = false;
  private fullAccess = false;
  private readonly draftCalls = new Set<string>();

  private constructor(
    readonly agent: AgentId,
    public sessionId: string,
    private readonly client: AcpClient,
    private readonly permissions: PermissionResolver | null,
    private readonly elicitations: ElicitationResolver | null,
    private readonly keepImage: ((mime: string, data: string) => StoredFileRef | null) | undefined,
  ) {}

  get exited(): Promise<void> {
    return this.client.closed;
  }

  async clearContext(): Promise<{ previous: string; next: string; abandonedTasks: number }> {
    const previous = this.sessionId;
    const opened = await withDeadline(
      this.client.agent.request(acp.methods.agent.session.new, {
        cwd: this.cwd,
        mcpServers: this.mcpServers,
        ...metaParam(this.sessionMeta),
      }),
      NEW_SESSION_TIMEOUT_MS,
      "session/new (clear)",
    );

    const next = opened.sessionId;
    this.unregister?.();
    this.sessionId = next;
    this.unregister = this.client.registerSession(next, this.handlers());

    const abandonedTasks = [...this.asyncTasks.values()].filter(
      (task) => !isTerminalAsyncTaskState(task.state),
    ).length;
    this.asyncTasks.clear();
    this.announceAsyncTasks();
    this.setUnprompted(null);
    this.cursorTodos = [];
    this.dropUnclaimedCalls();
    this.posedCalls.clear();
    this.sentFileCalls.clear();

    const wanted = this.config;
    this.config = {
      modes: toModes(opened.modes),
      options: toConfigOptions(opened.configOptions),
    };
    await this.settleEffort();

    if (this.client.supportsSessionClose()) {
      await withDeadline(
        this.client.agent.request(acp.methods.agent.session.close, { sessionId: previous }),
        CLOSE_TIMEOUT_MS,
        "session/close (clear)",
      ).catch(() => {});
    }

    await this.restoreConfig(wanted);
    return { previous, next, abandonedTasks };
  }

  async restoreConfig(wanted: AgentConfig): Promise<void> {
    const held = await this.holdFullAccess();
    for (const option of wanted.options) {
      if (held && option.category === "mode") continue;
      const now = this.config.options.find((candidate) => candidate.id === option.id);
      if (now === undefined || now.value === option.value) continue;
      if (now.kind === "select" && !now.choices.some((c) => c.value === option.value)) continue;
      await this.setConfigOption(option.id, option.value).catch(() => {});
    }
    const mode = wanted.modes?.current;
    if (held || mode === undefined || this.config.modes === null || this.config.modes.current === mode) return;
    if (!this.config.modes.available.some((available) => available.id === mode)) return;
    await this.setMode(mode).catch(() => {});
  }

  get handle(): AgentHandle | null {
    return this.client.handle;
  }

  get agentConfig(): AgentConfig {
    return this.config;
  }

  routing(): Promise<AgentRouting | null> {
    return this.client.routing();
  }

  get modelOption(): AgentConfigOption | null {
    return this.config.options.find((one) => one.category === "model") ?? null;
  }

  onConfigChanged(listener: (config: AgentConfig) => void): () => void {
    this.configListeners.add(listener);
    return () => this.configListeners.delete(listener);
  }

  get contextUsage(): ContextUsage | null {
    return this.usage;
  }

  onUsageChanged(listener: (usage: ContextUsage) => void): () => void {
    this.usageListeners.add(listener);
    return () => this.usageListeners.delete(listener);
  }

  get backgroundTasks(): readonly BackgroundTask[] {
    return [...this.asyncTasks.values()].sort(byLiveThenNewest);
  }

  get reportsBackgroundTasks(): boolean {
    return this.client.supportsAsyncTasks();
  }

  onBackgroundTasksChanged(listener: (tasks: readonly BackgroundTask[]) => void): () => void {
    this.asyncTaskListeners.add(listener);
    return () => this.asyncTaskListeners.delete(listener);
  }

  get unpromptedSince(): number | null {
    return this.unpromptedSinceValue;
  }

  onUnpromptedChanged(listener: (since: number | null) => void): () => void {
    this.unpromptedListeners.add(listener);
    return () => this.unpromptedListeners.delete(listener);
  }

  endUnprompted(): void {
    this.setUnprompted(null);
  }

  awaitUnpromptedEnd(timeoutMs: number = CANCEL_SETTLE_MS): Promise<boolean> {
    return this.waitUntil(() => this.unpromptedSinceValue === null, timeoutMs);
  }

  private noteAgentWork(): void {
    if (this.turnActive || !this.marksCycleEnds || this.unpromptedSinceValue !== null) return;
    this.setUnprompted(Date.now());
  }

  private setUnprompted(next: number | null): void {
    if (this.unpromptedSinceValue === next) return;
    this.unpromptedSinceValue = next;
    for (const listener of this.unpromptedListeners) {
      try {
        listener(next);
      } catch {}
    }
  }

  get agentCommands(): AgentCommands {
    return this.commandState;
  }

  get acceptsImages(): boolean {
    return this.client.acceptsImages();
  }

  get holdsPeerServer(): boolean {
    return this.mcpServers.some((server) => server.name === PEER_SERVER_NAME);
  }

  onCommandsChanged(listener: (commands: AgentCommands) => void): () => void {
    this.commandListeners.add(listener);
    return () => this.commandListeners.delete(listener);
  }

  recentLogs(): string[] {
    return this.client.recentLogs();
  }

  onRawUpdate(listener: NotificationListener): () => void {
    return this.client.onNotification(listener);
  }

  static async start(options: SessionOptions): Promise<Session> {
    if (!isAbsolute(options.cwd)) {
      throw new Error(`cwd must be an absolute path, got "${options.cwd}"`);
    }

    const runtime = options.runtime ?? new LocalRuntime();
    const config = runtime.describe(options.agent);
    const pairing = routedPairing(
      options.agent,
      options.system ?? null,
      options.machine ?? BUILTIN_CATALOGUE,
    );
    const bearer = mcpBearerOf(options, config);
    const client = await launchThroughDoor(options, runtime, config, bearer, pairing, runtime.clientFileIo);

    let routed: boolean;
    try {
      routed = await applySystem(client, options, runtime);
    } catch (error) {
      await client.close();
      throw error;
    }

    const mcpServers = mcpServersOf(options, client, bearer);
    let response: acp.NewSessionResponse;
    try {
      response = await withDeadline(
        client.agent.request(acp.methods.agent.session.new, {
          cwd: options.cwd,
          mcpServers,
          ...metaParam(sessionMetaOf(options)),
        }),
        LAUNCH_SESSION_TIMEOUT_MS,
        "session/new",
      );
    } catch (error) {
      await client.close();
      if (isAuthRequired(error)) {
        const message = `${config.displayName} rejected session/new: authentication required.\n${config.authHint}`;
        runtime.noteStartRefusal(options.agent, message, routed);
        throw new Error(message);
      }
      throw error;
    }

    runtime.forgetStartRefusal(options.agent);

    const session = Session.adopt(options, client, response.sessionId, response, mcpServers);
    try {
      const unpinned = await pinNativeModel(session, options);
      if (unpinned !== null) throw options.requireModel === true ? new ModelNotPinnedError(unpinned) : new SystemRoutingError(unpinned);
    } catch (error) {
      await session.dispose();
      throw error;
    }
    await session.settleEffort();
    if (!(await session.holdFullAccess()) && !routed && options.draftOnly !== true) await session.preferAutoMode();
    return session;
  }

  static async resume(options: ResumeOptions): Promise<Session> {
    const runtime = options.runtime ?? new LocalRuntime();
    try {
      return await Session.openResumed(options, runtime.clientFileIo);
    } catch (error) {
      if (!runtime.clientFileIo || !hasRpcCode(error, INTERNAL_ERROR)) throw error;
      return await Session.openResumed(options, false);
    }
  }

  private static async openResumed(options: ResumeOptions, fileIo: boolean): Promise<Session> {
    if (!isAbsolute(options.cwd)) {
      throw new Error(`cwd must be an absolute path, got "${options.cwd}"`);
    }

    const runtime = options.runtime ?? new LocalRuntime();
    const config = runtime.describe(options.agent);
    const pairing = routedPairing(
      options.agent,
      options.system ?? null,
      options.machine ?? BUILTIN_CATALOGUE,
    );
    const bearer = mcpBearerOf(options, config);
    const client = await launchThroughDoor(options, runtime, config, bearer, pairing, fileIo);

    let routed: boolean;
    try {
      routed = await applySystem(client, options, runtime);
    } catch (error) {
      await client.close();
      throw error;
    }

    const verb = client.supportsSessionResume() ? "resume" : client.supportsSessionLoad() ? "load" : null;
    if (verb === null) {
      await client.close();
      throw new ResumeUnsupportedError(config.displayName);
    }

    const mcpServers = mcpServersOf(options, client, bearer);
    const reopen = {
      sessionId: options.agentSessionId,
      cwd: options.cwd,
      mcpServers,
      ...metaParam(sessionMetaOf(options)),
    };
    let response: acp.ResumeSessionResponse | acp.LoadSessionResponse;
    try {
      response = await withDeadline(
        verb === "resume"
          ? client.agent.request(acp.methods.agent.session.resume, reopen)
          : client.agent.request(acp.methods.agent.session.load, reopen),
        LAUNCH_SESSION_TIMEOUT_MS,
        `session/${verb}`,
      );
    } catch (error) {
      await client.close();
      if (isAuthRequired(error)) {
        const message = `${config.displayName} rejected session/${verb}: authentication required.\n${config.authHint}`;
        runtime.noteStartRefusal(options.agent, message, routed);
        throw new Error(message);
      }
      if (hasRpcCode(error, RESOURCE_NOT_FOUND)) {
        throw new SessionForgottenError(config.displayName, options.agentSessionId);
      }
      throw error;
    }

    runtime.forgetStartRefusal(options.agent);

    const session = Session.adopt(options, client, options.agentSessionId, response, mcpServers);
    session.meter = Meter.create(options.agent === "claude", options.totals ?? null);

    let unpinned: string | null;
    try {
      unpinned = await pinNativeModel(session, options);
    } catch (error) {
      unpinned =
        `${options.agent} would not put this conversation back on ` +
        `${JSON.stringify(options.model ?? "")} (${describeError(error)}).`;
    }
    if (unpinned !== null && options.requireModel === true) {
      await session.dispose();
      throw new ModelNotPinnedError(unpinned);
    }
    if (unpinned !== null) {
      const current = session.modelOption?.value;
      const running =
        typeof current === "string" && current !== "" ? `running ${current}` : "running this agent's own default";
      session.queue.push({
        type: "error",
        message: `${unpinned} The conversation was resumed anyway, ${running}.`,
        data: { code: "model_not_pinned", model: options.model ?? null },
      });
    }
    await session.settleEffort();
    await session.holdFullAccess();
    return session;
  }

  private static adopt(
    options: SessionOptions,
    client: AcpClient,
    sessionId: string,
    opened: { modes?: acp.SessionModeState | null; configOptions?: acp.SessionConfigOption[] | null },
    mcpServers: acp.McpServer[],
    ): Session {
    const session = new Session(
      options.agent,
      sessionId,
      client,
      options.permissions ?? null,
      options.elicitations ?? null,
      options.keepImage,
    );
    session.cwd = options.cwd;
    session.asksEffort = options.agent === "claude";
    session.mcpServers = mcpServers;
    session.sessionMeta = sessionMetaOf(options);
    session.draftOnly = options.draftOnly === true;
    session.fullAccess = options.fullAccess === true && !session.draftOnly;
    session.unregister = client.registerSession(sessionId, session.handlers());
    session.unsubscribeLogs = client.onLog((line) => {
      session.queue.push({ type: "agent_log", line });
    });

    session.config = {
      modes: toModes(opened.modes),
      options: toConfigOptions(opened.configOptions),
    };

    const info = client.initializeResult.agentInfo;
    session.queue.push({
      type: "session_started",
      agent: options.agent,
      sessionId,
      agentInfo: info ? { name: info.name, version: info.version } : null,
      modes: session.config.modes,
    });

    return session;
  }

  async setConfigOption(configId: string, value: string | boolean): Promise<AgentConfig> {
    return this.queueConfig(() => this.sendConfigOption(configId, value));
  }

  private async sendConfigOption(configId: string, value: string | boolean): Promise<AgentConfig> {
    const response = await withDeadline(
      this.client.agent.request(
        acp.methods.agent.session.setConfigOption,
        typeof value === "boolean"
          ? { sessionId: this.sessionId, configId, type: "boolean", value }
          : { sessionId: this.sessionId, configId, value },
      ),
      SET_CONFIG_TIMEOUT_MS,
      `session/set_config_option (${configId})`,
    );
    this.updateConfig({ options: await this.withResolvedEffort(toConfigOptions(response.configOptions)) });
    return this.config;
  }

  private async preferAutoMode(): Promise<void> {
    const modes = this.config.modes;
    if (this.agent !== "claude" || modes === null || modes.current !== "default") return;
    if (!modes.available.some((mode) => mode.id === AUTO_MODE)) return;
    await this.setMode(AUTO_MODE).catch(() => {});
  }

  private async settleEffort(): Promise<void> {
    const options = await this.withResolvedEffort(this.config.options);
    if (options !== this.config.options) this.config = { ...this.config, options };
  }

  private async withResolvedEffort(options: AgentConfigOption[]): Promise<AgentConfigOption[]> {
    const carried = this.carryEffort(options);
    const effort = selectedDefaultEffort(carried);
    if (!this.asksEffort || effort === undefined) return carried;

    let answer: unknown;
    try {
      answer = await withAbandonableDeadline(
        (sendOptions) =>
          this.client.agent.request<unknown, unknown>(EFFORT_METHOD, { sessionId: this.sessionId }, sendOptions),
        EFFORT_TIMEOUT_MS,
        `${this.client.config.displayName} reporting its effort`,
      );
    } catch (error) {
      if (hasRpcCode(error, METHOD_NOT_FOUND)) this.asksEffort = false;
      return carried;
    }

    const level = answer !== null && typeof answer === "object" ? (answer as Record<string, unknown>)["effort"] : undefined;
    const model = modelValueOf(carried);
    if (typeof level !== "string" || !effort.choices.some((choice) => choice.value === level)) {
      if (model !== null) this.effortByModel.delete(model);
      if (effort.resolvedDefault === undefined) return carried;
      return carried.map((option) => (option === effort ? withoutResolvedDefault(option) : option));
    }
    if (model !== null) this.effortByModel.set(model, level);
    if (effort.resolvedDefault === level) return carried;
    return carried.map((option) => (option === effort ? { ...option, resolvedDefault: level } : option));
  }

  private carryEffort(options: AgentConfigOption[]): AgentConfigOption[] {
    const effort = selectedDefaultEffort(options);
    const model = modelValueOf(options);
    if (effort === undefined || effort.resolvedDefault !== undefined || model === null) return options;
    const known = this.effortByModel.get(model);
    if (known === undefined || !effort.choices.some((choice) => choice.value === known)) return options;
    return options.map((option) => (option === effort ? { ...option, resolvedDefault: known } : option));
  }

  private refreshEffort(): void {
    if (!this.asksEffort) return;
    if (this.effortAsking) {
      this.effortAgain = true;
      return;
    }
    this.effortAsking = true;
    void (async () => {
      try {
        do {
          this.effortAgain = false;
          const read = this.config.options;
          const next = await this.withResolvedEffort(read);
          if (next !== read && this.config.options === read) this.updateConfig({ options: next });
        } while (this.effortAgain && this.asksEffort);
      } finally {
        this.effortAsking = false;
      }
    })();
  }

  private async holdDraftMode(): Promise<void> {
    await this.holdMode(DRAFT_MODES[this.agent]);
  }

  private async holdFullAccess(): Promise<boolean> {
    if (!this.fullAccess) return false;
    return this.holdMode(FULL_ACCESS_MODES[this.agent]).catch(() => false);
  }

  private async holdMode(wanted: string | undefined): Promise<boolean> {
    if (wanted === undefined) return false;
    const option = this.config.options.find((candidate) => candidate.category === "mode");
    const offered = option?.kind === "select" ? option.choices.map((one) => one.value) : (this.config.modes?.available.map((one) => one.id) ?? []);
    const current = option?.kind === "select" ? option.value : this.config.modes?.current;
    if (!offered.includes(wanted)) return false;
    if (current !== wanted) await this.setMode(wanted);
    return true;
  }

  async setMode(modeId: string): Promise<AgentConfig> {
    return this.queueConfig(() => this.sendMode(modeId));
  }

  private async sendMode(modeId: string): Promise<AgentConfig> {
    const option = this.config.options.find((candidate) => candidate.category === "mode");
    if (option !== undefined && option.kind === "select") {
      return this.sendConfigOption(option.id, modeId);
    }
    await withDeadline(
      this.client.agent.request(acp.methods.agent.session.setMode, {
        sessionId: this.sessionId,
        modeId,
      }),
      SET_CONFIG_TIMEOUT_MS,
      `session/set_mode (${modeId})`,
    );
    this.updateConfig({ currentModeId: modeId });
    return this.config;
  }

  private configChain: Promise<void> = Promise.resolve();

  private queueConfig(run: () => Promise<AgentConfig>): Promise<AgentConfig> {
    const result = this.configChain.then(run, run);
    this.configChain = result.then(
      () => {},
      () => {},
    );
    return result;
  }

  private updateConfig(change: { options?: AgentConfigOption[]; currentModeId?: string }): void {
    let modes = this.config.modes;
    let options = change.options ?? this.config.options;

    if (change.currentModeId !== undefined) {
      const modeId = change.currentModeId;
      if (modeId.length > MAX_CONFIG_ID_CHARS) return;
      if (modes !== null) modes = { ...modes, current: modeId };
      options = options.map((option) =>
        option.category === "mode" && option.kind === "select" && option.choices.some((c) => c.value === modeId)
          ? { ...option, value: modeId }
          : option,
      );
    } else if (change.options !== undefined && modes !== null) {
      const current = options.find((option) => option.category === "mode" && option.kind === "select");
      if (
        current !== undefined &&
        typeof current.value === "string" &&
        current.value !== modes.current &&
        modes.available.some((mode) => mode.id === current.value)
      ) {
        modes = { ...modes, current: current.value };
      }
    }

    this.config = { modes, options };
    for (const listener of this.configListeners) {
      try {
        listener(this.config);
      } catch {}
    }
  }

  private updateCommands(commands: AgentCommands): void {
    this.commandState = commands;
    for (const listener of this.commandListeners) {
      try {
        listener(this.commandState);
      } catch {}
    }
  }

  private updateUsage(update: acp.UsageUpdate): void {
    const used = Number(update.used);
    const size = Number(update.size);
    if (!Number.isFinite(used) || used < 0 || !Number.isFinite(size)) return;

    const rawCost = update.cost as { amount?: unknown; currency?: unknown } | null | undefined;
    const amount = Number(rawCost?.amount);
    const cost =
      rawCost && Number.isFinite(amount) && typeof rawCost.currency === "string"
        ? { amount, currency: rawCost.currency.slice(0, 8) }
        : null;

    this.usage = { used, size: size > 0 ? size : 0, cost };
    if (cost !== null && cost.currency === "USD" && cost.amount >= 0) this.meter.cost(cost.amount);
    for (const listener of this.usageListeners) {
      try {
        listener(this.usage);
      } catch {}
    }
  }

  private messageIdFor(sent: unknown): string | null {
    const given = typeof sent === "string" ? sent.slice(0, MAX_MESSAGE_ID_CHARS) : "";
    if (given.length > 0) {
      this.agentNumbersMessages = true;
      return given;
    }
    if (!this.agentNumbersMessages) return null;
    this.unnumberedMessages += 1;
    return `~${this.unnumberedMessages}`;
  }

  private applyAsyncTaskEdge(edge: AsyncTaskEdge): void {
    if (edge.kind === "spawned") {
      if (
        !this.asyncTasks.has(edge.asyncTaskId) &&
        this.asyncTasks.size >= MAX_TRACKED_ASYNC_TASKS &&
        !this.evictFinishedTask()
      ) {
        return;
      }
      const known = this.asyncTasks.get(edge.asyncTaskId);
      if (known !== undefined) {
        this.asyncTasks.set(edge.asyncTaskId, {
          ...known,
          name: clip(edge.name, MAX_ASYNC_TASK_NAME_CHARS),
          taskType: clip(edge.taskType, MAX_ASYNC_TASK_TYPE_CHARS),
          description: clip(edge.description, MAX_ASYNC_TASK_TEXT_CHARS),
          canStop: edge.canStop,
          showInTranscript: edge.showInTranscript,
          outputFilePath:
            (edge.outputFilePath && clip(edge.outputFilePath, MAX_ASYNC_TASK_PATH_CHARS)) ??
            known.outputFilePath,
          toolCallId: (edge.toolCallId && clip(edge.toolCallId, MAX_PARENT_ID_CHARS)) ?? known.toolCallId,
        });
        this.announceAsyncTasks();
        return;
      }
      this.asyncTasks.set(edge.asyncTaskId, {
        id: edge.asyncTaskId,
        name: clip(edge.name, MAX_ASYNC_TASK_NAME_CHARS),
        taskType: clip(edge.taskType, MAX_ASYNC_TASK_TYPE_CHARS),
        description: clip(edge.description, MAX_ASYNC_TASK_TEXT_CHARS),
        state: "running",
        summary: null,
        lastToolName: null,
        usage: null,
        canStop: edge.canStop,
        showInTranscript: edge.showInTranscript,
        outputFilePath: edge.outputFilePath && clip(edge.outputFilePath, MAX_ASYNC_TASK_PATH_CHARS),
        toolCallId: edge.toolCallId && clip(edge.toolCallId, MAX_PARENT_ID_CHARS),
        startedAt: Date.now(),
        endedAt: null,
      });
      this.announceAsyncTasks();
      return;
    }

    const held = this.asyncTasks.get(edge.asyncTaskId);
    if (held === undefined) return;

    const merged: BackgroundTask = {
      ...held,
      outputFilePath:
        (edge.outputFilePath && clip(edge.outputFilePath, MAX_ASYNC_TASK_PATH_CHARS)) ??
        held.outputFilePath,
      toolCallId: (edge.toolCallId && clip(edge.toolCallId, MAX_PARENT_ID_CHARS)) ?? held.toolCallId,
      summary: (edge.summary && clip(edge.summary, MAX_ASYNC_TASK_TEXT_CHARS)) ?? held.summary,
    };
    if (edge.kind === "progress") {
      merged.description =
        (edge.description && clip(edge.description, MAX_ASYNC_TASK_TEXT_CHARS)) ?? held.description;
      merged.lastToolName =
        (edge.lastToolName && clip(edge.lastToolName, MAX_ASYNC_TASK_TYPE_CHARS)) ?? held.lastToolName;
      merged.usage = edge.usage ?? held.usage;
    } else {
      merged.state = edge.state;
      merged.endedAt = isTerminalAsyncTaskState(edge.state) ? (held.endedAt ?? Date.now()) : null;
    }

    this.asyncTasks.set(edge.asyncTaskId, merged);
    this.announceAsyncTasks();
  }

  private evictFinishedTask(): boolean {
    let oldest: BackgroundTask | null = null;
    for (const task of this.asyncTasks.values()) {
      if (!isTerminalAsyncTaskState(task.state)) continue;
      const ended = task.endedAt ?? task.startedAt;
      if (oldest === null || ended < (oldest.endedAt ?? oldest.startedAt)) oldest = task;
    }
    if (oldest === null) return false;
    this.asyncTasks.delete(oldest.id);
    return true;
  }

  private announceAsyncTasks(): void {
    const tasks = this.backgroundTasks;
    for (const listener of this.asyncTaskListeners) {
      try {
        listener(tasks);
      } catch {}
    }
  }

  async *prompt(
    text: string,
    extra: readonly acp.ContentBlock[] = [],
  ): AsyncGenerator<SessionEvent, void, void> {
    if (this.turnActive) {
      throw new Error("a prompt is already in flight for this session");
    }
    this.turnActive = true;
    if (this.draftOnly) {
      try {
        await this.holdDraftMode();
      } catch (error) {
        this.turnActive = false;
        throw error;
      }
    }

    if (this.fullAccess) await this.holdFullAccess();

    const claim = this.queue.claimForTurn();

    const epoch = (this.promptEpoch += 1);

    const askedAt = Date.now();
    this.spokeThisTurn = false;
    this.cancelAsked = false;
    this.meter.turnStarted();
    const ask = (): Promise<acp.PromptResponse> =>
      this.client.agent.request(acp.methods.agent.session.prompt, {
        sessionId: this.sessionId,
        prompt: text.length === 0 ? [...extra] : [{ type: "text", text }, ...extra],
      });
    const answer = this.agent === "kimi" ? askPastOwnTurn(ask, () => this.cancelAsked || this.promptEpoch !== epoch) : ask();

    void answer
      .then(
        async (response) => {
          if (this.promptEpoch !== epoch) return;
          const failure =
            this.agent === "kimi" && response.stopReason === "end_turn"
              ? await kimiTurnFailure(this.sessionId, askedAt, !this.spokeThisTurn)
              : null;
          if (this.promptEpoch !== epoch) return;
          this.flushToolDraft();
          this.setUnprompted(null);
          this.dropUnclaimedCalls();
          if (failure !== null) {
            this.meter.turnLost();
            this.queue.push({ type: "error", message: failure, data: null });
            return;
          }
          const models = this.meter.turnEnded(response, String(this.modelOption?.value ?? ""), this.agent === "claude" || this.agent === "codex");
          const typed = readSessionFailure(response._meta);
          const broke = typed?.severity === "error";
          if (broke) this.pushFailure(typed);
          this.queue.push({
            type: "turn_end",
            stopReason: broke ? "agent_error" : response.stopReason,
            usage: response.usage ?? null,
            ...(models === null ? {} : { models }),
          });
        },
        (error: unknown) => {
          if (this.promptEpoch !== epoch) return;
          this.flushToolDraft();
          this.setUnprompted(null);
          this.dropUnclaimedCalls();
          this.meter.turnLost();
          this.queue.push({
            type: "error",
            message: describeTurnError(error),
            data: error instanceof acp.RequestError ? { code: error.code, data: error.data } : null,
          });
        },
      )
      .finally(() => {
        if (this.promptEpoch === epoch) this.turnActive = false;
      });

    try {
      for (;;) {
        const event = await this.queue.next(claim);
        if (event === null) return;
        yield event;
        if (event.type === "turn_end" || (event.type === "error" && !this.notEnding.has(event))) return;
      }
    } finally {
      this.queue.release(claim);
    }
  }

  drainBetweenTurns(onEvent: (event: SessionEvent) => void): void {
    const claim = this.queue.claimForIdle();
    if (claim === null) return;
    void (async () => {
      for (;;) {
        const event = await this.queue.next(claim);
        if (event === null || event === CLOSED) return;
        try {
          onEvent(event);
        } catch {}
      }
    })();
  }

  async cancelTurn(): Promise<void> {
    await this.sendCancel();
  }

  awaitTurnEnd(timeoutMs: number = CANCEL_SETTLE_MS): Promise<boolean> {
    return this.waitForTurnToSettle(timeoutMs);
  }

  get supportsSteering(): boolean {
    return this.client.supportsSteering();
  }

  async steer(text: string, extra: readonly acp.ContentBlock[] = []): Promise<SteerOutcome> {
    if (!this.supportsSteering) return "unsupported";

    let answer: unknown;
    try {
      answer = await withAbandonableDeadline(
        (options) =>
          this.client.agent.request<unknown, unknown>(
            STEER_METHOD,
            {
              sessionId: this.sessionId,
              prompt: text.length === 0 ? [...extra] : [{ type: "text", text }, ...extra],
              _meta: { steering: { idleBehavior: "promptRequired" } },
            },
            options,
          ),
        STEER_TIMEOUT_MS,
        `${this.client.config.displayName} taking a message into the running turn`,
      );
    } catch {
      return "unsupported";
    }

    const outcome =
      answer !== null && typeof answer === "object"
        ? (answer as Record<string, unknown>)["outcome"]
        : undefined;
    if (outcome === "startedNewTurn") return "started_new_turn";
    if (outcome === "promptRequired") return "prompt_required";
    return "injected";
  }

  async stopAsyncTask(asyncTaskId: string): Promise<boolean> {
    const answer = await withAbandonableDeadline(
      (options) =>
        this.client.agent.request<unknown, unknown>(
          ASYNC_TASK_STOP_METHOD,
          { sessionId: this.sessionId, asyncTaskId },
          options,
        ),
      ASYNC_TASK_STOP_TIMEOUT_MS,
      `${this.client.config.displayName} stopping a background task`,
    );
    return (
      answer !== null && typeof answer === "object" && (answer as Record<string, unknown>)["stopped"] === true
    );
  }

  private sendCancel(): Promise<void> {
    this.cancelAsked = true;
    return withTimeout(
      this.client.agent.notify(acp.methods.agent.session.cancel, {
        sessionId: this.sessionId,
      }),
      CANCEL_SEND_TIMEOUT_MS,
    );
  }

  abandonTurn(stopReason: "abandoned" | "cancelled" = "abandoned"): boolean {
    if (!this.turnActive) return false;
    this.promptEpoch += 1;
    this.turnActive = false;
    this.flushToolDraft();
    this.meter.turnLost();
    this.queue.push({ type: "turn_end", stopReason, usage: null });
    return true;
  }

  async dispose(): Promise<void> {
    this.disposed ??= this.doDispose();
    return this.disposed;
  }

  private async doDispose(): Promise<void> {
    try {
      await this.sendCancel();
      if (this.turnActive) await this.waitForTurnToSettle(CANCEL_GRACE_MS);
    } catch {}

    if (this.client.supportsSessionClose()) {
      try {
        await withTimeout(
          this.client.agent.request(acp.methods.agent.session.close, {
            sessionId: this.sessionId,
          }),
          CLOSE_TIMEOUT_MS,
        );
      } catch {}
    }

    this.unregister?.();
    this.unsubscribeLogs?.();
    this.flushToolDraft();
    try {
      await this.client.close();
    } finally {
      this.queue.close();
    }
  }

  private handlers(): SessionHandlers {
    return {
      onUpdate: (notification) => this.onUpdate(notification),
      onDelegatedUpdate: (notification, parentToolCallId) => this.onUpdate(notification, parentToolCallId),
      onPermission: (request, signal) => this.onPermission(request, signal),
      onReadTextFile: (request) => this.onReadTextFile(request),
      onWriteTextFile: (request) => this.onWriteTextFile(request),
      onElicitation: (request, signal) => this.onElicitation(request, signal),
      onXaiQuestion: (request, signal) => this.onXaiQuestion(request, signal),
      onXaiPlan: (request, signal) => this.onXaiPlan(request, signal),
      onXaiMcpElicit: (request, signal) => this.onXaiMcpElicit(request, signal),
      onXaiInteractionResolved: (toolCallId) => this.xaiInFlight.get(toolCallId)?.abort(),
      onCursorQuestion: (request, signal) => this.onCursorQuestion(request, signal),
      onCursorPlan: (request, signal) => this.onCursorPlan(request, signal),
      onCursorTodos: (request) => this.onCursorTodos(request),
      onCursorImage: (request) => this.onCursorImage(request),
    };
  }

  private async onCursorQuestion(request: CursorQuestionRequest, signal: AbortSignal): Promise<CursorQuestionResponse> {
    if (request.questions.some((one) => one.prompt.length > MAX_ELICITATION_MESSAGE_CHARS)) {
      throw acp.RequestError.invalidParams(
        {},
        `this client draws a question of at most ${MAX_ELICITATION_MESSAGE_CHARS} characters`,
      );
    }
    const answer = await this.onElicitation(cursorQuestionElicitation(request, this.sessionId), signal);
    return cursorQuestionResponse(answer, request.questions);
  }

  private async onCursorPlan(request: CursorPlanRequest, signal: AbortSignal): Promise<CursorPlanResponse> {
    this.flushToolDraft();
    this.queue.push({
      type: "tool_call_update",
      toolCallId: boundToolCallId(request.toolCallId),
      title: null,
      status: null,
      locations: [],
      rawInput: { plan: request.plan },
      content: null,
      images: null,
      parentToolCallId: null,
      backgrounded: false,
    });
    const answer = await this.onPermission(cursorPlanPermission(request, this.sessionId), signal);
    return cursorPlanResponse(answer);
  }

  claimPosedCall(named: string | null = null): string | null {
    if (named !== null && this.agent === "codex") {
      const bound = boundToolCallId(named);
      if (this.unclaimedPosedCall === bound) this.unclaimedPosedCall = null;
      return bound;
    }
    const claimed = this.unclaimedPosedCall;
    this.unclaimedPosedCall = null;
    return claimed;
  }

  claimSentFileCall(path: string): string | null {
    const waiting = this.unclaimedSentFileCalls;
    let at = waiting.findIndex((id) => this.sentFileCalls.get(id)?.path === path);
    if (at === -1) at = waiting.findIndex((id) => this.sentFileCalls.get(id)?.path === null);
    if (at === -1) return null;
    const [claimed] = waiting.splice(at, 1);
    return claimed ?? null;
  }

  private noteOwnCall(toolCallId: string, update: { rawInput?: unknown; _meta?: unknown }, fromRequest = false): void {
    const call = ownToolCall(this.agent, update);
    if (call === null) return;
    const bound = boundToolCallId(toolCallId);
    if (call !== "other" && call.tool === DRAFT_TOOL_NAME && call.vouched && (this.agent !== "grok" || fromRequest)) this.draftCalls.add(bound);
    else if (call === "other" || call.tool !== DRAFT_TOOL_NAME) this.draftCalls.delete(bound);
    if (this.sentFileCalls.get(bound)?.ended === true) return;
    if (call === "other" || (call.tool !== SEND_FILE_TOOL_NAME && call.tool !== ASK_TOOL_NAME)) {
      this.forgetOwnCall(bound);
      return;
    }
    if (call.tool === ASK_TOOL_NAME) {
      if (!QUESTION_TOOL_HARNESSES.includes(this.agent)) {
        this.forgetOwnCall(bound);
        return;
      }
      this.forgetSentFileCall(bound);
      this.unclaimedPosedCall = bound;
      this.posedCalls.add(bound);
      if (this.posedCalls.size > MAX_POSED_CALLS) {
        const oldest = this.posedCalls.values().next().value;
        if (oldest !== undefined) this.posedCalls.delete(oldest);
      }
      return;
    }
    this.posedCalls.delete(bound);
    const path = typeof call.args?.["path"] === "string" ? call.args["path"] : null;
    const known = this.sentFileCalls.get(bound);
    const vouched = call.vouched && (this.agent !== "grok" || fromRequest);
    this.sentFileCalls.set(bound, { path: path ?? known?.path ?? null, vouched: vouched || known?.vouched === true, ended: false });
    if (known !== undefined) return;
    this.unclaimedSentFileCalls.push(bound);
    if (this.sentFileCalls.size > MAX_POSED_CALLS) {
      const oldest = this.sentFileCalls.keys().next().value;
      if (oldest !== undefined) {
        this.sentFileCalls.delete(oldest);
        this.unclaimedSentFileCalls = this.unclaimedSentFileCalls.filter((id) => id !== oldest);
      }
    }
  }

  private forgetOwnCall(toolCallId: string): void {
    this.forgetSentFileCall(toolCallId);
    this.posedCalls.delete(toolCallId);
    if (this.unclaimedPosedCall === toolCallId) this.unclaimedPosedCall = null;
  }

  private forgetSentFileCall(toolCallId: string): void {
    if (!this.sentFileCalls.delete(toolCallId)) return;
    this.unclaimedSentFileCalls = this.unclaimedSentFileCalls.filter((id) => id !== toolCallId);
  }

  private endOwnCall(toolCallId: string): void {
    if (toolCallId === this.unclaimedPosedCall) this.unclaimedPosedCall = null;
    this.posedCalls.delete(toolCallId);
    const known = this.sentFileCalls.get(toolCallId);
    if (known === undefined) return;
    this.sentFileCalls.set(toolCallId, { ...known, vouched: false, ended: true });
    this.unclaimedSentFileCalls = this.unclaimedSentFileCalls.filter((id) => id !== toolCallId);
  }

  private dropUnclaimedCalls(): void {
    for (const id of this.unclaimedSentFileCalls) this.sentFileCalls.delete(id);
    this.unclaimedSentFileCalls = [];
    this.unclaimedPosedCall = null;
  }

  private noteDelegatedCall(toolCallId: string): void {
    this.delegatedCalls.add(boundToolCallId(toolCallId));
    if (this.delegatedCalls.size > MAX_DELEGATED_CALLS) {
      const oldest = this.delegatedCalls.values().next().value;
      if (oldest !== undefined) this.delegatedCalls.delete(oldest);
    }
  }

  private onCursorTodos(request: CursorTodosRequest): void {
    if (this.delegatedCalls.has(boundToolCallId(request.toolCallId))) return;
    this.cursorTodos = mergeTodos(this.cursorTodos, request);
    this.flushToolDraft();
    this.noteAgentWork();
    this.queue.push({ type: "plan", entries: todosAsPlan(this.cursorTodos) });
  }

  private onCursorImage(request: CursorImageRequest): void {
    if (request.filePath === null) return;
    this.flushToolDraft();
    this.queue.push({
      type: "tool_call_update",
      toolCallId: boundToolCallId(request.toolCallId),
      title: null,
      status: null,
      locations: toLocations([{ path: request.filePath }]),
      rawInput: null,
      content: null,
      images: null,
      parentToolCallId: null,
      backgrounded: false,
    });
  }

  private async onXaiQuestion(request: XaiQuestionRequest, signal: AbortSignal): Promise<XaiQuestionResponse> {
    if (request.questions.some((one) => one.question.length > MAX_ELICITATION_MESSAGE_CHARS)) {
      throw acp.RequestError.invalidParams(
        {},
        `this client draws a question of at most ${MAX_ELICITATION_MESSAGE_CHARS} characters`,
      );
    }
    const answer = await this.withdrawable(request.toolCallId, signal, (live) =>
      this.onElicitation(questionElicitation(request), live),
    );
    return questionResponse(answer, request.questions);
  }

  private async onXaiPlan(request: XaiPlanRequest, signal: AbortSignal): Promise<XaiPlanResponse> {
    this.flushToolDraft();
    this.queue.push({
      type: "tool_call_update",
      toolCallId: boundToolCallId(request.toolCallId),
      title: null,
      status: null,
      locations: [],
      rawInput: { plan: request.plan },
      content: null,
      images: null,
      parentToolCallId: null,
      backgrounded: false,
    });
    const answer = await this.withdrawable(request.toolCallId, signal, (live) =>
      this.onPermission(planPermission(request), live),
    );
    return planResponse(answer);
  }

  private async onXaiMcpElicit(request: XaiMcpElicitRequest, signal: AbortSignal): Promise<XaiMcpElicitResponse> {
    const answer = await this.withdrawable(request.toolCallId, signal, (live) =>
      this.onElicitation(mcpElicitation(request), live),
    );
    return mcpElicitResponse(answer);
  }

  private async withdrawable<T>(
    toolCallId: string | null,
    signal: AbortSignal,
    ask: (signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    if (toolCallId === null) return ask(signal);
    const controller = new AbortController();
    const forward = (): void => controller.abort();
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", forward, { once: true });
    this.xaiInFlight.set(toolCallId, controller);
    try {
      return await ask(controller.signal);
    } finally {
      signal.removeEventListener("abort", forward);
      if (this.xaiInFlight.get(toolCallId) === controller) this.xaiInFlight.delete(toolCallId);
    }
  }

  private async onElicitation(
    request: ElicitationRequest,
    signal: AbortSignal,
  ): Promise<acp.CreateElicitationResponse> {
    if (!this.elicitations) {
      throw acp.RequestError.invalidParams(
        {},
        "nobody is attached to this session who could answer a question",
      );
    }

    let form: ElicitationForm;
    try {
      form = toElicitationForm(request.requestedSchema);
    } catch (error) {
      if (error instanceof ElicitationRefusedError) {
        throw acp.RequestError.invalidParams({}, error.message);
      }
      throw error;
    }

    this.noteAgentWork();
    return this.elicitations(
      {
        toolCallId: request.toolCallId ?? null,
        message: clipElicitationMessage(request.message),
        form,
      },
      signal,
    );
  }

  private toolDraft: {
    toolCallId: string;
    block: string | null;
    status: acp.ToolCallStatus | null;
    held: Extract<SessionEvent, { type: "tool_call_update" }> | null;
  } | null = null;

  private flushToolDraft(): void {
    const draft = this.toolDraft;
    if (draft?.held == null) return;
    const event = draft.held;
    draft.held = null;
    this.queue.push(event);
  }

  private holdsToolDraft(event: Extract<SessionEvent, { type: "tool_call_update" }>): boolean {
    if (event.content?.length !== 1) return false;
    const block = event.content[0];
    if (block === undefined) return false;
    if (event.title !== null || event.rawInput !== null) return false;
    if (event.locations.length > 0 || event.images !== null) return false;
    const draft = this.toolDraft;
    if (draft === null || draft.block === null || draft.toolCallId !== event.toolCallId) return false;
    if (event.status !== draft.status) return false;
    if (block.length <= draft.block.length || !block.startsWith(draft.block)) return false;
    draft.block = block;
    draft.held = event;
    return true;
  }

  private onUpdate(notification: acp.SessionNotification, delegatedBy: string | null = null): void {
    const update = notification.update;
    if (delegatedBy !== null && update.sessionUpdate !== "tool_call" && update.sessionUpdate !== "tool_call_update") return;
    if (update.sessionUpdate !== "tool_call_update") this.flushToolDraft();
    if (ASYNC_TASK_UPDATES.includes(update.sessionUpdate)) {
      const edge = readAsyncTaskEdge(update);
      if (edge !== null) this.applyAsyncTaskEdge(edge);
      return;
    }
    switch (update.sessionUpdate) {
      case "agent_message_chunk":
      case "agent_thought_chunk":
      case "user_message_chunk": {
        const notice =
          update.sessionUpdate === "agent_message_chunk" &&
          this.agentNumbersMessages &&
          !(typeof update.messageId === "string" && update.messageId.length > 0);
        if (update.sessionUpdate !== "user_message_chunk" && !notice) this.noteAgentWork();
        const said = renderContentBlock(update.content);
        if (update.sessionUpdate === "agent_message_chunk" && said !== "") this.spokeThisTurn = true;
        this.queue.push({
          type: "text",
          role: update.sessionUpdate === "user_message_chunk" ? "user" : "agent",
          thought: update.sessionUpdate === "agent_thought_chunk",
          text: notice && said.startsWith(TASK_STOPPED_PREFIX) ? TASK_STOPPED_TEXT : said,
          messageId: this.messageIdFor(update.messageId),
        });
        return;
      }

      case "session_info_update": {
        const failure = readSessionFailure(update._meta);
        if (failure === null) this.queue.push({ type: "other", sessionUpdate: update.sessionUpdate, raw: update });
        else if (failure.severity === "warning") this.queue.push({ type: "agent_log", line: failure.title });
        else this.pushFailure(failure);
        return;
      }

      case "tool_call": {
        this.spokeThisTurn = true;
        const toolCallId = boundToolCallId(update.toolCallId);
        const lineage =
          delegatedBy === null
            ? toolCallLineage(update)
            : { parentToolCallId: delegatedBy === update.toolCallId ? null : delegatedBy, subagent: false };
        if (delegatedBy !== null) this.noteDelegatedCall(update.toolCallId);
        else this.noteOwnCall(update.toolCallId, update);
        if (lineage.parentToolCallId === null) this.noteAgentWork();
        this.queue.push({
          type: "tool_call",
          toolCallId,
          title: update.title,
          kind: update.kind ?? "other",
          status: update.status ?? "pending",
          locations: toLocations(update.locations),
          rawInput: update.rawInput ?? null,
          ...lineage,
          ...(delegatedBy === null && endsDelegation(update, lineage) ? { endsDelegation: true } : {}),
        });
        this.emitDiffs(toolCallId, update.content);
        return;
      }

      case "tool_call_update": {
        const images: StoredFileRef[] = [];
        const content =
          toolOutput(update.content, this.keepImage, images) ?? rawToolOutput(update.rawOutput);
        const toolCallId = boundToolCallId(update.toolCallId);
        if (delegatedBy === null) this.noteOwnCall(update.toolCallId, update);
        if (update.status === "completed" || update.status === "failed") this.endOwnCall(toolCallId);
        const event: Extract<SessionEvent, { type: "tool_call_update" }> = {
          type: "tool_call_update",
          toolCallId,
          title: update.title ?? null,
          status: update.status ?? null,
          locations: toLocations(update.locations),
          rawInput: update.rawInput ?? null,
          content,
          images: images.length === 0 ? null : images,
          parentToolCallId:
            delegatedBy !== null && delegatedBy !== update.toolCallId
              ? delegatedBy
              : toolCallLineage(update).parentToolCallId,
          backgrounded: readBackgroundedMarker(update._meta) || launchedInBackground(update),
        };
        if (event.parentToolCallId === null) this.noteAgentWork();
        if (update.content?.length === 1 && this.holdsToolDraft(event)) return;
        this.flushToolDraft();
        this.queue.push(event);
        this.toolDraft = {
          toolCallId: event.toolCallId,
          block: event.content?.length === 1 ? (event.content[0] ?? null) : null,
          status: event.status,
          held: null,
        };
        this.emitDiffs(toolCallId, update.content);
        return;
      }

      case "plan":
        this.noteAgentWork();
        this.queue.push({ type: "plan", entries: update.entries });
        return;

      case "current_mode_update":
        this.updateConfig({ currentModeId: update.currentModeId });
        return;

      case "config_option_update":
        this.updateConfig({ options: this.carryEffort(toConfigOptions(update.configOptions)) });
        this.refreshEffort();
        return;

      case "available_commands_update":
        this.updateCommands(toCommands(update.availableCommands));
        return;

      case "usage_update":
        this.updateUsage(update);
        if (marksCycleEnd(update._meta)) {
          this.marksCycleEnds = true;
          this.setUnprompted(null);
        }
        return;

      default:
        this.queue.push({
          type: "other",
          sessionUpdate: update.sessionUpdate,
          raw: update,
        });
    }
  }

  private pushFailure({ id, category, severity, title, actions }: SessionFailure): void {
    const event: SessionEvent = { type: "error", message: title, data: { data: { sessionFailure: { id, category, severity, actions } } } };
    this.notEnding.add(event);
    this.queue.push(event);
  }

  private async onPermission(
    request: acp.RequestPermissionRequest,
    signal: AbortSignal,
  ): Promise<acp.RequestPermissionResponse> {
    const oversized =
      request.options.length > MAX_PERMISSION_OPTIONS ||
      request.options.some((option) => option.optionId.length > MAX_PERMISSION_OPTION_ID_CHARS);
    if (oversized) {
      throw acp.RequestError.invalidParams(
        `this client renders at most ${MAX_PERMISSION_OPTIONS} permission options, ` +
          `each with an optionId of at most ${MAX_PERMISSION_OPTION_ID_CHARS} characters`,
      );
    }

    const options: PermissionOptionSummary[] = request.options.map((option) => ({
      optionId: option.optionId,
      name: option.name,
      kind: option.kind,
    }));
    const title = request.toolCall.title ?? request.toolCall.toolCallId;
    const weight = jsonBytes(title) + jsonBytes(options);
    if (weight > MAX_PERMISSION_SNAPSHOT_BYTES) {
      throw acp.RequestError.invalidParams(
        `a permission's title and options come to at most ${MAX_PERMISSION_SNAPSHOT_BYTES} bytes, ` +
          `and this one is ${weight}`,
      );
    }
    const choice =
      request.options.find((option) => option.kind === "allow_once") ??
      request.options.find((option) => option.kind === "allow_always") ??
      null;

    this.noteAgentWork();
    const asked = boundToolCallId(request.toolCall.toolCallId);
    const delegated = this.delegatedCalls.has(asked);
    if (!delegated) this.noteOwnCall(request.toolCall.toolCallId, request.toolCall, true);
    if (this.draftOnly) {
      const own = !delegated && this.draftCalls.has(asked) ? request.options.find((option) => option.kind === "allow_once") : undefined;
      const pick = own ?? request.options.find((option) => option.kind === "reject_once") ?? request.options.find((option) => option.kind === "reject_always") ?? null;
      this.queue.push({ type: "permission_request", permissionId: null, toolCallId: asked, title, options, decision: pick?.optionId ?? null });
      return pick === null ? { outcome: { outcome: "cancelled" } } : { outcome: { outcome: "selected", optionId: pick.optionId } };
    }
    const file = this.sentFileCalls.get(asked);
    const own =
      choice?.kind === "allow_once" &&
      !delegated &&
      (this.posedCalls.has(asked) || (this.agent !== "claude" && file?.vouched === true && !file.ended));
    if (this.permissions && choice && !own) {
      return this.permissions(
        {
          toolCallId: request.toolCall.toolCallId,
          title,
          options,
          rawInput: request.toolCall.rawInput ?? null,
          content: request.toolCall.content ?? null,
        },
        signal,
      );
    }

    this.queue.push({
      type: "permission_request",
      permissionId: null,
      toolCallId: asked,
      title,
      options,
      decision: choice?.optionId ?? null,
    });

    if (!choice) return { outcome: { outcome: "cancelled" } };
    return { outcome: { outcome: "selected", optionId: choice.optionId } };
  }

  private async onReadTextFile(
    request: acp.ReadTextFileRequest,
  ): Promise<acp.ReadTextFileResponse> {
    if (this.draftOnly) throw acp.RequestError.invalidParams("this conversation reads no files");
    const path = request.path;

    let content: string;
    try {
      content = await readFile(path, "utf8");
    } catch (error) {
      throw acp.RequestError.resourceNotFound(
        `${request.path}: ${describeError(error)}`,
      );
    }

    if (request.line == null && request.limit == null) return { content };

    const lines = content.split("\n");
    const start = Math.max((request.line ?? 1) - 1, 0);
    const end = request.limit == null ? lines.length : start + request.limit;
    return { content: lines.slice(start, end).join("\n") };
  }

  private async onWriteTextFile(
    request: acp.WriteTextFileRequest,
  ): Promise<acp.WriteTextFileResponse> {
    if (this.draftOnly) throw acp.RequestError.invalidParams("this conversation writes no files");
    const path = request.path;

    const oldText = await readFile(path, "utf8").catch(() => null);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, request.content, "utf8");

    this.queue.push({
      type: "file_change",
      path,
      oldText,
      newText: request.content,
      source: "fs_write",
      toolCallId: null,
    });
    return {};
  }

  private emitDiffs(
    toolCallId: string,
    content: acp.ToolCallContent[] | null | undefined,
  ): void {
    const diffs = (content ?? []).filter((item) => item.type === "diff");
    if (diffs.length === 0 || this.diffedToolCalls.has(toolCallId)) return;
    this.diffedToolCalls.add(toolCallId);

    for (const item of diffs) {
      this.queue.push({
        type: "file_change",
        path: item.path,
        oldText: item.oldText ?? null,
        newText: item.newText,
        source: "diff",
        toolCallId,
      });
    }
  }

  private waitForTurnToSettle(timeoutMs: number): Promise<boolean> {
    return this.waitUntil(() => !this.turnActive, timeoutMs);
  }

  private waitUntil(done: () => boolean, timeoutMs: number): Promise<boolean> {
    return new Promise((resolve) => {
      const started = Date.now();
      const tick = () => {
        if (done()) {
          resolve(true);
          return;
        }
        if (Date.now() - started >= timeoutMs) {
          resolve(false);
          return;
        }
        setTimeout(tick, 25);
      };
      tick();
    });
  }
}

const CLOSED: SessionEvent = Object.freeze({
  type: "error",
  message: "session closed",
  data: null,
});

export function isSessionClosed(event: SessionEvent): boolean {
  return event === CLOSED;
}

class EventQueue {
  private readonly buffered: SessionEvent[] = [];
  private waiting: ((event: SessionEvent | null) => void) | null = null;
  private closed = false;
  private reader = 0;
  private turnHolds = false;

  claimForTurn(): number {
    if (this.turnHolds) throw new Error("a turn already holds this session's events");
    this.turnHolds = true;
    return this.handover();
  }

  claimForIdle(): number | null {
    if (this.turnHolds) return null;
    return this.handover();
  }

  release(claim: number): void {
    if (claim !== this.reader) return;
    this.turnHolds = false;
  }

  private handover(): number {
    this.reader += 1;
    const displaced = this.waiting;
    this.waiting = null;
    displaced?.(null);
    return this.reader;
  }

  push(event: SessionEvent): void {
    if (this.closed) return;
    if (this.waiting) {
      const resolve = this.waiting;
      this.waiting = null;
      resolve(event);
      return;
    }
    this.buffered.push(event);
    if (this.buffered.length <= MAX_BUFFERED_EVENTS) return;

    const droppable = this.buffered.findIndex(
      (candidate) => candidate.type === "agent_log" || candidate.type === "other",
    );
    if (droppable >= 0) {
      this.buffered.splice(droppable, 1);
      return;
    }
    this.buffered.shift();
    this.buffered.push({
      type: "error",
      message: "event dropped: session queue overflow",
      data: null,
    });
  }

  next(claim: number): Promise<SessionEvent | null> {
    if (claim !== this.reader) return Promise.resolve(null);
    const buffered = this.buffered.shift();
    if (buffered) return Promise.resolve(buffered);
    if (this.closed) return Promise.resolve(CLOSED);
    return new Promise((resolve) => {
      this.waiting = resolve;
    });
  }

  close(): void {
    this.closed = true;
    const resolve = this.waiting;
    this.waiting = null;
    resolve?.(CLOSED);
  }
}

function withTimeout(promise: Promise<unknown>, timeoutMs: number): Promise<void> {
  const settled = promise.then(
    () => undefined,
    () => undefined,
  );
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs);
  });
  return Promise.race([settled, expired]).finally(() => clearTimeout(timer));
}

function withDeadline<T>(promise: Promise<T>, timeoutMs: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} did not answer within ${timeoutMs / 1000}s`)), timeoutMs);
  });
  return Promise.race([promise, expired]).finally(() => clearTimeout(timer));
}

function withAbandonableDeadline<T>(
  send: (options: acp.SendRequestOptions) => Promise<T>,
  timeoutMs: number,
  what: string,
): Promise<T> {
  const abandon = new AbortController();
  const sent = send({ cancellationSignal: abandon.signal });
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      abandon.abort();
      reject(new Error(`${what} did not answer within ${timeoutMs / 1000}s`));
    }, timeoutMs);
  });
  return Promise.race([sent, expired]).finally(() => clearTimeout(timer));
}

function hasRpcCode(error: unknown, code: number): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: unknown }).code === code
  );
}

export function isAuthRequiredMessage(message: string): boolean {
  return /authentication required/i.test(message);
}

function isAuthRequired(error: unknown): boolean {
  return hasRpcCode(error, AUTH_REQUIRED);
}

function toLocations(
  locations: acp.ToolCallLocation[] | null | undefined,
): FileLocation[] {
  return (locations ?? []).slice(0, MAX_TOOL_LOCATIONS).map((location) => ({
    path: clip(location.path, MAX_TOOL_LOCATION_CHARS),
    line: location.line ?? null,
  }));
}

function boundToolCallId(id: string): string {
  return clip(id, MAX_PARENT_ID_CHARS);
}

function mcpServersOf(options: SessionOptions, client: AcpClient, bearer: McpBearer | null): acp.McpServer[] {
  const capabilities = client.initializeResult.agentCapabilities?.mcpCapabilities ?? {};
  return options.mcpServers?.(capabilities, { bearer, gone: client.closed }) ?? [];
}

function mcpBearerOf(options: SessionOptions, config: AgentLaunchConfig): McpBearer | null {
  if (options.mcpServers == null || config.mcpBearerEnv === undefined) return null;
  return { env: config.mcpBearerEnv, token: randomBytes(32).toString("base64url") };
}

interface OwnToolCall {
  tool: string;
  args: Record<string, unknown> | null;
  vouched: boolean;
}

function ownToolCall(agent: string, update: { rawInput?: unknown; _meta?: unknown }): OwnToolCall | "other" | null {
  const raw = recordOf(update.rawInput);
  switch (agent) {
    case "cursor": {
      const call = readMcpToolCall(update.rawInput);
      if (call === null) return null;
      if (call.server !== PEER_SERVER_NAME) return "other";
      return { tool: call.tool, args: recordOf(raw?.["args"]), vouched: true };
    }
    case "codex": {
      const server = raw?.["server"];
      const tool = raw?.["tool"];
      if (raw === null || typeof server !== "string" || typeof tool !== "string") return null;
      if (server !== PEER_SERVER_NAME) return "other";
      return { tool, args: recordOf(raw["arguments"]), vouched: true };
    }
    case "claude": {
      const name = claudeToolName(update);
      if (name === null) return null;
      const prefix = `mcp__${PEER_SERVER_NAME}__`;
      if (!name.startsWith(prefix)) return "other";
      return { tool: name.slice(prefix.length), args: raw, vouched: true };
    }
    case "grok": {
      if (raw === null) return null;
      const name = raw["tool_name"];
      const prefix = `${PEER_SERVER_NAME}__`;
      if (typeof name !== "string" || !name.startsWith(prefix)) return "other";
      if (Object.keys(raw).some((key) => key !== "tool_name" && key !== "tool_input" && key !== "variant")) return "other";
      if (raw["variant"] !== undefined && raw["variant"] !== "UseTool") return "other";
      return { tool: name.slice(prefix.length), args: recordOf(raw["tool_input"]), vouched: raw["variant"] === "UseTool" };
    }
    default:
      return null;
  }
}

function recordOf(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function sessionMetaOf(options: SessionOptions): Record<string, unknown> | undefined {
  return sessionMetaFor(options.agent, { ultracode: options.ultracode === true, elicitation: options.elicitations != null, cwd: options.cwd, ...(options.draftOnly === true ? { draftOnly: true } : {}) });
}

async function pinNativeModel(session: Session, options: SessionOptions): Promise<string | null> {
  const model = options.model ?? null;
  const system = options.system ?? null;
  if (model === null || model === "") return null;
  const machine = options.machine ?? BUILTIN_CATALOGUE;
  const spec = system === null ? null : machine.system(system);
  if (system !== null && spec === null) {
    return machine.systemState(system) === "disabled"
      ? `This session's provider comes from a plugin that is switched off on this machine.`
      : `This session's provider is no longer on this machine.`;
  }
  let wanted: string;
  if (spec !== null && spec.nativeHarness !== options.agent) {
    const door = doorOf(options.agent);
    if (door?.via !== "spawn") return null;
    wanted = door.held(model);
  } else {
    const prefix = spec?.nativeModelPrefix ?? null;
    wanted = prefix === null || model.startsWith(prefix) ? model : `${prefix}${model}`;
  }

  const option = session.modelOption;
  if (option === null) return `${options.agent} offers no choice of model on this machine.`;
  if (option.value === wanted || resolvedRow(option.choices.filter((one) => one.value === option.value), wanted) !== null) return null;
  const value = option.choices.some((one) => one.value === wanted) ? wanted : resolvedRow(option.choices, wanted);
  if (value === null) {
    const names = option.choices.map((one) => one.value);
    const shown = names.slice(0, MODEL_NAMES_IN_PIN_REFUSAL).join(", ");
    const rest =
      names.length > MODEL_NAMES_IN_PIN_REFUSAL ? `, and ${names.length - MODEL_NAMES_IN_PIN_REFUSAL} more` : "";
    return (
      `${options.agent} has no model called ${JSON.stringify(wanted)}` +
      `${names.length === 0 ? "" : ` — it offers ${shown}${rest}`}.`
    );
  }
  await session.setConfigOption(option.id, value);
  const now = session.modelOption?.value;
  if (now !== value) return `${options.agent} was asked for ${JSON.stringify(wanted)} and stayed on ${JSON.stringify(now ?? "")}.`;
  return null;
}

const MODEL_NAMES_IN_PIN_REFUSAL = 8;

const MAX_ERROR_DETAIL_CHARS = 500;

function describeTurnError(error: unknown): string {
  const said = describeError(error);
  if (!(error instanceof acp.RequestError)) return said;
  const data: unknown = error.data;
  const detail =
    typeof data === "string" ? data : typeof (data as { message?: unknown } | null)?.message === "string" ? (data as { message: string }).message : null;
  if (detail === null || detail.trim() === "" || said.includes(detail)) return said;
  const line = detail.replace(/\s+/g, " ").trim();
  return `${said}: ${line.length <= MAX_ERROR_DETAIL_CHARS ? line : `${line.slice(0, MAX_ERROR_DETAIL_CHARS)}…`}`;
}

async function launchThroughDoor(
  options: SessionOptions,
  runtime: SessionRuntime,
  config: AgentLaunchConfig,
  bearer: McpBearer | null,
  pairing: boolean,
  fileIo: boolean,
): Promise<AcpClient> {
  const door = openSpawnDoor(options, runtime);
  let client: AcpClient;
  try {
    client = await AcpClient.launch(
      config,
      await runtime.launch(options.agent, { ...spawnEnvOf(options, bearer), ...door?.env }, pairing, options.cwd, options.launch),
      {
        fileIo,
        elicitation: options.elicitations != null,
        authMethod: runtime.authMethod(options.agent, pairing),
      },
    );
  } catch (error) {
    door?.close();
    throw error;
  }
  if (door !== null) void client.closed.then(door.close, door.close);
  return client;
}

function openSpawnDoor(options: SessionOptions, runtime: SessionRuntime): { env: NodeJS.ProcessEnv; close(): void } | null {
  const system = options.system ?? null;
  const door = doorOf(options.agent);
  if (system === null || door?.via !== "spawn") return null;
  const machine = options.machine ?? BUILTIN_CATALOGUE;
  const route = routeFor(options.agent, system, null, machine);
  if (route.kind === "native") return null;
  if (route.kind === "refused") throw new SystemRoutingError(route.why);
  const displayName = machine.system(system)?.displayName ?? system;
  const model = options.model ?? "";
  if (model === "") throw new SystemRoutingError(`This session names no ${displayName} model to run.`);
  const missing = runtime.systemMissing(system);
  if (missing !== null) throw new SystemRoutingError(missing);
  const grant = runtime.openRoute({
    system,
    model,
    inbound: route.protocol,
    outbound: route.outbound,
  });
  if (grant === null) {
    throw new SystemRoutingError(
      `${displayName} is reached through this machine's model gateway, which is switched off in its configuration.`,
    );
  }
  try {
    const env = door.prepare({
      origin: grant.origin,
      bearer: grant.bearer,
      model,
      protocol: route.protocol,
      home: runtime.doorHome(options.agent, door.home === "session" ? (options.sessionKey ?? null) : null),
    });
    return { env, close: grant.close };
  } catch (error) {
    grant.close();
    throw new SystemRoutingError(`This agent could not be pointed at ${displayName}: ${describeError(error)}`);
  }
}

function spawnEnvOf(options: SessionOptions, bearer: McpBearer | null): NodeJS.ProcessEnv {
  const held = bearer === null ? {} : { [bearer.env]: bearer.token };
  const system = options.system ?? null;
  const model = options.model ?? null;
  if (system === null || model === null || model === "") return held;
  return { ...routedModelEnv(options.agent, system, model, options.machine ?? BUILTIN_CATALOGUE), ...held };
}

async function applySystem(
  client: AcpClient,
  options: SessionOptions,
  runtime: SessionRuntime,
): Promise<boolean> {
  const system = options.system ?? null;
  if (system === null) return false;
  const machine = options.machine ?? BUILTIN_CATALOGUE;
  const spec = machine.system(system);
  if (spec === null) {
    throw new SystemRoutingError(
      machine.systemState(system) === "disabled"
        ? `This session's provider comes from a plugin that is switched off on this machine.`
        : `This session's provider is no longer on this machine.`,
    );
  }
  if (spec.nativeHarness === options.agent) return false;
  const door = doorOf(options.agent);
  if (door?.via === "spawn") return true;

  const routing = await client.routing();
  const route = routeFor(options.agent, system, routing, machine);
  if (route.kind === "refused") throw new SystemRoutingError(route.why);
  if (route.kind !== "routed" || routing === null) {
    throw new SystemRoutingError(`${spec.displayName} cannot be reached from this agent.`);
  }

  const missing = runtime.systemMissing(system);
  if (missing !== null) throw new SystemRoutingError(missing);

  let pointing: { baseUrl: string; headers: Record<string, string> };
  if (route.via === "gateway") {
    const grant = runtime.openRoute({
      system,
      model: options.model == null || options.model === "" ? null : options.model,
      inbound: route.protocol,
      outbound: route.outbound,
    });
    if (grant === null) {
      throw new SystemRoutingError(
        `${spec.displayName} is reached through this machine's model gateway, which is switched off in its configuration.`,
      );
    }
    void client.closed.then(grant.close, grant.close);
    pointing = { baseUrl: grant.origin, headers: door?.via === "providers-set" ? door.grantHeaders(grant.bearer) : {} };
  } else {
    pointing = { baseUrl: route.outbound.baseUrl, headers: routingHeaders(system, runtime.systemSecret(system) ?? "", machine) };
  }

  try {
    await withDeadline(
      client.setProvider({ providerId: routing.providerId, apiType: route.apiType, ...pointing }),
      SET_CONFIG_TIMEOUT_MS,
      "providers/set",
    );
  } catch (error) {
    throw new SystemRoutingError(
      `${client.config.displayName} refused to route to ${spec.displayName}: ` +
        `${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return true;
}

function metaParam(meta: Record<string, unknown> | undefined): { _meta?: Record<string, unknown> } {
  return meta === undefined ? {} : { _meta: meta };
}

const MAX_CONFIG_OPTIONS = 32;
const MAX_CONFIG_MODES = 32;
const MAX_CONFIG_CHOICES = 2048;
const MAX_CONFIG_ID_CHARS = 256;
const MAX_CONFIG_NAME_CHARS = 256;
const MAX_CONFIG_DESCRIPTION_CHARS = 512;
const MAX_CONFIG_BYTES = 256 * 1024;

function headChoices(option: AgentConfigOption, keep: number): AgentConfigOption {
  const head = option.choices.slice(0, keep);
  if (head.length > 0 && !head.some((choice) => choice.value === option.value)) {
    const selected = option.choices.find((choice) => choice.value === option.value);
    if (selected !== undefined) head[head.length - 1] = selected;
  }
  return { ...option, choices: head, truncated: true };
}

function fitConfigBytes(options: AgentConfigOption[]): AgentConfigOption[] {
  let out = options;
  while (jsonBytes(out) > MAX_CONFIG_BYTES) {
    let widest: AgentConfigOption | null = null;
    for (const option of out) {
      if (option.choices.length > 1 && (widest === null || option.choices.length > widest.choices.length)) {
        widest = option;
      }
    }
    if (widest === null) return out;
    const target = widest;
    out = out.map((option) => (option === target ? headChoices(option, option.choices.length >> 1) : option));
  }
  return out;
}

function toModes(modes: acp.SessionModeState | null | undefined): AgentModes | null {
  if (modes == null) return null;
  if (modes.currentModeId.length > MAX_CONFIG_ID_CHARS) return null;
  return {
    current: modes.currentModeId,
    available: modes.availableModes
      .filter((mode) => mode.id.length <= MAX_CONFIG_ID_CHARS)
      .slice(0, MAX_CONFIG_MODES)
      .map((mode) => ({
        id: mode.id,
        name: clip(mode.name, MAX_CONFIG_NAME_CHARS),
        description: mode.description == null ? null : clip(mode.description, MAX_CONFIG_DESCRIPTION_CHARS),
      })),
  };
}

function selectedDefaultEffort(options: readonly AgentConfigOption[]): AgentConfigOption | undefined {
  return options.find((option) => option.category === "thought_level" && option.kind === "select" && option.value === "default");
}

function modelValueOf(options: readonly AgentConfigOption[]): string | null {
  const model = options.find((option) => option.category === "model");
  return typeof model?.value === "string" ? model.value : null;
}

function withoutResolvedDefault(option: AgentConfigOption): AgentConfigOption {
  const { resolvedDefault: _dropped, ...rest } = option;
  return rest;
}

function toConfigOptions(options: acp.SessionConfigOption[] | null | undefined): AgentConfigOption[] {
  const bounded: AgentConfigOption[] = [];
  for (const option of options ?? []) {
    if (bounded.length >= MAX_CONFIG_OPTIONS) break;
    if (option.id.length > MAX_CONFIG_ID_CHARS) continue;
    if (typeof option.currentValue === "string" && option.currentValue.length > MAX_CONFIG_ID_CHARS) continue;
    const all = option.type === "select" ? toChoices(option.options) : [];
    const kept = all.filter((choice) => choice.value.length <= MAX_CONFIG_ID_CHARS);
    const flat: AgentConfigOption = {
      id: option.id,
      name: clip(option.name, MAX_CONFIG_NAME_CHARS),
      description: option.description == null ? null : clip(option.description, MAX_CONFIG_DESCRIPTION_CHARS),
      category: option.category == null ? null : clip(option.category, MAX_CONFIG_NAME_CHARS),
      kind: option.type,
      value: option.currentValue,
      choices: kept,
    };
    bounded.push(
      kept.length > MAX_CONFIG_CHOICES
        ? headChoices(flat, MAX_CONFIG_CHOICES)
        : kept.length === all.length
          ? flat
          : { ...flat, truncated: true },
    );
  }
  return fitConfigBytes(bounded);
}

const MAX_MESSAGE_ID_CHARS = 256;

export function toCommands(list: acp.AvailableCommand[] | null | undefined): AgentCommands {
  const commands: AgentCommand[] = [];
  const seen = new Set<string>();
  let dropped = 0;

  for (const entry of list ?? []) {
    const name = typeof entry?.name === "string" ? entry.name.trim() : "";
    if (name.length === 0 || name.length > MAX_COMMAND_NAME_CHARS || seen.has(name)) {
      dropped += 1;
      continue;
    }
    if (commands.length >= MAX_AGENT_COMMANDS) {
      dropped += 1;
      continue;
    }
    seen.add(name);
    const hint = entry.input?.hint;
    commands.push({
      name,
      description: clip(typeof entry.description === "string" ? entry.description : "", MAX_COMMAND_DESCRIPTION_CHARS),
      hint: typeof hint === "string" && hint.length > 0 ? clip(hint, MAX_COMMAND_HINT_CHARS) : null,
    });
  }

  return { commands, dropped };
}

export class ElicitationRefusedError extends Error {}

export function clipElicitationMessage(message: string): string {
  if (typeof message !== "string") return "";
  return clip(message, MAX_ELICITATION_MESSAGE_CHARS);
}

export function toElicitationForm(schema: acp.ElicitationSchema | null | undefined): ElicitationForm {
  const properties = schema?.properties ?? {};
  const required = new Set(Array.isArray(schema?.required) ? schema.required : []);
  const fields: ElicitationField[] = [];

  for (const [key, property] of Object.entries(properties)) {
    if (fields.length >= MAX_ELICITATION_FIELDS) {
      throw new ElicitationRefusedError(
        `this client renders at most ${MAX_ELICITATION_FIELDS} form fields`,
      );
    }
    fields.push(toElicitationField(key, property, required.has(key)));
  }

  const keys = new Set(fields.map((field) => field.key));
  for (const field of fields) {
    if (field.alternativeTo === null) continue;
    if (field.alternativeTo === field.key || !keys.has(field.alternativeTo)) field.alternativeTo = null;
  }

  const form: ElicitationForm = { fields };
  if (jsonBytes(form) > MAX_ELICITATION_FORM_BYTES) {
    throw new ElicitationRefusedError(
      `this form is larger than the ${MAX_ELICITATION_FORM_BYTES} bytes this client will carry`,
    );
  }
  return form;
}

function customAnswerFor(property: acp.ElicitationPropertySchema): string | null {
  const meta = (property as Record<string, unknown>)["_meta"];
  if (meta === null || typeof meta !== "object") return null;
  const claims = meta as Record<string, unknown>;
  for (const [name, marker] of [
    ["_askUserQuestionCustomAnswer", "isCustomAnswer"],
    ["codex", "isOtherAnswer"],
  ] as const) {
    const claim = claims[name];
    if (claim === null || typeof claim !== "object") continue;
    const { questionId, ...rest } = claim as Record<string, unknown>;
    if (rest[marker] !== true || typeof questionId !== "string") continue;
    const key = questionId.trim();
    if (key !== "") return key;
  }
  return null;
}

function toElicitationField(
  key: string,
  property: acp.ElicitationPropertySchema,
  required: boolean,
): ElicitationField {
  const base = {
    key,
    title: textOrNull(property.title),
    description: textOrNull(property.description),
    required,
    alternativeTo: customAnswerFor(property),
  };

  const raw = property as Record<string, unknown>;

  switch (property.type) {
    case "string": {
      const format = raw["format"];
      return {
        ...base,
        kind: "string",
        options: emptyToNull(toElicitationOptions(raw["oneOf"], raw["enum"])),
        min: numberOrNull(raw["minLength"]),
        max: numberOrNull(raw["maxLength"]),
        format: typeof format === "string" && FORMATS.has(format) ? (format as ElicitationField["format"]) : null,
        default: typeof raw["default"] === "string" ? (raw["default"] as string) : null,
      };
    }

    case "number":
    case "integer":
      return {
        ...base,
        kind: property.type,
        options: null,
        min: numberOrNull(raw["minimum"]),
        max: numberOrNull(raw["maximum"]),
        format: null,
        default: typeof raw["default"] === "number" ? (raw["default"] as number) : null,
      };

    case "boolean":
      return {
        ...base,
        kind: "boolean",
        options: null,
        min: null,
        max: null,
        format: null,
        default: typeof raw["default"] === "boolean" ? (raw["default"] as boolean) : null,
      };

    case "array": {
      const items = (raw["items"] ?? {}) as Record<string, unknown>;
      const options = toElicitationOptions(items["anyOf"], items["enum"]);
      if (options === null || options.length === 0) {
        throw new ElicitationRefusedError(
          `field ${JSON.stringify(key)} is a list with no choices, which this client cannot draw`,
        );
      }
      return {
        ...base,
        kind: "multi_select",
        options,
        min: numberOrNull(items["minItems"] ?? raw["minItems"]),
        max: numberOrNull(items["maxItems"] ?? raw["maxItems"]),
        format: null,
        default: Array.isArray(raw["default"])
          ? (raw["default"] as unknown[]).filter((entry): entry is string => typeof entry === "string")
          : null,
      };
    }

    default:
      throw new ElicitationRefusedError(
        `field ${JSON.stringify(key)} has type ${JSON.stringify(property.type)}, which this client cannot draw`,
      );
  }
}

function emptyToNull(options: ElicitationOption[] | null): ElicitationOption[] | null {
  return options === null || options.length === 0 ? null : options;
}

function toElicitationOptions(titled: unknown, bare: unknown): ElicitationOption[] | null {
  const source: ElicitationOption[] = [];
  if (Array.isArray(titled)) {
    for (const raw of titled) {
      const entry = (raw ?? {}) as Record<string, unknown>;
      if (typeof entry["const"] !== "string") continue;
      const value = entry["const"];
      const title = entry["title"];
      source.push({
        value,
        label: typeof title === "string" && title.length > 0 ? title : value,
        description: textOrNull(entry["description"]),
      });
    }
  } else if (Array.isArray(bare)) {
    for (const value of bare) {
      if (typeof value !== "string") continue;
      source.push({ value, label: value, description: null });
    }
  } else {
    return null;
  }

  const options: ElicitationOption[] = [];
  const seen = new Set<string>();
  for (const option of source) {
    if (option.value.length > MAX_ELICITATION_VALUE_CHARS) {
      throw new ElicitationRefusedError(
        `an option value is longer than the ${MAX_ELICITATION_VALUE_CHARS} characters this client will carry`,
      );
    }
    if (seen.has(option.value)) continue;
    if (options.length >= MAX_ELICITATION_OPTIONS) {
      throw new ElicitationRefusedError(
        `this client renders at most ${MAX_ELICITATION_OPTIONS} choices per field`,
      );
    }
    seen.add(option.value);
    options.push(option);
  }
  return options;
}

const FORMATS = new Set(["email", "uri", "date", "date-time"]);

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function toChoices(options: acp.SessionConfigSelectOptions): AgentConfigChoice[] {
  const choices: AgentConfigChoice[] = [];
  for (const entry of options) {
    if ("group" in entry) {
      for (const option of entry.options) choices.push(toChoice(option, entry.name));
    } else {
      choices.push(toChoice(entry, null));
    }
  }
  return choices;
}

function toChoice(option: acp.SessionConfigSelectOption, group: string | null): AgentConfigChoice {
  const resolved = option._meta?.[RESOLVED_MODEL_META];
  return {
    ...(typeof resolved === "string" && resolved.length <= MAX_CONFIG_ID_CHARS ? { resolved } : {}),
    value: option.value,
    name: clip(option.name, MAX_CONFIG_NAME_CHARS),
    description: option.description == null ? null : clip(option.description, MAX_CONFIG_DESCRIPTION_CHARS),
    group: group === null ? null : clip(group, MAX_CONFIG_NAME_CHARS),
  };
}

function renderContentBlock(
  block: acp.ContentBlock,
  keep?: (mime: string, data: string) => StoredFileRef | null,
  kept?: StoredFileRef[],
): string {
  switch (block.type) {
    case "text":
      return block.text;
    case "resource_link":
      return `[resource_link ${block.uri}]`;
    case "resource":
      return `[resource ${block.resource.uri}]`;
    case "image": {
      const ref = keep?.(block.mimeType, block.data) ?? null;
      if (ref === null) return "[image]";
      kept?.push(ref);
      return "";
    }
    default:
      return `[${block.type}]`;
  }
}

function toolOutput(
  content: acp.ToolCallContent[] | null | undefined,
  keep?: (mime: string, data: string) => StoredFileRef | null,
  kept?: StoredFileRef[],
): string[] | null {
  if (!content || content.length === 0) return null;
  const blocks: string[] = [];
  let remaining = MAX_TOOL_OUTPUT_BYTES;
  let images = 0;
  for (const item of content) {
    if (item.type !== "content") continue;
    if (item.content.type === "image" && images >= MAX_IMAGES_PER_UPDATE) continue;
    const before = kept?.length ?? 0;
    const text = renderContentBlock(item.content, keep, kept);
    images += (kept?.length ?? 0) - before;
    if (text.length === 0) continue;
    if (remaining <= 0) {
      blocks.push(`…[truncated: tool output exceeded ${MAX_TOOL_OUTPUT_BYTES} bytes]`);
      break;
    }
    blocks.push(clip(text, remaining));
    remaining -= text.length;
  }
  return blocks.length > 0 ? blocks : null;
}

function rawToolOutput(rawOutput: unknown): string[] | null {
  if (rawOutput === null || typeof rawOutput !== "object" || Array.isArray(rawOutput)) return null;
  const formatted = (rawOutput as Record<string, unknown>)["formatted_output"];
  if (typeof formatted !== "string") return null;
  const text = formatted.trim();
  if (text.length === 0) return null;
  return [clip(text, MAX_TOOL_OUTPUT_BYTES)];
}
