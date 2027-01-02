import type { Readable as NodeReadable } from "node:stream";
import { PassThrough, Readable, Writable } from "node:stream";
import { StringDecoder } from "node:string_decoder";
import * as acp from "@agentclientprotocol/sdk";
import type { AgentHandle, AgentProcess } from "../runtime/types.js";
import type { AgentLaunchConfig } from "./agents.js";
import type { AgentRouting } from "./systems.js";
import { ASYNC_TASK_MARKER, ASYNC_TASK_UPDATES, agentAdvertisesAsyncTasks } from "./asynctasks.js";
import { airCapability } from "./sessionfailure.js";
import {
  CURSOR_ASK_QUESTION,
  CURSOR_CREATE_PLAN,
  CURSOR_GENERATE_IMAGE,
  CURSOR_SUBAGENT_UPDATES,
  CURSOR_TASK,
  CURSOR_UPDATE_TODOS,
  clientMetaFor,
  parseImageRequest,
  parsePlanRequest as parseCursorPlanRequest,
  parseQuestionRequest as parseCursorQuestionRequest,
  parseTodosRequest,
  readSubagentSpawn,
  type CursorImageRequest,
  type CursorPlanRequest,
  type CursorPlanResponse,
  type CursorQuestionRequest,
  type CursorQuestionResponse,
  type CursorTodosRequest,
} from "./cursor.js";
import {
  XAI_ASK_USER_QUESTION,
  XAI_EXIT_PLAN_MODE,
  XAI_MCP_ELICIT,
  XAI_SESSION_NOTIFICATION,
  parseMcpElicitRequest,
  parsePlanRequest,
  parseQuestionRequest,
  readInteractionResolved,
  type XaiMcpElicitRequest,
  type XaiMcpElicitResponse,
  type XaiPlanRequest,
  type XaiPlanResponse,
  type XaiQuestionRequest,
  type XaiQuestionResponse,
} from "./xai.js";

export interface SessionHandlers {
  onUpdate(notification: acp.SessionNotification): void;
  onDelegatedUpdate(notification: acp.SessionNotification, parentToolCallId: string): void;
  onPermission(
    request: acp.RequestPermissionRequest,
    signal: AbortSignal,
  ): Promise<acp.RequestPermissionResponse>;
  onReadTextFile(request: acp.ReadTextFileRequest): Promise<acp.ReadTextFileResponse>;
  onWriteTextFile(request: acp.WriteTextFileRequest): Promise<acp.WriteTextFileResponse>;
  onElicitation(
    request: ElicitationRequest,
    signal: AbortSignal,
  ): Promise<acp.CreateElicitationResponse>;
  onXaiQuestion(request: XaiQuestionRequest, signal: AbortSignal): Promise<XaiQuestionResponse>;
  onXaiPlan(request: XaiPlanRequest, signal: AbortSignal): Promise<XaiPlanResponse>;
  onXaiMcpElicit(request: XaiMcpElicitRequest, signal: AbortSignal): Promise<XaiMcpElicitResponse>;
  onXaiInteractionResolved(toolCallId: string): void;
  onCursorQuestion(request: CursorQuestionRequest, signal: AbortSignal): Promise<CursorQuestionResponse>;
  onCursorPlan(request: CursorPlanRequest, signal: AbortSignal): Promise<CursorPlanResponse>;
  onCursorTodos(request: CursorTodosRequest): void;
  onCursorImage(request: CursorImageRequest): void;
}

export type ElicitationRequest = acp.ElicitationFormMode &
  acp.ElicitationSessionScope & { message: string };

export type LogListener = (line: string) => void;

export type NotificationListener = (notification: acp.SessionNotification) => void;

export interface LaunchOptions {
  fileIo: boolean;
  elicitation: boolean;
  authMethod: string | null;
}

const HANDSHAKE_TIMEOUT_MS = 30_000;

const LIST_PROVIDERS_TIMEOUT_MS = 15_000;

const AUTHENTICATE_TIMEOUT_MS = 15_000;
const EXIT_GRACE_MS = 3_000;
const STDERR_RING_SIZE = 20;

const MAX_DELEGATED_SESSIONS = 256;

interface Delegation {
  root: string;
  parentToolCallId: string;
}

interface Router {
  sessions: Map<string, SessionHandlers>;
  delegations: Map<string, Delegation>;
  logListeners: Set<LogListener>;
  notificationListeners: Set<NotificationListener>;
  recentStderr: string[];
}

export class AcpClient {
  private closing: Promise<void> | null = null;

  private constructor(
    readonly config: AgentLaunchConfig,
    private readonly child: AgentProcess,
    private readonly connection: acp.ClientConnection,
    private readonly router: Router,
    readonly initializeResult: acp.InitializeResponse,
  ) {}

  get agent(): acp.ClientContext {
    return this.connection.agent;
  }

  get closed(): Promise<void> {
    return this.connection.closed;
  }

  static async launch(
    config: AgentLaunchConfig,
    child: AgentProcess,
    options: LaunchOptions,
  ): Promise<AcpClient> {
    const fileIo = options.fileIo;
    const elicitation = options.elicitation;
    const router: Router = {
      sessions: new Map(),
      delegations: new Map(),
      logListeners: new Set(),
      notificationListeners: new Set(),
      recentStderr: [],
    };

    pumpStderr(child.stderr, (line) => {
      router.recentStderr.push(line);
      if (router.recentStderr.length > STDERR_RING_SIZE) router.recentStderr.shift();
      for (const listener of router.logListeners) listener(line);
    });

    const deliver = (notification: acp.SessionNotification): void => {
      for (const listener of router.notificationListeners) {
        try {
          listener(notification);
        } catch {
          router.notificationListeners.delete(listener);
        }
      }
      const kind = (notification.update as { sessionUpdate?: unknown }).sessionUpdate;
      if (typeof kind === "string" && CURSOR_SUBAGENT_UPDATES.includes(kind)) {
        const spawn = readSubagentSpawn(notification.update);
        if (spawn === null) return;
        const root = router.delegations.get(notification.sessionId)?.root ?? notification.sessionId;
        router.delegations.delete(spawn.childSessionId);
        router.delegations.set(spawn.childSessionId, { root, parentToolCallId: spawn.parentToolCallId });
        while (router.delegations.size > MAX_DELEGATED_SESSIONS) {
          const oldest = router.delegations.keys().next().value;
          if (oldest === undefined) break;
          router.delegations.delete(oldest);
        }
        return;
      }
      const handlers = router.sessions.get(notification.sessionId);
      if (handlers !== undefined) {
        handlers.onUpdate(notification);
        return;
      }
      const delegation = router.delegations.get(notification.sessionId);
      if (delegation === undefined) return;
      router.sessions
        .get(delegation.root)
        ?.onDelegatedUpdate({ ...notification, sessionId: delegation.root }, delegation.parentToolCallId);
    };

    const stream = acp.ndJsonStream(
      Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
      Readable.toWeb(splitAsyncTaskUpdates(child.stdout, deliver)) as ReadableStream<Uint8Array>,
    );

    const route = <T>(sessionId: string, pick: (handlers: SessionHandlers) => T): T => {
      const home = router.delegations.get(sessionId)?.root;
      const handlers = router.sessions.get(sessionId) ?? (home === undefined ? undefined : router.sessions.get(home));
      if (!handlers) {
        throw acp.RequestError.invalidParams(
          { sessionId },
          `no session registered for ${sessionId}`,
        );
      }
      return pick(handlers);
    };

    const soleHandlers = (): SessionHandlers | null => {
      const [only, ...others] = router.sessions.values();
      return only === undefined || others.length > 0 ? null : only;
    };

    const sole = <T>(method: string, pick: (handlers: SessionHandlers) => T): T => {
      const only = soleHandlers();
      if (only === null) {
        throw acp.RequestError.invalidParams(
          { method },
          `${method} names no session and this process holds ${router.sessions.size}`,
        );
      }
      return pick(only);
    };

    const answerCursorPlan = async (params: unknown, signal: AbortSignal): Promise<CursorPlanResponse> => {
      let request: CursorPlanRequest;
      try {
        request = parseCursorPlanRequest(params);
      } catch {
        return { outcome: { outcome: "rejected" } };
      }
      const only = soleHandlers();
      if (only === null) return { outcome: { outcome: "cancelled" } };
      try {
        return await only.onCursorPlan(request, signal);
      } catch {
        return { outcome: { outcome: "rejected" } };
      }
    };

    const connection = acp
      .client({ name: "reemoat" })
      .onNotification(acp.methods.client.session.update, (ctx) => deliver(ctx.params))
      .onNotification(XAI_SESSION_NOTIFICATION, readInteractionResolved, (ctx) => {
        if (ctx.params === null) return;
        router.sessions.get(ctx.params.sessionId)?.onXaiInteractionResolved(ctx.params.toolCallId);
      })
      .onRequest(acp.methods.client.session.requestPermission, (ctx) =>
        route(ctx.params.sessionId, (h) => h.onPermission(ctx.params, ctx.signal)),
      )
      .onRequest(acp.methods.client.fs.readTextFile, (ctx) => {
        if (!fileIo) throw acp.RequestError.methodNotFound(acp.methods.client.fs.readTextFile);
        return route(ctx.params.sessionId, (h) => h.onReadTextFile(ctx.params));
      })
      .onRequest(acp.methods.client.fs.writeTextFile, (ctx) => {
        if (!fileIo) throw acp.RequestError.methodNotFound(acp.methods.client.fs.writeTextFile);
        return route(ctx.params.sessionId, (h) => h.onWriteTextFile(ctx.params));
      })
      .onRequest(acp.methods.client.elicitation.create, (ctx) => {
        if (!elicitation) {
          throw acp.RequestError.methodNotFound(acp.methods.client.elicitation.create);
        }
        const params = ctx.params;
        if (!acp.CreateElicitationRequest.isForm(params)) {
          throw acp.RequestError.invalidParams(
            { mode: params.mode },
            `this client only renders form elicitations, not ${JSON.stringify(params.mode)}`,
          );
        }
        if (!("sessionId" in params)) {
          throw acp.RequestError.invalidParams(
            { scope: "request" },
            "this client only renders elicitations scoped to a session",
          );
        }
        const scoped: ElicitationRequest = params;
        return route(scoped.sessionId, (h) => h.onElicitation(scoped, ctx.signal));
      })
      .onRequest(XAI_ASK_USER_QUESTION, parseQuestionRequest, (ctx) => {
        if (!elicitation) throw acp.RequestError.methodNotFound(XAI_ASK_USER_QUESTION);
        return route(ctx.params.sessionId, (h) => h.onXaiQuestion(ctx.params, ctx.signal));
      })
      .onRequest(XAI_EXIT_PLAN_MODE, parsePlanRequest, (ctx) =>
        route(ctx.params.sessionId, (h) => h.onXaiPlan(ctx.params, ctx.signal)),
      )
      .onRequest(XAI_MCP_ELICIT, parseMcpElicitRequest, (ctx) => {
        if (!elicitation) throw acp.RequestError.methodNotFound(XAI_MCP_ELICIT);
        return route(ctx.params.sessionId, (h) => h.onXaiMcpElicit(ctx.params, ctx.signal));
      })
      .onRequest(CURSOR_ASK_QUESTION, parseCursorQuestionRequest, (ctx) => {
        if (!elicitation) throw acp.RequestError.methodNotFound(CURSOR_ASK_QUESTION);
        return sole(CURSOR_ASK_QUESTION, (h) => h.onCursorQuestion(ctx.params, ctx.signal));
      })
      .onRequest(CURSOR_CREATE_PLAN, (params: unknown) => params, (ctx) => answerCursorPlan(ctx.params, ctx.signal))
      .onRequest(CURSOR_UPDATE_TODOS, parseTodosRequest, (ctx) => {
        sole(CURSOR_UPDATE_TODOS, (h) => h.onCursorTodos(ctx.params));
        return {};
      })
      .onRequest(CURSOR_GENERATE_IMAGE, parseImageRequest, (ctx) => {
        sole(CURSOR_GENERATE_IMAGE, (h) => h.onCursorImage(ctx.params));
        return {};
      })
      .onRequest(CURSOR_TASK, (params: unknown) => params, () => ({}))
      .connect(stream);

    const failed = deferred<never>();
    const onSpawnError = (error: Error) => {
      failed.reject(new Error(`failed to spawn ${config.command}: ${error.message}`));
    };
    const onEarlyExit = (code: number | null, signal: NodeJS.Signals | null) => {
      failed.reject(
        new Error(
          `${config.displayName} exited during the ACP handshake ` +
            `(code=${code ?? "null"}, signal=${signal ?? "null"})`,
        ),
      );
    };
    const offStartError = child.onceStartError(onSpawnError);
    const offExit = child.onceExit(onEarlyExit);

    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () =>
          reject(
            new Error(
              `${config.displayName} did not answer initialize within ${HANDSHAKE_TIMEOUT_MS / 1000}s`,
            ),
          ),
        HANDSHAKE_TIMEOUT_MS,
      );
    });

    try {
      const initializeResult = await Promise.race([
        connection.agent.request(acp.methods.agent.initialize, {
          protocolVersion: acp.PROTOCOL_VERSION,
          clientCapabilities: {
            fs: { readTextFile: fileIo, writeTextFile: fileIo },
            terminal: false,
            session: { configOptions: { boolean: {} } },
            ...(elicitation ? { elicitation: { form: {} } } : {}),
            _meta: { ...airCapability(config.id), ...clientMetaFor(config.id) },
          },
          clientInfo: { name: "reemoat", version: "0.0.0" },
        }),
        failed.promise,
        timedOut,
      ]);

      if (initializeResult.protocolVersion > acp.PROTOCOL_VERSION) {
        throw new Error(
          `${config.displayName} negotiated ACP protocol v${initializeResult.protocolVersion}, ` +
            `but this client only speaks v${acp.PROTOCOL_VERSION}`,
        );
      }

      const authMethod = options.authMethod;
      if (authMethod !== null) {
        let authTimer: NodeJS.Timeout | undefined;
        try {
          await Promise.race([
            connection.agent.request(acp.methods.agent.authenticate, {
              methodId: authMethod,
              _meta: { headless: true },
            }),
            new Promise<never>((_, reject) => {
              authTimer = setTimeout(
                () =>
                  reject(
                    new Error(
                      `${config.displayName} did not answer authenticate within ` +
                        `${AUTHENTICATE_TIMEOUT_MS / 1000}s`,
                    ),
                  ),
                AUTHENTICATE_TIMEOUT_MS,
              );
            }),
          ]);
        } catch (error) {
          router.recentStderr.push(
            `authenticate(${authMethod}) failed: ${error instanceof Error ? error.message : String(error)}`,
          );
          if (router.recentStderr.length > STDERR_RING_SIZE) router.recentStderr.shift();
        } finally {
          clearTimeout(authTimer);
        }
      }

      return new AcpClient(config, child, connection, router, initializeResult);
    } catch (error) {
      await child.kill("SIGTERM");
      if (!(await child.waitForExit(EXIT_GRACE_MS))) await child.kill("SIGKILL");
      try {
        connection.close();
      } catch {}
      throw withStderr(error, config, router.recentStderr);
    } finally {
      clearTimeout(timer);
      offStartError();
      offExit();
    }
  }

  async routing(): Promise<AgentRouting | null> {
    if (this.initializeResult.agentCapabilities?.providers == null) return null;
    let answer: acp.ListProvidersResponse;
    let timer: NodeJS.Timeout | undefined;
    try {
      answer = await Promise.race([
        this.agent.request(acp.methods.agent.providers.list, {}),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                new Error(
                  `${this.config.displayName} did not answer providers/list ` +
                    `within ${LIST_PROVIDERS_TIMEOUT_MS / 1000}s`,
                ),
              ),
            LIST_PROVIDERS_TIMEOUT_MS,
          );
        }),
      ]);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
    const providers: unknown = (answer as { providers?: unknown } | null | undefined)?.providers;
    if (!Array.isArray(providers)) return null;
    const first: unknown = providers[0];
    if (typeof first !== "object" || first === null) return null;
    const { providerId, supported } = first as { providerId?: unknown; supported?: unknown };
    if (typeof providerId !== "string" || providerId.length === 0) return null;
    if (!Array.isArray(supported)) return null;
    if (!supported.every((one): one is string => typeof one === "string")) return null;
    return { providerId, supported };
  }

  async setProvider(params: acp.SetProviderRequest): Promise<void> {
    await this.agent.request(acp.methods.agent.providers.set, params);
  }

  registerSession(sessionId: string, handlers: SessionHandlers): () => void {
    this.router.sessions.set(sessionId, handlers);
    return () => this.router.sessions.delete(sessionId);
  }

  onLog(listener: LogListener): () => void {
    this.router.logListeners.add(listener);
    if (this.config.notice !== undefined) listener(this.config.notice);
    return () => this.router.logListeners.delete(listener);
  }

  onNotification(listener: NotificationListener): () => void {
    this.router.notificationListeners.add(listener);
    return () => this.router.notificationListeners.delete(listener);
  }

  recentLogs(): string[] {
    return [...this.router.recentStderr];
  }

  get handle(): AgentHandle | null {
    return this.child.handle;
  }

  supportsSessionClose(): boolean {
    return this.initializeResult.agentCapabilities?.sessionCapabilities?.close != null;
  }

  supportsSessionResume(): boolean {
    return this.initializeResult.agentCapabilities?.sessionCapabilities?.resume != null;
  }

  supportsSessionLoad(): boolean {
    return this.initializeResult.agentCapabilities?.loadSession === true;
  }

  acceptsImages(): boolean {
    return this.initializeResult.agentCapabilities?.promptCapabilities?.image === true;
  }

  supportsSteering(): boolean {
    const meta = this.initializeResult._meta;
    if (meta === null || typeof meta !== "object") return false;
    const steering = (meta as Record<string, unknown>)["steering"];
    if (steering === null || typeof steering !== "object") return false;
    return (steering as Record<string, unknown>)["supported"] === true;
  }

  supportsAsyncTasks(): boolean {
    return agentAdvertisesAsyncTasks(this.initializeResult._meta);
  }

  async close(): Promise<void> {
    this.closing ??= this.doClose();
    return this.closing;
  }

  private async doClose(): Promise<void> {
    this.child.endStdin();
    if (!(await this.child.waitForExit(EXIT_GRACE_MS))) {
      await this.child.kill("SIGTERM");
      if (!(await this.child.waitForExit(EXIT_GRACE_MS))) {
        await this.child.kill("SIGKILL");
        await this.child.waitForExit(EXIT_GRACE_MS);
      }
    }
    try {
      this.connection.close();
    } catch {}
  }
}

function deferred<T>(): { promise: Promise<T>; reject: (error: Error) => void } {
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((_, rej) => {
    reject = rej;
  });
  promise.catch(() => {});
  return { promise, reject };
}

function withStderr(error: unknown, config: AgentLaunchConfig, lines: string[]): Error {
  const base = error instanceof Error ? error : new Error(String(error));
  if (lines.length === 0) return base;
  base.message =
    `${base.message}\n\n--- ${config.displayName} stderr ` +
    `(last ${lines.length} lines) ---\n${lines.join("\n")}`;
  return base;
}

const MAX_STDERR_LINE_CHARS = 64 * 1024;

const MAX_STDOUT_FRAME_CHARS = 16 * 1024 * 1024;

export function splitAsyncTaskUpdates(
  stdout: NodeReadable,
  deliver: (notification: acp.SessionNotification) => void,
): NodeReadable {
  const decoder = new StringDecoder("utf8");
  let carry = "";
  let over = false;
  const onward = new PassThrough();
  const giveUp = (error: Error): void => {
    over = true;
    carry = "";
    stdout.pause();
    onward.destroy(error);
  };
  const handOff = (notification: acp.SessionNotification): void => {
    try {
      deliver(notification);
    } catch (error) {
      giveUp(error instanceof Error ? error : new Error(String(error)));
    }
  };
  stdout.on("data", (chunk: Buffer) => {
    if (over) return;
    const piece = decoder.write(chunk);
    let room = true;
    let from = 0;
    for (let nl = piece.indexOf("\n"); nl >= 0; nl = piece.indexOf("\n", from)) {
      const line = carry + piece.slice(from, nl);
      carry = "";
      from = nl + 1;
      if (!diverted(line, handOff)) room = onward.write(`${line}\n`);
      if (over) return;
    }
    carry += piece.slice(from);
    if (carry.length > MAX_STDOUT_FRAME_CHARS) {
      giveUp(
        new Error(
          `agent wrote over ${MAX_STDOUT_FRAME_CHARS} UTF-16 code units with no newline; ` +
            "the ACP frame cannot be completed",
        ),
      );
      return;
    }
    if (!room) {
      stdout.pause();
      onward.once("drain", () => stdout.resume());
    }
  });
  stdout.on("end", () => {
    if (over) return;
    const rest = carry + decoder.end();
    if (rest.length > 0 && !diverted(rest, handOff)) onward.write(rest);
    if (!over) onward.end();
  });
  stdout.on("error", (error) => onward.destroy(error));
  return onward;
}

function diverted(line: string, deliver: (notification: acp.SessionNotification) => void): boolean {
  if (!line.includes(ASYNC_TASK_MARKER) && !CURSOR_SUBAGENT_UPDATES.some((kind) => line.includes(kind))) return false;
  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    return false;
  }
  if (typeof message !== "object" || message === null) return false;
  const envelope = message as { id?: unknown; method?: unknown; params?: unknown };
  if (envelope.method !== acp.methods.client.session.update) return false;
  if (envelope.id !== undefined) return false;
  const params = envelope.params as { sessionId?: unknown; update?: { sessionUpdate?: unknown } };
  if (typeof params?.sessionId !== "string") return false;
  const kind = params.update?.sessionUpdate;
  if (typeof kind !== "string" || (!ASYNC_TASK_UPDATES.includes(kind) && !CURSOR_SUBAGENT_UPDATES.includes(kind))) {
    return false;
  }
  deliver(params as unknown as acp.SessionNotification);
  return true;
}

function pumpStderr(stderr: NodeReadable, onLine: (line: string) => void): void {
  stderr.setEncoding("utf8");
  let buffer = "";
  stderr.on("data", (chunk: string) => {
    buffer += chunk;
    let index = buffer.indexOf("\n");
    while (index >= 0) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      if (line.trim().length > 0) onLine(line);
      index = buffer.indexOf("\n");
    }
    if (buffer.length > MAX_STDERR_LINE_CHARS) {
      const line = buffer.slice(0, MAX_STDERR_LINE_CHARS);
      buffer = buffer.slice(MAX_STDERR_LINE_CHARS);
      if (line.trim().length > 0) onLine(line);
    }
  });
  stderr.on("end", () => {
    if (buffer.trim().length > 0) onLine(buffer);
    buffer = "";
  });
}
