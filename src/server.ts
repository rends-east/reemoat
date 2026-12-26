import { randomBytes } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { open as openFile } from "node:fs/promises";
import { homedir } from "node:os";
import type { IncomingMessage, Server } from "node:http";
import { Readable } from "node:stream";
import type { Duplex } from "node:stream";
import { createNodeWebSocket } from "@hono/node-ws";
import { Hono, type Context, type Handler, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import type { WSContext } from "hono/ws";
import type { WebSocket as RawWebSocket } from "ws";
import { AgentUnavailableError, claudeSettingsMode, clearsContext, isBuiltinAgentId, type AgentId } from "./acp/agents.js";
import { MORE_AGENTS, moreAgent } from "./acp/more.js";
import {
  hostable,
  hostedProtocols,
  isRoutable,
  routedModelNaming,
  systemSecretFor,
  type AgentRouting,
  type CustomAgent,
  type SystemId,
  type AgentStripEntry,
  type SystemStores,
} from "./acp/systems.js";
import { AgentAskError, type AgentCapabilityReader } from "./agentask.js";
import type { SystemSignInRuns } from "./gateway/signin/runs.js";
import type { AgentLoginSupport } from "./runtime/types.js";
import { isAuthRequiredMessage, SystemRoutingError } from "./session.js";
import { type AgentCredentialStore, type AgentLoginRuns } from "./agentauth.js";
import type { AgentInstallRuns } from "./agentinstall.js";
import { AUTH_LEEWAY_MS, hasScope, type Principal, type Scope, type TokenVerifier } from "./auth.js";
import { decodeDeviceKey, readDeviceDescription, type DeviceGate, type DevicesAnswer } from "./devices.js";
import { hostIsLoopback, pageOriginAllowed } from "./origin.js";
import { jwkThumbprint, x25519Jwk } from "./token.js";
import {
  importArchive,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ENTRIES,
  MAX_IMPORT_UNPACKED_BYTES,
  PLUGIN_LIMITS,
  type ImportOutcome,
} from "./archive.js";
import { PluginApiError } from "./plugins/api.js";
import type { LivePlugin, PluginHost } from "./plugins/host.js";
import { PLUGIN_API_VERSION, type PluginResult } from "./plugins/protocol.js";
import { isSourceRefusal, readConsent, readSource } from "./plugins/source.js";
import { listDirs, makeDir, PathError, resolveCwd } from "./browse.js";
import { reviveScratch } from "./scratch.js";
import { commandRefusal, TEAM_PEER_HEADER, TEAM_PEER_SECRET_HEADER } from "@reemoat/protocol";
import {
  CommandRuns,
  DEFAULT_RUN_COLS,
  DEFAULT_RUN_ROWS,
  MAX_RUN_FRAME_BYTES,
  RunAttachment,
  commandInMessage,
} from "./runs.js";
import { DESCRIBE_TIMEOUT_MS, probeExists, probeFile, probeRealpath } from "./stall.js";
import {
  cancelBody,
  contentDispositionFor,
  MAX_PROMPT_ATTACHMENTS,
  MAX_SESSION_UPLOAD_BYTES,
  MAX_UPLOAD_BYTES,
  MAX_UPLOADS_PER_SESSION,
  parseMime,
  sanitizeUploadName,
  UPLOAD_RATE_BYTES,
  UPLOAD_RATE_WINDOW_MS,
  type Uploads,
  type UploadRow,
} from "./uploads.js";
import { CORS_ALLOW_HEADERS, CORS_ALLOW_METHODS, CORS_MAX_AGE_SECONDS } from "./cors.js";
import { RELAY_PROTOCOL_VERSION } from "./relay/protocol.js";
import { DAEMON_VERSION } from "./version.js";
import type { PeerHub } from "./peers/hub.js";
import { linksFromBody, policyFromBody, selfNameFromBody } from "./peers/links.js";
import type { ServerPeers } from "./peers/server.js";
import type { SqlitePeerLinkStore } from "./store/sqlite.js";
import type { TaskChange, TaskDesk } from "./tasks/desk.js";
import type { ClaimResult } from "./tasks/files.js";
import {
  CREATED_TASK_STATUSES,
  isTaskAssignee,
  labelsOf,
  MAX_COMMENT_CHARS,
  MAX_TASK_FILE_BYTES,
  MAX_TASK_FILES,
  MAX_TASK_LABEL_CHARS,
  MAX_TASK_LABELS,
  MAX_TASKS,
  MAX_TASK_BRIEF_CHARS,
  MAX_TASK_KEY_CHARS,
  MAX_TASK_SUMMARY_CHARS,
  MAX_TASK_TITLE_CHARS,
  STORED_TASK_STATUSES,
  TASK_ASSIGNEES,
  type StoredTaskStatus,
} from "./tasks/store.js";
import { cleanBrief, cleanSummary, cleanTitle } from "./tasks/tools.js";
import { columnById, formatBoardError } from "@reemoat/board";
import {
  DEFAULT_MAX_CHANGED_FILES,
  DEFAULT_MAX_DIFF_BYTES,
  diffFile,
  listChanges,
  probeRequestable,
  safeRelPath,
} from "./changes.js";
import {
  clampBlob,
  estimateBytes,
  keepsItsConversation,
  oldestAvailable,
  type StoredEvent,
  type MachineSettingKey,
  isMachineSettingKey,
} from "./events.js";
import { GitError } from "./git.js";
import {
  bearerToken,
  boundedInt,
  describeError,
  errorEnvelope,
  gzipResponses,
  jsonError,
  readJsonObject,
} from "./http.js";
import { MAX_NICKNAME_CHARS, MIN_NICKNAME_CHARS } from "./nickname.js";
import { containedInResolved } from "./paths.js";
import { inspectWorkspace, listWorktrees, removeWorkspace, WorktreeError, type RemoveRefusal } from "./worktree.js";
import {
  awaitingHuman,
  deriveSessionTitle,
  describeResumeFailure,
  invalidNickname,
  MAX_TITLE_CHARS,
  NicknameError,
  BoardAgentIsolatedError,
  SessionLimitError,
  StartTimeoutError,
  type ElicitationAnswerBody,
  type ElicitationContentValue,
  type ManagedSession,
  type PermissionAnswer,
  type SessionMetaChange,
  type SessionRegistry,
  type SessionSnapshot,
  type WorktreePolicy,
  MAX_IDLE_RELEASE_MINUTES,
  type MachineSettingsPort,
} from "./registry.js";

const MAX_QUEUE_EVENTS = 8_000;
const MAX_QUEUE_BYTES = 16 * 1024 * 1024;
// Well under MAX_QUEUE_EVENTS so a replay cannot collapse on count; one past MAX_QUEUE_BYTES still collapses, reported as backlog.
const ATTACH_REPLAY_MAX = 2_000;
const BATCH_MAX_EVENTS = 200;
// Largest events frame in UTF-8 bytes actually written, half of MAX_SOCKET_MESSAGE_BYTES.
const BATCH_MAX_BYTES = 512 * 1024;
/** Largest control frame in bytes written: past MAX_SOCKET_MESSAGE_BYTES the receiver fails the channel, so fitSnapshotFrame fits hello under it. */
export const CONTROL_MAX_BYTES = 512 * 1024;
const EVENTS_FRAME_OPEN = '{"type":"events","events":[';
const EVENTS_FRAME_CLOSE = "]}";
const SOCKET_HIGH_WATER = 1024 * 1024;
const PING_INTERVAL_MS = 20_000;
const COLLAPSE_WINDOW_MS = 30_000;
export const EVENTS_PAGE_LIMIT = 5_000;
// Must stay below STREAM_WINDOW_BYTES: a relayed page larger than one h2 window can wedge (Q6.104). Never raise it alone.
const EVENTS_PAGE_BYTES = 768 * 1024;
const MAX_PROMPT_CHARS = 100_000;
const SEND_KEY = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_CREDENTIAL_CHARS = 8_192;

const MAX_MODEL_CHARS = 256;

const MAX_AGENT_NAME_CHARS = 80;

const MACHINE_SETTING_RULES: Record<MachineSettingKey, (value: unknown) => string | null> = {
  idleReleaseMinutes: (value) =>
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_IDLE_RELEASE_MINUTES
      ? null
      : `idleReleaseMinutes must be a whole number of minutes between 0 and ${MAX_IDLE_RELEASE_MINUTES}`,
  runCommands: (value) => (typeof value === "boolean" ? null : "runCommands must be true or false"),
};

// Must stay clear of the whole custom_agents list, which the strip screen writes on every action.
const MAX_STRIP_ENTRIES = 1_000;

// Must fit the longest contributed harness id, pluginId:localId at 32 chars each.
const MAX_STRIP_REF_CHARS = 96;

// Under the client's slow-route budget for this write (slowRouteTimeout), so a retried create cannot make a duplicate preset.
const CAPABILITY_READ_BUDGET_MS = 60_000;
const MAX_DIR_NAME_CHARS = 255;
const MAX_PATH_CHARS = 4_096;
const TASK_KEY = new RegExp(`^[A-Za-z0-9_-]{1,${MAX_TASK_KEY_CHARS}}$`);

/** Exported for one assertion: a file send_file keeps must never be larger than this route will serve (Q2.252). */
export const MAX_DOWNLOAD_BYTES = 100 * 1024 * 1024;

// Every route but the streaming ones (isStreamingRoute), which count their own bytes.
const MAX_BODY_BYTES = 1024 * 1024;

// POST routes that stream their body and count their own bytes: exempt from MAX_BODY_BYTES, and their body is cancelled whoever answers.
function isStreamingRoute(method: string, path: string): boolean {
  if (method !== "POST") return false;
  return /^\/sessions\/[^/]+\/uploads$/.test(path) || path === "/tasks/uploads" || path === "/fs/import" || path === "/plugins";
}

type AppEnv = { Variables: { principal: Principal } };

export interface ServerOptions {
  registry: SessionRegistry;
  verifier: TokenVerifier;
  instanceId: string;
  startedAt: number;
  maxChangedFiles?: number;
  maxDiffBytes?: number;
  credentials?: AgentCredentialStore;
  // Absent, every systems route answers 503 except GET /systems, whose table is compiled in.
  systems?: SystemStores;
  // Absent, a system that takes a sign-in can be listed and never signed in to.
  signInRuns?: SystemSignInRuns;
  machineSettings?: MachineSettingsPort;
  asks?: AgentCapabilityReader;
  logins?: AgentLoginRuns;
  installs?: AgentInstallRuns;
  uploads?: Uploads;
  // Narrows the browse surface only; resolveCwd is deliberately not confined to these.
  roots?: string[];
  plugins?: PluginHost | null;
  // Absent, every /peer and /peers route answers 503.
  peers?: { hub: PeerHub; links: SqlitePeerLinkStore } | null;
  /** Another machine of the owner's, by way of the team server: its two headers, on the three routes it carries. */
  serverPeers?: Pick<ServerPeers, "principal">;
  // Absent, every /tasks route answers 503.
  tasks?: TaskDesk | null;
  // Absent, every /devices route answers 503 and no key is ever refused.
  devices?: DeviceGate;
  /** The public half this machine answers handshakes with; a thunk, since a refused dial can promote another. */
  machineKey?: () => string | null;
  /** Absent, one is made here; `daemon.ts` passes its own so a shutdown reaches every run. */
  runs?: CommandRuns;
  /** How the listener is bound. `loopback` holds a request to this computer's own name; `beyond` refuses the lock, which covers the relay alone. */
  listensOn?: "loopback" | "beyond";
}

export interface AppBundle {
  app: Hono<AppEnv>;
  injectWebSocket: (server: Server) => void;
}

export function createApp(options: ServerOptions): AppBundle {
  const { registry, verifier, instanceId, startedAt } = options;
  const credentials = options.credentials;
  const systems = options.systems ?? null;
  const signInRuns = options.signInRuns ?? null;
  const machineSettings = options.machineSettings ?? null;
  const asks = options.asks ?? null;
  const logins = options.logins ?? null;
  const installs = options.installs ?? null;
  const uploads = options.uploads ?? null;
  const roots = options.roots ?? [homedir()];
  const plugins = options.plugins ?? null;
  const peers = options.peers ?? null;
  const tasks = options.tasks ?? null;
  const devices = options.devices ?? null;
  const machineKey = options.machineKey ?? ((): string | null => null);
  const keptHere = (): boolean => {
    try {
      return devices?.localOnly === true;
    } catch {
      // A busy database costs an app one switch's state, never this answer.
      return false;
    }
  };
  const runs = options.runs ?? new CommandRuns();
  const maxChangedFiles = options.maxChangedFiles ?? DEFAULT_MAX_CHANGED_FILES;
  const maxDiffBytes = options.maxDiffBytes ?? DEFAULT_MAX_DIFF_BYTES;
  const app = new Hono<AppEnv>();
  const { injectWebSocket, upgradeWebSocket, wss } = createNodeWebSocket({ app });
  // This socket is read-only, so any inbound message is a protocol violation; bound it at MAX_BODY_BYTES rather than the ws 100 MiB default.
  wss.options.maxPayload = MAX_BODY_BYTES;
  // The one socket that takes input has a server of its own, so neither bound is the other's (Q5.122); upgrades are routed by path.
  const runSockets = createNodeWebSocket({ app });
  runSockets.wss.options.maxPayload = MAX_RUN_FRAME_BYTES;

  // Last resort, after every per-route mapping has declined: internal_error signals a missing mapping (not the catch-all Q1.50 refused).
  app.onError((error, c) => {
    if (error instanceof HTTPException) return error.getResponse();
    // 500 is deliberately not in ErrorStatus: this is a failure to answer, not a refusal.
    return c.json(errorEnvelope("internal_error", describeError(error)), 500);
  });

  // First, and with no CORS header: a page that is not this app's own gets no answer it can read, its preflight included (Q1.655).
  app.use("*", async (c, next) => {
    if (!pageOriginAllowed(c.req.header("origin"))) {
      return jsonError(c, 403, "foreign_origin", "this daemon answers its own app, not a page from elsewhere");
    }
    if (options.listensOn === "loopback" && !hostIsLoopback(c.req.header("host"))) {
      return jsonError(c, 403, "foreign_host", "this daemon is addressed as this computer, not by a name");
    }
    return next();
  });

  // gzip, then CORS, both before the auth gate: a preflight carries no credential, and a 401 without CORS headers is unreadable.
  app.use("*", gzipResponses());

  app.use(
    "*",
    cors({
      origin: "*",
      allowMethods: [...CORS_ALLOW_METHODS],
      allowHeaders: [...CORS_ALLOW_HEADERS],
      maxAge: CORS_MAX_AGE_SECONDS,
      credentials: false,
    }),
  );

  // After CORS so a 413 is readable cross-origin; before auth because an unauthenticated caller pushing bytes is the case this bounds.
  const boundedBody = bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) =>
      jsonError(c, 413, "payload_too_large", `a request body may not exceed ${MAX_BODY_BYTES} bytes`, {
        limit: MAX_BODY_BYTES,
      }),
  });
  // Streaming routes skip the body bound, and their body is always cancelled afterwards: an unread body parks the relay stream and can close the machine's tunnel.
  app.use("*", async (c, next) => {
    if (!isStreamingRoute(c.req.method, c.req.path)) return boundedBody(c, next);
    try {
      await next();
    } finally {
      await cancelBody(c.req.raw.body as ReadableStream<Uint8Array> | null).catch(() => {
        // Nothing else to do: an unreadable answer would be worse than a parked sender.
      });
    }
  });

  app.use("*", async (c, next) => {
    if (c.req.path === "/health") return next();

    const peer = c.req.header(TEAM_PEER_HEADER);
    const secret = c.req.header(TEAM_PEER_SECRET_HEADER);
    if (peer !== undefined && secret !== undefined && ["/peer/agents", "/peer/messages", "/peer/notices"].includes(c.req.path)) {
      const principal = (await options.serverPeers?.principal(peer, secret)) ?? null;
      if (principal !== null) {
        c.set("principal", principal);
        return next();
      }
    }

    const result = verifier.verify(readCredential(c));
    if (!result.ok) {
      const detail =
        result.skewMs === undefined
          ? null
          : { skewMs: result.skewMs, daemonTime: Date.now(), leewayMs: AUTH_LEEWAY_MS };
      return jsonError(c, 401, result.code, result.message, detail);
    }

    c.set("principal", result.principal);
    return next();
  });

  const sessionOf = (c: Context<AppEnv>): ManagedSession | undefined =>
    registry.get(c.req.param("id") ?? "");

  const git = registry.sessionRuntime.git();

  const requireScope =
    (scope: Scope): MiddlewareHandler<AppEnv> =>
    async (c, next) => {
      if (!hasScope(c.get("principal"), scope)) {
        return jsonError(c, 403, "insufficient_scope", `this token lacks the ${scope} scope`, {
          required: scope,
        });
      }
      return next();
    };
  const read = requireScope("session:read");
  const write = requireScope("session:write");
  const admin = requireScope("machine:admin");
  const message = requireScope("session:message");

  // A thunk, never captured: PluginHost replaces the catalogue on every install, update, remove and enable.
  const machineOf = () => registry.machineCatalogue;
  const offeredHarness = (id: string): boolean => machineOf().harnessState(id) === "enabled";

  let importing = false;

  const withSession =
    <P extends string>(
      handler: (c: Context<AppEnv, P>, managed: ManagedSession) => Response | Promise<Response>,
    ): Handler<AppEnv, P> =>
    (c) => {
      const managed = sessionOf(c);
      if (!managed) return notFound(c);
      return handler(c, managed);
    };

  const requireJson = async (c: Context<AppEnv>): Promise<Record<string, unknown> | Response> =>
    (await readJsonObject(c)) ?? jsonError(c, 400, "bad_request", "expected a JSON object body");

  const nicknameRefused = (c: Context<AppEnv>, error: NicknameError): Response =>
    error.code !== "invalid_nickname"
      ? jsonError(c, 409, error.code, error.message)
      : jsonError(c, 400, error.code, error.message, { min: MIN_NICKNAME_CHARS, max: MAX_NICKNAME_CHARS });

  const requestedPath = async (
    c: Context<AppEnv>,
    managed: ManagedSession,
  ): Promise<{ rel: string; full: string } | Response> => {
    const requested = c.req.query("path");
    if (requested === undefined) return jsonError(c, 400, "bad_request", "path is required");
    const safe = safeRelPath(managed.workspace.root, requested);
    if (!safe.ok) {
      return jsonError(c, 400, "invalid_path", "that path is not inside this session's tree", {
        reason: safe.reason,
      });
    }
    // probeRequestable re-tests the resolved path, so a symlink cannot walk past the .git refusal in safeRelPath.
    const answer = await probeRequestable(managed.workspace.root, safe.full);
    if (answer === null) {
      return jsonError(c, 503, "path_unresponsive", "the filesystem holding that path did not answer", {
        timeoutMs: DESCRIBE_TIMEOUT_MS,
      });
    }
    if (answer !== "ok") {
      return jsonError(c, 400, "invalid_path", "that path is not inside this session's tree", {
        reason: answer,
      });
    }
    return { rel: safe.rel, full: safe.full };
  };

  app.get("/health", (c) => {
    // Liveness only: this route is unauthenticated, so it exposes no per-session state.
    return c.json({
      ok: true,
      instanceId,
      startedAt,
      uptimeMs: Date.now() - startedAt,
      shuttingDown: registry.isShuttingDown,
      time: Date.now(),
      authMode: verifier.mode,
      // Announced, not negotiated: nothing may branch on version; protocol is the one that carries capability.
      version: DAEMON_VERSION,
      protocol: RELAY_PROTOCOL_VERSION,
      // Public, and only loopback reads it here unencrypted: an app on this computer learns the key from the machine itself (Q1.657).
      ...(machineKey() === null ? {} : { machineKey: machineKey() }),
      // An app here has no other way in then, so it may not switch its direct connection off (Q1.666).
      ...(keptHere() ? { localOnly: true } : {}),
    });
  });

  // supported must stay equal to blocked being null; the no-store no_script folds in under the agent's own reason, never over no_flow.
  const loginSupportOf = (agent: AgentId): AgentLoginSupport => {
    const support = registry.sessionRuntime.loginSupport(agent);
    const blocked = support.blocked ?? (logins === null ? "no_script" : null);
    return {
      supported: blocked === null,
      blocked,
      needsInput: support.needsInput,
      canSignOut: support.canSignOut,
    };
  };

  const agentRowExtras = async (): Promise<
    (agent: { id: AgentId; installable?: boolean }) => Record<string, unknown>
  > => {
    const settingsMode = await claudeSettingsMode();
    return (agent) => ({
      login: loginSupportOf(agent.id),
      installable: agent.installable === true && installs !== null,
      ...(agent.id === "claude" && settingsMode !== null ? { settingsMode } : {}),
    });
  };

  app.get("/agents", read, async (c) => {
    const extras = await agentRowExtras();
    const offered = await registry.sessionRuntime.availability();
    return c.json({
      agents: offered.map((agent) => ({
        ...agent,
        ...extras(agent),
      })),
      others: MORE_AGENTS.filter((one) => !offered.some((agent) => agent.id === one.id)).map(({ id, name, install, signIn, proven }) => ({ id, name, install, signIn, proven })),
    });
  });

  // No route here accepts a URL, header name or variable name: a request names a SystemId and a table resolves it.

  const systemIdParam = (c: Context<AppEnv>): SystemId | null => {
    const value = c.req.param("system") ?? "";
    return registry.machineCatalogue.systemState(value) === "enabled" ? value : null;
  };

  const noSuchSystem = (c: Context<AppEnv>): Response =>
    registry.machineCatalogue.systemState(c.req.param("system") ?? "") === "disabled"
      ? jsonError(
          c,
          503,
          "system_unavailable",
          "this provider comes from a plugin that is switched off on this machine",
        )
      : jsonError(c, 400, "invalid_system", "unknown system");

  const signedInTo = (system: SystemId): { account: string | null; at: number } | null => {
    const held = systems?.signIns?.get(system) ?? null;
    return held === null ? null : { account: held.account, at: held.updatedAt };
  };

  app.get("/systems", read, (c) => {
    const machine = registry.machineCatalogue;
    const saved = new Map((systems?.credentials.list() ?? []).map((one) => [one.system, one]));
    return c.json({
      systems: machine.systemIds().flatMap((id) => {
        const spec = machine.system(id);
        if (spec === null) return [];
        const held = saved.get(id);
        return [{
          id,
          displayName: spec.displayName,
          apiType: spec.apiType,
          routable: isRoutable(spec),
          protocols: Object.keys(spec.endpoints),
          nativeHarness: spec.nativeHarness,
          loginVia: spec.loginVia,
          models: spec.models,
          nativeModelPrefix: spec.nativeModelPrefix,
          keyEnv: spec.keyEnv,
          // Only on a system that takes a sign-in: who is signed in, or null. An app that does not know the field draws a key box, and saving one is refused in words.
          ...(spec.signIn === null ? {} : { signIn: signedInTo(id) }),
          keySet:
            signedInTo(id) !== null ||
            systemSecretFor(
              id,
              systems?.credentials.get(id) ?? null,
              (agent: AgentId) => credentials?.envFor(agent) ?? {},
              // The live catalogue, so this answers exactly what applySystem reads at start; defaulted, every plugin provider would read as keyless (Q3.485).
              machine,
            ) !== null,
          keyUpdatedAt: held?.updatedAt ?? null,
          ...(spec.contributedBy === undefined ? {} : { contributedBy: spec.contributedBy }),
        }];
      }),
    });
  });

  /** A code and a state in a loopback address are a few hundred characters; this is room for a provider to grow them. */
  const MAX_REDIRECT_CHARS = 8192;

  /** What `claude setup-token` prints. Anthropic's API keys carry another infix. */
  const SUBSCRIPTION_TOKEN = /^sk-ant-oat/i;

  app.put("/systems/:system", write, async (c) => {
    if (systems === null) {
      return jsonError(c, 503, "systems_unavailable", "this daemon has no durable store for systems");
    }
    const system = systemIdParam(c);
    if (system === null) return noSuchSystem(c);
    const body = await readJsonObject(c);
    const token = body?.["token"];
    if (typeof token !== "string" || token.trim().length === 0) {
      return jsonError(c, 400, "bad_request", "token is required and must be non-empty");
    }
    if (token.length > MAX_CREDENTIAL_CHARS) {
      return jsonError(c, 400, "bad_request", `token exceeds ${MAX_CREDENTIAL_CHARS} characters`);
    }
    const takesSignIn = registry.machineCatalogue.system(system);
    if (takesSignIn !== null && takesSignIn.signIn !== null) {
      return jsonError(c, 400, "takes_sign_in", `${takesSignIn.displayName} is signed in to, and takes no key.`);
    }
    // A sign-in to a vendor's own client is not a key, and may be held by that client alone (Q7.156).
    if (SUBSCRIPTION_TOKEN.test(token.trim())) {
      return jsonError(
        c,
        400,
        "subscription_token",
        "This is a Claude subscription token, which only Claude Code may hold. A provider here takes an API key.",
      );
    }
    systems.credentials.save(system, token.trim());
    // No availability flush or restart: the gateway reads a system key on every request, and a direct route at each launch.
    return c.json({ saved: true, system });
  });

  app.delete("/systems/:system", write, (c) => {
    if (systems === null) {
      return jsonError(c, 503, "systems_unavailable", "this daemon has no durable store for systems");
    }
    // Removed before validation, so a row this build cannot resolve stays deletable (Q7.124).
    const named = c.req.param("system") ?? "";
    const system = systemIdParam(c);
    systems.credentials.remove(named as SystemId);
    systems.signIns?.remove(named as SystemId);
    // Presets naming this system are deliberately kept; starting one without a key refuses by name.
    return c.json({ removed: system !== null, system: named });
  });

  const noSignIns = (c: Context<AppEnv>): Response =>
    jsonError(c, 503, "sign_in_unavailable", "this daemon cannot sign in to a provider");
  const noSuchSignIn = (c: Context<AppEnv>): Response => jsonError(c, 404, "sign_in_not_found", "no such sign-in");

  app.post("/systems/:system/sign-in", write, async (c) => {
    if (signInRuns === null) return noSignIns(c);
    const system = systemIdParam(c);
    if (system === null) return noSuchSystem(c);
    const started = await signInRuns.start(system, c.get("principal").subject);
    if ("refusal" in started) return jsonError(c, 400, "sign_in_refused", started.refusal);
    return c.json({ signIn: started }, 201);
  });

  app.get("/systems/sign-in/:id", read, (c) => {
    if (signInRuns === null) return noSignIns(c);
    const run = signInRuns.view(c.req.param("id") ?? "");
    return run === null ? noSuchSignIn(c) : c.json({ signIn: run });
  });

  // For a browser on another computer than this daemon: the address it was sent back to, which loaded nothing there, pasted here.
  app.post("/systems/sign-in/:id/redirect", write, async (c) => {
    if (signInRuns === null) return noSignIns(c);
    const body = await readJsonObject(c);
    const url = body?.["url"];
    if (typeof url !== "string" || url.length === 0 || url.length > MAX_REDIRECT_CHARS) {
      return jsonError(c, 400, "bad_request", "url is required");
    }
    const run = await signInRuns.redirected(c.req.param("id") ?? "", url);
    if (run === null) return noSuchSignIn(c);
    if ("refusal" in run) return jsonError(c, 400, "sign_in_refused", run.refusal);
    return c.json({ signIn: run });
  });

  app.delete("/systems/sign-in/:id", write, (c) => {
    if (signInRuns === null) return noSignIns(c);
    return signInRuns.abandon(c.req.param("id") ?? "") ? c.json({ abandoned: true }) : noSuchSignIn(c);
  });

  // Spawns one agent per harness, with no prompt; AgentAskRuns bounds and caches it. Per-harness failures are answered, never thrown.
  app.get("/agents/capabilities", read, async (c) => {
    if (asks === null) {
      return jsonError(c, 503, "model_unavailable", "this daemon cannot read agent capabilities");
    }
    // Asked all at once: the capability path queues for an ask slot, so the sweep cannot lose a race against its own bound.
    const machine = machineOf();
    const pinsModel = (id: string): boolean => routedModelNaming(id, machine) !== null;
    // hosts is what a current app reads; supported and pinsModel are what an older one does, and for a harness pointed at the spawn they are empty, which that app reads as a refusal.
    const wireRouting = (id: string, routing: AgentRouting | null): unknown => {
      const hosts = hostedProtocols(id, routing, machine);
      if (routing !== null) return { ...routing, pinsModel: pinsModel(id), hosts };
      return hosts.length === 0 ? null : { providerId: "", supported: [], pinsModel: true, hosts };
    };
    const entries = await Promise.all(
      machine.harnessIds().map(async (id): Promise<readonly [string, unknown]> => {
      try {
        const answer = await asks.capabilities(id, c.req.raw.signal, true);
        return [
          id,
          {
            models: answer.models,
            routing: wireRouting(id, answer.routing),
            // Projected: the CLI's absolute path is deliberately not sent.
            cli: answer.cli === null ? null : { version: answer.cli.version, source: answer.cli.source },
            error: null,
          },
        ] as const;
      } catch (error) {
        return [
          id,
          { models: [], routing: null, cli: null, error: error instanceof Error ? error.message : String(error) },
        ] as const;
      }
      }),
    );
    return c.json({ agents: Object.fromEntries(entries) });
  });

  app.get("/custom-agents", read, (c) => {
    if (systems === null) {
      return jsonError(c, 503, "systems_unavailable", "this daemon has no durable store for systems");
    }
    return c.json({ customAgents: systems.customAgents.list() });
  });

  // Shared by create and edit so they cannot drift; an edit is a replace, so all four fields are required.
  const readAssembledAgent = async (
    c: Context<AppEnv>,
  ): Promise<Omit<CustomAgent, "id" | "createdAt"> | Response> => {
    const body = await readJsonObject(c);
    // Unknown is 400, switched off is 503: a stored preset can name a harness whose plugin was since disabled.
    const harness = body?.["harness"];
    if (typeof harness !== "string" || machineOf().harnessState(harness) === "unknown") {
      return jsonError(c, 400, "invalid_agent", "harness must be one this machine offers", {
        offers: machineOf().harnessIds(),
      });
    }
    if (!offeredHarness(harness)) {
      return jsonError(
        c,
        503,
        "harness_unavailable",
        "this agent comes from a plugin that is switched off on this machine",
      );
    }
    const system = body?.["system"];
    if (typeof system !== "string" || machineOf().systemState(system) === "unknown") {
      return jsonError(c, 400, "invalid_system", "system must be one this machine offers", {
        offers: machineOf().systemIds(),
      });
    }
    if (machineOf().systemState(system) !== "enabled") {
      return jsonError(
        c,
        503,
        "system_unavailable",
        "this provider comes from a plugin that is switched off on this machine",
      );
    }
    const model = body?.["model"];
    if (typeof model !== "string" || model.trim().length === 0) {
      return jsonError(c, 400, "bad_request", "model is required and must be non-empty");
    }
    if (model.length > MAX_MODEL_CHARS) {
      return jsonError(c, 400, "bad_request", `model exceeds ${MAX_MODEL_CHARS} characters`);
    }
    const name = body?.["name"];
    if (typeof name !== "string" || name.trim().length === 0) {
      return jsonError(c, 400, "bad_request", "name is required and must be non-empty");
    }
    if (name.length > MAX_AGENT_NAME_CHARS) {
      return jsonError(c, 400, "bad_request", `name exceeds ${MAX_AGENT_NAME_CHARS} characters`);
    }
    // The pairing is refused here, not only in the picker, and routing is read from the harness itself.
    // A busy or failed read is 503, never routing null, which means the harness answered nothing.
    let routing: Awaited<ReturnType<AgentCapabilityReader["capabilities"]>>["routing"] = null;
    if (asks !== null) {
      try {
        routing = (await asks.capabilities(harness, AbortSignal.timeout(CAPABILITY_READ_BUDGET_MS)))
          .routing;
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        return jsonError(
          c,
          503,
          error instanceof AgentAskError ? error.code : "model_failed",
          `${harness} could not be asked what it can be pointed at right now: ${detail}`,
        );
      }
    }
    // The live catalogue: the default BUILTIN_CATALOGUE refuses every plugin pairing that would start (Q3.485).
    const refusal = hostable(harness, system, routing, machineOf());
    if (refusal !== null) {
      return jsonError(c, 400, "incompatible_pairing", refusal, { harness, system });
    }
    return { name: name.trim(), harness, system, model: model.trim() };
  };

  app.post("/custom-agents", write, async (c) => {
    if (systems === null) {
      return jsonError(c, 503, "systems_unavailable", "this daemon has no durable store for systems");
    }
    const draft = await readAssembledAgent(c);
    if (draft instanceof Response) return draft;
    // Minted against the store: save is an upsert, so a colliding id would silently overwrite a preset.
    let id = `ca_${randomBytes(4).toString("hex")}`;
    for (let attempt = 0; systems.customAgents.get(id) !== null; attempt += 1) {
      if (attempt >= 8) {
        return jsonError(c, 503, "systems_unavailable", "could not mint an id for this agent");
      }
      id = `ca_${randomBytes(4).toString("hex")}`;
    }
    const one = { id, ...draft, createdAt: Date.now() };
    systems.customAgents.save(one);
    return c.json({ customAgent: one }, 201);
  });

  // Every field required. A harness edit demotes existing sessions to the bare harness, see ManagedSession.assembled.
  app.patch("/custom-agents/:id", write, async (c) => {
    if (systems === null) {
      return jsonError(c, 503, "systems_unavailable", "this daemon has no durable store for systems");
    }
    const stored = systems.customAgents.get(c.req.param("id") ?? "");
    if (stored === null) {
      return jsonError(c, 404, "custom_agent_not_found", "no such agent");
    }
    const draft = await readAssembledAgent(c);
    if (draft instanceof Response) return draft;
    // Looked up again: the capability read above takes seconds, and the upsert would resurrect a row deleted meanwhile.
    if (systems.customAgents.get(stored.id) === null) {
      return jsonError(c, 404, "custom_agent_not_found", "no such agent");
    }
    const one = { id: stored.id, ...draft, createdAt: stored.createdAt };
    systems.customAgents.save(one);
    return c.json({ customAgent: one });
  });

  // An unknown id is 200 removed false, never 404: the transport replays DELETE.
  // The remove runs either way, so a row this build cannot parse stays deletable.
  app.delete("/custom-agents/:id", write, (c) => {
    if (systems === null) {
      return jsonError(c, 503, "systems_unavailable", "this daemon has no durable store for systems");
    }
    const id = c.req.param("id") ?? "";
    const removed = systems.customAgents.get(id) !== null;
    systems.customAgents.remove(id);
    systems.strip.forget("custom", id);
    return c.json({ removed, id });
  });

  // The strip is stored and returned as sent; which refs still name something is the client's decision.

  // A saved value overrides REEMOAT_IDLE_PARK_MINUTES, which is only the default (Q2.225).
  app.get("/settings", read, (c) => {
    return c.json({ settings: registry.machineSettings() });
  });

  app.patch("/settings", write, async (c) => {
    if (machineSettings === null) {
      return jsonError(c, 503, "settings_unavailable", "this daemon has no durable store for settings");
    }
    const body = await requireJson(c);
    if (body instanceof Response) return body;

    // The whole body is validated before any key is written, so a refusal changes nothing.
    const wanted: [MachineSettingKey, string][] = [];
    for (const [key, value] of Object.entries(body)) {
      if (!isMachineSettingKey(key)) {
        return jsonError(c, 400, "unknown_setting", `this daemon has no setting called "${key}"`);
      }
      const refusal = MACHINE_SETTING_RULES[key](value);
      if (refusal !== null) return jsonError(c, 400, "invalid_setting", refusal);
      if (key === "runCommands" && registry.runCommandsState === "locked_off") {
        return jsonError(c, 409, "setting_locked", "REEMOAT_RUN_COMMANDS switched running commands off on this machine for good");
      }
      wanted.push([key, String(value)]);
    }
    for (const [key, value] of wanted) machineSettings.write(key, value);
    registry.applyMachineSettings();
    // Off means nothing runs, so what was running stops with the switch (Q1.664).
    if (registry.runCommandsState !== "on") void runs.stopAll();
    return c.json({ saved: true, settings: registry.machineSettings() });
  });

  // Who may open an encrypted channel to this machine. machine:admin throughout: the list is who can reach this computer.
  const devicesAnswer = (c: Context<AppEnv>, gate: DeviceGate): DevicesAnswer => ({
    lock: gate.locked,
    lockedByHand: gate.lockedByHand,
    localOnly: gate.localOnly,
    fingerprint: gate.fingerprint(),
    you: c.get("principal").keyThumbprint,
    devices: gate.list(),
  });
  const noDevices = (c: Context<AppEnv>) =>
    jsonError(c, 503, "devices_unavailable", "this daemon keeps no list of devices");

  app.get("/devices", admin, (c) => {
    if (devices === null) return noDevices(c);
    return c.json(devicesAnswer(c, devices));
  });

  app.put("/devices/lock", admin, async (c) => {
    if (devices === null) return noDevices(c);
    const body = await requireJson(c);
    if (body instanceof Response) return body;
    const on = body["on"];
    if (typeof on !== "boolean") return jsonError(c, 400, "bad_request", "on must be true or false");
    const localOnly = body["localOnly"];
    if (localOnly !== undefined && typeof localOnly !== "boolean") {
      return jsonError(c, 400, "bad_request", "localOnly must be true or false");
    }
    if (!on && localOnly === true) return jsonError(c, 400, "bad_request", "localOnly needs the lock on");
    // The list is of keys that opened a channel; a listener reachable without the relay lets a signed token in with none.
    if (on && options.listensOn === "beyond") {
      return jsonError(
        c,
        409,
        "lock_needs_loopback",
        "this daemon listens beyond this computer (REEMOAT_HOST), where the lock does not apply; bind it to 127.0.0.1 first",
      );
    }

    // Whoever turns the lock on stays in: a caller no channel ever recorded names its own key, checked against its capability.
    const offered = body["device"];
    const principal = c.get("principal");
    if (on && offered !== undefined) {
      const record = typeof offered === "object" && offered !== null ? (offered as Record<string, unknown>) : {};
      const key = typeof record["publicKey"] === "string" ? record["publicKey"] : "";
      const bytes = decodeDeviceKey(key);
      const kth = bytes === null ? null : jwkThumbprint(x25519Jwk(bytes));
      const vouched =
        kth !== null && kth === principal.keyThumbprint && devices.vouch(key, kth, principal, readDeviceDescription(offered));
      if (!vouched) return jsonError(c, 400, "invalid_device", "that key is not the one this capability was issued to");
    }
    devices.setLocked(on, localOnly);
    return c.json(devicesAnswer(c, devices));
  });

  // A key named by a device already let in, for one that has not asked yet; the asker compared its code on the other screen (Q1.665).
  app.post("/devices", admin, async (c) => {
    if (devices === null) return noDevices(c);
    const body = await requireJson(c);
    if (body instanceof Response) return body;
    const publicKey = typeof body["publicKey"] === "string" ? body["publicKey"] : "";
    const bytes = decodeDeviceKey(publicKey);
    const kind = body["kind"] ?? "device";
    const ref = body["ref"] ?? null;
    if (bytes === null) return jsonError(c, 400, "invalid_device", "publicKey is an X25519 public key, 43 characters of unpadded base64url");
    if (kind !== "device" && kind !== "machine") return jsonError(c, 400, "bad_request", "kind is device or machine");
    if (ref !== null && (typeof ref !== "string" || ref.length === 0 || ref.length > 64)) {
      return jsonError(c, 400, "bad_request", "ref is an id of at most 64 characters");
    }
    const kth = jwkThumbprint(x25519Jwk(bytes));
    devices.add({ publicKey, kth, kind, ref, subject: c.get("principal").subject }, readDeviceDescription(body));
    return c.json({ added: true, id: kth, ...devicesAnswer(c, devices) }, 201);
  });

  // Takes the id or the code somebody read off the waiting screen.
  app.post("/devices/:id/approve", admin, (c) => {
    if (devices === null) return noDevices(c);
    const found = devices.find(c.req.param("id") ?? "");
    if (found === null) return jsonError(c, 404, "device_not_found", "no such device is waiting or known here");
    devices.approve(found.kth);
    return c.json({ approved: true, id: found.kth, ...devicesAnswer(c, devices) });
  });

  // An unknown id is 200 removed false: the transport replays DELETE. Ends that key's open channels.
  app.delete("/devices/:id", admin, (c) => {
    if (devices === null) return noDevices(c);
    const id = c.req.param("id") ?? "";
    // Removing the key this request rides on would end the channel carrying its own answer.
    if (id === c.get("principal").keyThumbprint) {
      return jsonError(c, 409, "own_device", "this is the device asking; remove it from another one");
    }
    return c.json({ removed: devices.remove(id), id, ...devicesAnswer(c, devices) });
  });

  app.get("/agent-strip", read, (c) => {
    if (systems === null) {
      return jsonError(c, 503, "systems_unavailable", "this daemon has no durable store for systems");
    }
    return c.json({ entries: systems.strip.list() });
  });

  // PUT replaces the whole list. Duplicates are refused here rather than as a primary-key 500; refs are never validated.
  const readStripEntries = async (c: Context<AppEnv>): Promise<AgentStripEntry[] | Response> => {
    const body = await readJsonObject(c);
    if (body === null) return jsonError(c, 400, "bad_request", "expected a JSON object body");
    const raw = body["entries"];
    if (!Array.isArray(raw)) return jsonError(c, 400, "bad_request", "entries must be an array");
    if (raw.length > MAX_STRIP_ENTRIES) {
      return jsonError(c, 400, "bad_request", `entries exceeds ${MAX_STRIP_ENTRIES} items`);
    }
    const entries: AgentStripEntry[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
      if (typeof item !== "object" || item === null || Array.isArray(item)) {
        return jsonError(c, 400, "bad_request", "each entry must be an object");
      }
      const one = item as Record<string, unknown>;
      const kind = one["kind"];
      if (kind !== "harness" && kind !== "custom") {
        return jsonError(c, 400, "bad_request", 'kind must be "harness" or "custom"');
      }
      const ref = one["ref"];
      if (typeof ref !== "string" || ref.length === 0) {
        return jsonError(c, 400, "bad_request", "ref must be a non-empty string");
      }
      if (ref.length > MAX_STRIP_REF_CHARS) {
        return jsonError(c, 400, "bad_request", `ref exceeds ${MAX_STRIP_REF_CHARS} characters`);
      }
      const hidden = one["hidden"];
      if (typeof hidden !== "boolean") {
        return jsonError(c, 400, "bad_request", "hidden must be a boolean");
      }
      const key = `${kind}:${ref}`;
      if (seen.has(key)) {
        return jsonError(c, 400, "bad_request", `entries names ${key} twice`);
      }
      seen.add(key);
      entries.push({ kind, ref, hidden });
    }
    return entries;
  };

  app.put("/agent-strip", write, async (c) => {
    if (systems === null) {
      return jsonError(c, 503, "systems_unavailable", "this daemon has no durable store for systems");
    }
    const entries = await readStripEntries(c);
    if (entries instanceof Response) return entries;
    systems.strip.replace(entries);
    return c.json({ saved: true, entries: systems.strip.list() });
  });

  const agentIdParam = (c: Context<AppEnv>): AgentId | null => {
    const value = c.req.param("agent") ?? "";
    return registry.machineCatalogue.harnessState(value) === "enabled" ? value : null;
  };

  // Switched off is 503 naming the switch, never the 400 that blames the caller.
  const noSuchHarness = (c: Context<AppEnv>): Response =>
    registry.machineCatalogue.harnessState(c.req.param("agent") ?? "") === "disabled"
      ? jsonError(
          c,
          503,
          "harness_unavailable",
          "this agent comes from a plugin that is switched off on this machine",
        )
      : jsonError(c, 400, "invalid_agent", "unknown agent");

  app.get("/agent-auth", read, async (c) => {
    const availability = await registry.sessionRuntime.availability();
    const stored = credentials?.list() ?? [];
    return c.json({
      // Both halves: somewhere to record a run, and a host that can allocate a pty.
      loginSupported: logins !== null && registry.sessionRuntime.loginSupported,
      os: process.platform,
      agents: availability.map((agent) => {
        return {
          ...agent,
          credentials: registry.sessionRuntime.credentialSlots(agent.id).map((envName) => {
            const row = stored.find(
              (entry) => entry.agent === agent.id && entry.envName === envName,
            );
            // The secret is never in this response.
            return { envName, set: row !== undefined, updatedAt: row?.updatedAt ?? null };
          }),
          login: loginSupportOf(agent.id),
        };
      }),
    });
  });

  app.put("/agent-auth/:agent", write, async (c) => {
    if (credentials === undefined) {
      return jsonError(c, 503, "credentials_unavailable", "this daemon has no durable store for credentials");
    }
    const agent = agentIdParam(c);
    if (agent === null) return noSuchHarness(c);

    const body = await readJsonObject(c);
    const envName = body?.["envName"];
    const token = body?.["token"];
    if (typeof envName !== "string" || !registry.sessionRuntime.credentialSlots(agent).includes(envName)) {
      return jsonError(c, 400, "bad_request", "envName must be one this agent reads", {
        envNames: registry.sessionRuntime.credentialSlots(agent),
      });
    }
    if (typeof token !== "string" || token.trim().length === 0) {
      return jsonError(c, 400, "bad_request", "token is required and must be non-empty");
    }
    if (token.length > MAX_CREDENTIAL_CHARS) {
      return jsonError(c, 400, "bad_request", `token exceeds ${MAX_CREDENTIAL_CHARS} characters`);
    }

    credentials.save(agent, envName, token.trim());
    registry.sessionRuntime.forgetAvailability();
    // Only a credential arriving clears the refused start; sign-out-ward events must not.
    registry.sessionRuntime.forgetStartRefusal(agent);
    // Secrets are injected at spawn, so running sessions on this agent are restarted to pick the token up.
    const restarting = registry.reloadCredentials(agent);
    return c.json({ saved: true, agent, envName, restarting });
  });

  app.delete("/agent-auth/:agent", write, (c) => {
    if (credentials === undefined) {
      return jsonError(c, 503, "credentials_unavailable", "this daemon has no durable store for credentials");
    }
    // Removes before validating and answers what the lookup saw, so a switched-off plugin's key stays deletable.
    const named = c.req.param("agent") ?? "";
    const envName = c.req.query("envName") ?? "";
    if (named.length === 0 || envName.length === 0) {
      return jsonError(c, 400, "bad_request", "envName is required");
    }
    const agent = agentIdParam(c);
    if (agent !== null && !registry.sessionRuntime.credentialSlots(agent).includes(envName)) {
      return jsonError(c, 400, "bad_request", "envName must be one this agent reads", {
        envNames: registry.sessionRuntime.credentialSlots(agent),
      });
    }
    const had = credentials.list().some((one) => one.agent === named && one.envName === envName);
    credentials.remove(named, envName);
    registry.sessionRuntime.forgetAvailability();
    // Not revived: removing a credential is a sign-out's second half, never its reversal.
    const restarting = registry.reloadCredentials(named, false);
    return c.json({ removed: had, agent: named, envName, restarting });
  });

  // Clears our stored credential first, so it stays cleared if the CLI logout fails; the 502 says which half happened.
  app.post("/agent-auth/:agent/logout", write, async (c) => {
    const agent = agentIdParam(c);
    if (agent === null) return noSuchHarness(c);
    if (!registry.sessionRuntime.loginSupport(agent).canSignOut) {
      return jsonError(
        c,
        503,
        "logout_unsupported",
        `${agent} has no sign-out command; remove its credentials on that machine by hand`,
      );
    }

    let cleared = 0;
    for (const envName of registry.sessionRuntime.credentialSlots(agent)) {
      if (credentials?.list().some((row) => row.agent === agent && row.envName === envName) === true) {
        credentials.remove(agent, envName);
        cleared += 1;
      }
    }

    const result = await registry.sessionRuntime.logout(agent);
    registry.sessionRuntime.forgetAvailability();
    if (result === null) {
      return jsonError(c, 503, "logout_unsupported", `${agent} has no sign-out command`);
    }
    if (!result.ok) return jsonError(c, 502, "logout_failed", result.detail ?? "the CLI refused");
    // Awaited: signing out is a request to stop, and the answer must not precede it.
    const ended = await registry.signOutSessions(agent);
    return c.json({
      signedOut: true,
      agent,
      credentialsCleared: cleared,
      sessionsEnded: ended,
      detail: result.detail,
    });
  });

  // Must answer for harnesses with no login or logout verb. Under /agent-auth so the client's slowRoute prefix gives it the long budget.
  app.post("/agent-auth/:agent/recheck", write, async (c) => {
    const agent = agentIdParam(c);
    if (agent === null) return noSuchHarness(c);
    registry.sessionRuntime.forgetStartRefusal(agent);
    registry.sessionRuntime.forgetAvailability();
    const found = (await registry.sessionRuntime.availability()).find((one) => one.id === agent) ?? null;
    const extras = await agentRowExtras();
    return c.json({
      agent,
      ...(found === null ? { rechecked: false } : { rechecked: true, info: { ...found, ...extras(found) } }),
    });
  });

  app.post("/agent-auth/:agent/login", write, async (c) => {
    if (logins === null) {
      return jsonError(
        c,
        503,
        "login_unsupported",
        "this daemon's runtime will not drive an agent login; paste a token instead",
      );
    }
    const agent = agentIdParam(c);
    if (agent === null) return noSuchHarness(c);

    try {
      const run = await logins.start(agent);
      if (run === null) {
        return jsonError(c, 503, "login_unsupported", "this daemon's runtime will not drive an agent login");
      }
      return c.json(run, 201);
    } catch (error) {
      const message = describeError(error);
      return jsonError(c, 502, "login_failed", message);
    }
  });

  app.get("/agent-auth/login/:loginId", read, (c) => {
    if (logins === null) return jsonError(c, 404, "login_not_found", "no such login");
    const since = Number(c.req.query("since") ?? 0);
    const chunk = logins.read(c.req.param("loginId"), Number.isFinite(since) ? since : 0);
    // A superseded run's id no longer resolves, so a stale wizard cannot read its successor's one-time code.
    if (chunk === null) return jsonError(c, 404, "login_not_found", "no such login");
    if (chunk.done) {
      registry.sessionRuntime.forgetAvailability();
      // A finished sign-in is a credential arriving, so it clears the refused start; kept, start_refused outranks signed_in once signInOffered has gone false.
      // Cleared on the run ending, not on its success.
      registry.sessionRuntime.forgetStartRefusal(chunk.agent);
    }
    return c.json(chunk);
  });

  app.post("/agent-auth/login/:loginId/input", write, async (c) => {
    if (logins === null) return jsonError(c, 404, "login_not_found", "no such login");
    const body = await readJsonObject(c);
    const text = body?.["text"];
    if (typeof text !== "string") {
      return jsonError(c, 400, "bad_request", "text is required");
    }
    if (text.length > MAX_CREDENTIAL_CHARS) {
      return jsonError(c, 400, "bad_request", `text exceeds ${MAX_CREDENTIAL_CHARS} characters`);
    }
    // HTTP rather than the stream: a login code is sent once and needs a confirmed delivery.
    const result = logins.write(c.req.param("loginId"), text);
    if (result.kind === "not_found") return jsonError(c, 404, "login_not_found", "no such login");
    if (result.kind === "not_interactive") {
      return jsonError(
        c,
        400,
        "login_not_interactive",
        "this login reads no input; finish it on the page it printed",
      );
    }
    return c.json(result.view);
  });

  app.delete("/agent-auth/login/:loginId", write, async (c) => {
    if (logins === null) return jsonError(c, 404, "login_not_found", "no such login");
    const cancelled = await logins.cancel(c.req.param("loginId"));
    if (!cancelled) return jsonError(c, 404, "login_not_found", "no such login");
    registry.sessionRuntime.forgetAvailability();
    return c.json({ cancelled: true });
  });

  // Installing a harness: machine:admin on the writes, read on the poll; every handler answers in milliseconds.

  app.get("/agent-install", read, (c) =>
    c.json({ supported: installs !== null, run: installs?.live() ?? null }),
  );

  // Built-in harnesses only: deploy/agents.sh knows its own five names and nothing a plugin added.
  app.post("/agent-install/:agent", admin, (c) => {
    if (installs === null) {
      return jsonError(
        c,
        503,
        "install_unsupported",
        "this daemon will not install agents; run deploy/agents.sh on this machine instead",
      );
    }
    const agent = agentIdParam(c);
    if (agent === null) return noSuchHarness(c);
    const more = moreAgent(agent);
    if (more !== null) {
      return jsonError(c, 503, "harness_not_installable", `this daemon does not install ${more.name}; on this machine: ${more.install}`);
    }
    if (!isBuiltinAgentId(agent)) {
      return jsonError(
        c,
        503,
        "harness_not_installable",
        `${agent} was added by a plugin, and this daemon installs only the harnesses it ships; ` +
          `put it on this machine the way that plugin documents`,
      );
    }
    const started = installs.start(agent);
    if (started.kind === "busy") {
      return jsonError(
        c,
        409,
        "install_busy",
        started.holder.kind === "update"
          ? "this machine is refreshing its agents; try again in a moment"
          : `this machine is installing ${started.holder.agent ?? "an agent"}; try again when it finishes`,
        started.holder,
      );
    }
    if (started.kind === "spawn_failed") {
      return jsonError(c, 502, "install_failed", started.detail);
    }
    return c.json(started.view, 201);
  });

  app.get("/agent-install/runs/:installId", read, (c) => {
    if (installs === null) return jsonError(c, 404, "install_not_found", "no such install");
    const since = Number.parseInt(c.req.query("since") ?? "0", 10);
    const chunk = installs.read(c.req.param("installId"), Number.isFinite(since) ? since : 0);
    if (chunk === null) return jsonError(c, 404, "install_not_found", "no such install");
    return c.json(chunk);
  });

  app.delete("/agent-install/runs/:installId", admin, (c) => {
    if (installs === null) return jsonError(c, 404, "install_not_found", "no such install");
    if (!installs.cancel(c.req.param("installId"))) {
      return jsonError(c, 404, "install_not_found", "no such install");
    }
    return c.json({ cancelled: true });
  });

  app.get("/fs/roots", read, (c) =>
    c.json({
      roots,
      recent: registry.recentCwds(),
    }),
  );

  app.post("/fs/mkdir", write, async (c) => {
    const body = await readJsonObject(c);
    const parent = body?.["parent"];
    const name = body?.["name"];
    if (typeof parent !== "string" || typeof name !== "string") {
      return jsonError(c, 400, "bad_request", "parent and name are both required");
    }
    if (name.length > MAX_DIR_NAME_CHARS) {
      return jsonError(c, 400, "bad_request", `name exceeds ${MAX_DIR_NAME_CHARS} characters`);
    }
    if (parent.length > MAX_PATH_CHARS) {
      return jsonError(c, 400, "bad_request", `parent exceeds ${MAX_PATH_CHARS} characters`);
    }
    try {
      return c.json({ path: await makeDir(parent, name) }, 201);
    } catch (error) {
      if (error instanceof PathError) {
        return jsonError(c, pathErrorStatus(error, 400), error.code, error.message);
      }
      const errno = errnoError(c, error, 400);
      if (errno) return errno;
      throw error;
    }
  });

  app.post("/fs/import", write, async (c) => {
    const refuse = async <T>(answer: () => T): Promise<T> => {
      await cancelBody(c.req.raw.body as ReadableStream<Uint8Array> | null);
      return answer();
    };

    if (registry.isShuttingDown) {
      return refuse(() => jsonError(c, 503, "shutting_down", "the daemon is shutting down"));
    }

    const path = c.req.query("path") ?? "";
    if (path.length === 0) return refuse(() => jsonError(c, 400, "bad_request", "path is required"));
    if (path.length > MAX_PATH_CHARS) {
      return refuse(() => jsonError(c, 400, "bad_request", `path exceeds ${MAX_PATH_CHARS} characters`));
    }

    const requested = c.req.query("name") ?? "";
    const named = sanitizeUploadName(requested);
    if (!named.ok) {
      return refuse(() =>
        jsonError(c, 400, "invalid_name", "that filename cannot be stored", { reason: named.reason }),
      );
    }

    // Content-length is honoured to refuse, never to accept.
    const declared = Number.parseInt(c.req.header("content-length") ?? "", 10);
    if (Number.isFinite(declared) && declared > MAX_IMPORT_BYTES) {
      return refuse(() =>
        jsonError(c, 413, "import_too_large", `an archive may not exceed ${MAX_IMPORT_BYTES} bytes`, {
          limit: MAX_IMPORT_BYTES,
          declared,
        }),
      );
    }

    // One import at a time daemon-wide: nothing here is charged against a budget, so the bound is arrival.
    if (importing) {
      return refuse(() =>
        jsonError(c, 409, "import_busy", "this machine is already unpacking an import"),
      );
    }

    // Claimed before the first await: nothing between the test and the set may suspend.
    importing = true;
    try {
      let target: string;
      try {
        target = await resolveCwd(path);
      } catch (error) {
        if (error instanceof PathError) {
          return refuse(() => jsonError(c, pathErrorStatus(error, 400), error.code, error.message));
        }
        const errno = errnoError(c, error, 400);
        if (errno) return refuse(() => errno);
        await cancelBody(c.req.raw.body as ReadableStream<Uint8Array> | null);
        throw error;
      }

      const body = c.req.raw.body;
      if (body === null) return jsonError(c, 400, "bad_request", "expected a request body");

      const outcome: ImportOutcome = await importArchive({ target, name: named.name, body });

      switch (outcome.kind) {
        case "ok":
          return c.json({ import: outcome.result }, 201);
        case "too_large":
          return jsonError(c, 413, "import_too_large", `an archive may not exceed ${MAX_IMPORT_BYTES} bytes`, {
            limit: MAX_IMPORT_BYTES,
          });
        case "unsupported":
          return jsonError(c, 400, "unsupported_archive", "that is not a .zip or a .tar.gz");
        case "exists":
          return jsonError(c, 409, "import_exists", `${outcome.name} is already here`, { name: outcome.name });
        case "refused": {
          const { error } = outcome;
          if (error.code === "too_large") {
            return jsonError(c, 413, "import_unpacked_too_large", error.message, {
              limit: MAX_IMPORT_UNPACKED_BYTES,
            });
          }
          if (error.code === "too_many") {
            return jsonError(c, 413, "import_too_many_entries", error.message, { limit: MAX_IMPORT_ENTRIES });
          }
          if (error.code === "unsafe") {
            return jsonError(c, 400, "archive_unsafe", error.message, error.refusal);
          }
          if (error.code === "empty") return jsonError(c, 400, "archive_empty", error.message);
          return jsonError(c, 400, "archive_unreadable", error.message);
        }
        case "write_failed":
          return jsonError(c, 503, "import_write_failed", "could not unpack that here", {
            detail: outcome.detail,
          });
      }
    } finally {
      importing = false;
    }
  });

  app.get("/fs/list", read, async (c) => {
    const path = c.req.query("path") ?? null;
    const showHidden = c.req.query("hidden") === "1";
    try {
      return c.json(await listDirs(path, { roots, showHidden }));
    } catch (error) {
      if (error instanceof PathError) {
        return jsonError(c, pathErrorStatus(error, 404), error.code, error.message);
      }
      const errno = errnoError(c, error, 404);
      if (errno) return errno;
      throw error;
    }
  });

  /** What a launch is asked for, read off a body exactly as POST /sessions reads it; a task keeps the first three (Q2.258). */
  interface LaunchSpec {
    agent: AgentId;
    customAgent: string | null;
    cwd: string;
    worktree: WorktreePolicy | undefined;
    branch: string | null;
    nickname: string | null;
    /** Set by POST /sessions alone, and `cwd` is then a placeholder (Q2.283). */
    scratch?: boolean;
  }

  const launchSpecOf =(c: Context<AppEnv>, body: Record<string, unknown>): LaunchSpec | Response => {
    let customAgent: string | null = null;
    let agent: string | undefined;
    const namedPreset = body["customAgent"];
    if (namedPreset !== undefined && namedPreset !== null) {
      if (typeof namedPreset !== "string" || namedPreset.length === 0) {
        return jsonError(c, 400, "bad_request", "customAgent must be a non-empty string");
      }
      if (systems === null) {
        return jsonError(c, 503, "systems_unavailable", "this daemon has no durable store for systems");
      }
      const preset = systems.customAgents.get(namedPreset);
      // custom_agent_not_found, because not_found already means a missing cwd on this route.
      if (preset === null) {
        return jsonError(c, 404, "custom_agent_not_found", "no such agent");
      }
      customAgent = preset.id;
      agent = preset.harness;
      // A preset's system is weighed before any worktree is made: an applySystem failure lands after it.
      if (machineOf().systemState(preset.system) !== "enabled") {
        return jsonError(
          c,
          machineOf().systemState(preset.system) === "disabled" ? 503 : 400,
          machineOf().systemState(preset.system) === "disabled"
            ? "system_unavailable"
            : "invalid_system",
          machineOf().systemState(preset.system) === "disabled"
            ? "this agent is assembled on a provider that comes from a plugin switched off on this machine"
            : "this agent is assembled on a provider this machine no longer offers",
          { system: preset.system },
        );
      }
    } else {
      const named = body["agent"];
      agent = typeof named === "string" ? named : undefined;
    }
    if (typeof agent !== "string" || machineOf().harnessState(agent) === "unknown") {
      return jsonError(c, 400, "invalid_agent", "agent must be one this machine offers", {
        offers: machineOf().harnessIds(),
      });
    }
    if (machineOf().harnessState(agent) === "disabled") {
      return jsonError(
        c,
        503,
        "harness_unavailable",
        "this agent comes from a plugin that is switched off on this machine",
      );
    }
    const cwd = body["cwd"];
    if (typeof cwd !== "string" || cwd.length === 0) {
      return jsonError(c, 400, "bad_request", "cwd is required");
    }

    const raw = body["worktree"];
    let worktree: WorktreePolicy | undefined;
    if (raw === true) worktree = "require";
    else if (raw === false) worktree = "never";
    else if (raw === "auto" || raw === "require" || raw === "never") worktree = raw;
    else if (raw !== undefined) {
      return jsonError(c, 400, "bad_request", 'worktree must be true, false, "auto", "require" or "never"');
    }

    const branchRaw = body["branch"];
    if (branchRaw !== undefined && (typeof branchRaw !== "string" || branchRaw.length === 0 || branchRaw.length > 200)) {
      return jsonError(c, 400, "bad_request", "branch must be a non-empty string of at most 200 characters");
    }
    const branch = typeof branchRaw === "string" ? branchRaw : null;

    // Absent or null picks a free one here, where /meta refuses null: a session always has one.
    const nicknameRaw = body["nickname"];
    if (nicknameRaw !== undefined && nicknameRaw !== null && typeof nicknameRaw !== "string") {
      return nicknameRefused(c, invalidNickname());
    }
    const nickname = typeof nicknameRaw === "string" ? nicknameRaw : null;

    return { agent, customAgent, cwd, worktree, branch, nickname };
  };

  /** One launch and every refusal it has, for the session route and the two task routes that start an agent. */
  const launch = async (c: Context<AppEnv>, spec: LaunchSpec): Promise<ManagedSession | Response> => {
    try {
      return await registry.create(spec);
    } catch (error) {
      return launchRefused(c, error);
    }
  };

  /** A launch's refusal in the words and status the session route has always answered it in; the board's starts throw the same errors. */
  const launchRefused = (c: Context<AppEnv>, error: unknown): Response => {
    if (error instanceof NicknameError) return nicknameRefused(c, error);
    if (error instanceof PathError) {
      return jsonError(c, pathErrorStatus(error, 400), error.code, error.message);
    }
    if (error instanceof WorktreeError) {
      return worktreeError(c, error);
    }
    if (error instanceof SystemRoutingError) {
      return jsonError(c, 502, "system_not_routable", error.message);
    }
    if (error instanceof SessionLimitError) {
      // retryAfterSeconds rides the detail: clients parse the body, never the headers.
      return jsonError(c, 429, error.reason, error.message, {
        retryAfterSeconds: error.retryAfterSeconds,
      });
    }
    if (error instanceof AgentUnavailableError) {
      return jsonError(c, 503, "agent_unavailable", error.message);
    }
    if (error instanceof StartTimeoutError) {
      return jsonError(c, 504, "agent_start_timeout", error.message, {
        sessionId: error.sessionId,
        timeoutMs: error.timeoutMs,
      });
    }
    const message = describeError(error);
    // Through isAuthRequiredMessage, so a remembered refusal gets the same code as the first.
    const code = isAuthRequiredMessage(message) ? "agent_auth_required" : "agent_launch_failed";
    return jsonError(c, 502, code, message);
  };

  app.post("/sessions", write, async (c) => {
    if (registry.isShuttingDown) {
      return jsonError(c, 503, "shutting_down", "the daemon is shutting down");
    }
    const body = await requireJson(c);
    if (body instanceof Response) return body;
    // A chat with no folder (Q2.283): on this route only, since a task names the folder its starts launch in.
    const scratch = body["scratch"];
    if (scratch !== undefined && scratch !== true) {
      return jsonError(c, 400, "bad_request", "scratch must be true when it is sent");
    }
    if (scratch === true && body["cwd"] !== undefined) {
      return jsonError(c, 400, "bad_request", "a chat with no folder takes no cwd");
    }
    const spec = launchSpecOf(c, scratch === true ? { ...body, cwd: "." } : body);
    if (spec instanceof Response) return spec;
    const managed = await launch(c, scratch === true ? { ...spec, scratch: true } : spec);
    if (managed instanceof Response) return managed;
    return c.json({ session: managed.snapshot() }, 201);
  });

  // Another machine's daemon, holding a link capability: the only routes session:message reaches (Q7.150).
  const linkOf = (c: Context<AppEnv>) => c.get("principal").link;
  app.get("/peer/agents", message, (c) => {
    if (peers === null) return jsonError(c, 503, "peers_unavailable", "messages between agents are not served here");
    if (linkOf(c) === null) return jsonError(c, 403, "not_a_link", "only another machine's link may ask this");
    if (!peers.hub.allowed) return jsonError(c, 403, "messaging_off", "messages between agents are switched off on this machine");
    if (!peers.hub.reachesOthers) return jsonError(c, 403, "messaging_isolated", "this machine's sessions message only each other");
    return c.json({ agents: peers.hub.localRows() });
  });

  app.post("/peer/messages", message, async (c) => {
    if (peers === null) return jsonError(c, 503, "peers_unavailable", "messages between agents are not served here");
    const link = linkOf(c);
    if (link === null) return jsonError(c, 403, "not_a_link", "only another machine's link may send this");
    if (registry.isShuttingDown) return jsonError(c, 503, "shutting_down", "the daemon is shutting down");
    const result = await peers.hub.receive(link, await readJsonObject(c));
    // Refused once a shutdown began, which may be why: answered as on entry, so its sender holds it rather than reporting it ended.
    if (!result.ok && registry.isShuttingDown) return jsonError(c, 503, "shutting_down", "the daemon is shutting down");
    // A refusal is an answer the sending agent reads, so it rides a 200 like a delivery does.
    return c.json(result);
  });

  app.post("/peer/notices", message, async (c) => {
    if (peers === null) return jsonError(c, 503, "peers_unavailable", "messages between agents are not served here");
    const link = linkOf(c);
    if (link === null) return jsonError(c, 403, "not_a_link", "only another machine's link may send this");
    if (!peers.hub.allowed) return jsonError(c, 403, "messaging_off", "messages between agents are switched off on this machine");
    if (!peers.hub.reachesOthers) return jsonError(c, 403, "messaging_isolated", "this machine's sessions message only each other");
    const taken = await peers.hub.receiveNotice(link, await readJsonObject(c));
    return taken ? c.body(null, 202) : jsonError(c, 409, "unexpected_notice", "nothing here asked to be told that");
  });

  // The same link and the same two switches as /peer/agents: a board is read wherever its sessions are listed (Q2.259).
  const boardRefused = (c: Context<AppEnv>): Response | null => {
    if (peers === null || tasks === null) return jsonError(c, 503, "tasks_unavailable", "this daemon keeps no tasks");
    if (linkOf(c) === null) return jsonError(c, 403, "not_a_link", "only another machine's link may ask this");
    if (!peers.hub.allowed) return jsonError(c, 403, "messaging_off", "messages between agents are switched off on this machine");
    if (!peers.hub.reachesOthers) return jsonError(c, 403, "messaging_isolated", "this machine's sessions message only each other");
    return null;
  };

  // Every board answer names the board this machine runs, so a machine behind reads the newer one (Q2.266).
  const boardStamp = () => ({ boardRevision: tasks!.engine.current.revision, boardHash: tasks!.engine.current.hash });

  app.get("/peer/tasks", message, (c) => boardRefused(c) ?? c.json({ tasks: tasks!.localRows(), ...boardStamp() }));

  app.get("/peer/projects", message, async (c) => boardRefused(c) ?? c.json(await tasks!.peerProjects()));

  app.get("/peer/board", message, (c) => {
    const refused = boardRefused(c);
    if (refused !== null) return refused;
    const state = tasks!.engine.current;
    return c.json({ revision: state.revision, hash: state.hash, text: state.text });
  });

  // A board another machine just took, kept only where it is the newer, as one read off GET /peer/board would be (Q2.270).
  app.post("/peer/board", message, async (c) => {
    const refused = boardRefused(c);
    if (refused !== null) return refused;
    const body = await readJsonObject(c);
    const revision = body?.["revision"];
    const hash = body?.["hash"];
    const text = body?.["text"];
    if (typeof revision !== "number" || !Number.isInteger(revision) || typeof hash !== "string" || typeof text !== "string") {
      return jsonError(c, 400, "bad_request", "send the board as {revision, hash, text}");
    }
    const adopted = tasks!.engine.adopt({ revision, hash, text, at: Date.now() });
    const state = tasks!.engine.current;
    return c.json({ adopted, revision: state.revision, hash: state.hash });
  });

  // A task's run moving here, its code, and a role asked here: a link with task:handoff, and tasks moving on this machine (Q2.269).
  const handoff = requireScope("task:handoff");
  const moveRefused = (c: Context<AppEnv>): Response | null => {
    const refused = boardRefused(c);
    if (refused !== null) return refused;
    if (!peers!.hub.movesTasks) return jsonError(c, 403, "tasks_stay", "tasks do not move to or from this machine");
    return null;
  };

  app.post("/peer/tasks/:id/handoff", handoff, async (c) => {
    const refused = moveRefused(c);
    if (refused !== null) return refused;
    const link = linkOf(c)!;
    const taken = await tasks!.engine.receiveHandoff({ machine: link.sourceMachineId, label: link.sourceLabel }, await readJsonObject(c));
    if (!taken.ok) return jsonError(c, taken.status, taken.code, taken.message, boardStamp());
    return c.json({ accepted: true, ...boardStamp() });
  });

  app.get("/peer/tasks/:id/code", handoff, async (c) => {
    const refused = moveRefused(c);
    if (refused !== null) return refused;
    const have = c.req.query("have") ?? "";
    const offset = Number(c.req.query("offset") ?? "0");
    if ((have.length > 0 && !/^[0-9a-f]{40,64}$/.test(have)) || !Number.isInteger(offset) || offset < 0) {
      return jsonError(c, 400, "bad_request", "have is a commit and offset a byte position");
    }
    const piece = await tasks!.engine.codePiece(c.req.param("id"), have.length === 0 ? null : have, offset);
    return c.json({ ...(piece.body as Record<string, unknown>), ...boardStamp() }, piece.status);
  });

  app.post("/peer/judge", handoff, async (c) => {
    const refused = moveRefused(c);
    if (refused !== null) return refused;
    const answer = await tasks!.engine.judgeHere(await readJsonObject(c));
    if (typeof answer === "string") return jsonError(c, 400, "bad_request", answer);
    return c.json({ ...answer, ...boardStamp() });
  });

  app.put("/peers/links", admin, async (c) => {
    if (peers === null) return jsonError(c, 503, "peers_unavailable", "messages between agents are not served here");
    const body = await readJsonObject(c);
    const links = linksFromBody(body);
    if (typeof links === "string") return jsonError(c, 400, "bad_request", links);
    const policy = policyFromBody(body);
    if (typeof policy === "string") return jsonError(c, 400, "bad_request", policy);
    const self = selfNameFromBody(body);
    if (typeof self === "string") return jsonError(c, 400, "bad_request", self);
    // Before the links and with no await between: switched off, nothing may go out over the old set (Q1.654).
    if (policy !== null) peers.hub.setPolicy(policy);
    if (self !== null) peers.hub.setMachineName(self.name);
    peers.links.replaceAll(links);
    return c.json({
      links: links.map((link) => ({ id: link.id, target: { id: link.targetMachineId, name: link.targetName }, expiresAt: link.expiresAt })),
      messaging: peers.hub.messagingState(),
    });
  });

  // Tasks: what somebody wants done on this machine, and the sessions doing it (Q2.258).
  const tasksOff = (c: Context<AppEnv>): Response => jsonError(c, 503, "tasks_unavailable", "this daemon keeps no tasks");
  const noTask = (c: Context<AppEnv>): Response => jsonError(c, 404, "task_not_found", "no such task");
  const shuttingDown = (c: Context<AppEnv>): Response => jsonError(c, 503, "shutting_down", "the daemon is shutting down");
  // While a task is on its way to another machine no edit lands here: the copy sent would no longer be the task (Q2.269).
  const movingRefused = (c: Context<AppEnv>): Response | null =>
    tasks !== null && tasks.moving(c.req.param("id") ?? "") ? jsonError(c, 409, "task_moving", "the task is on its way to another machine") : null;

  app.get("/tasks", read, (c) => {
    if (tasks === null) return tasksOff(c);
    const board = tasks.engine.current;
    // board: 1 says this daemon runs the configurable board; an older one says nothing, and is drawn on the default (Q2.264).
    return c.json({
      tasks: tasks.list(),
      now: Date.now(),
      instanceId,
      board: 1,
      boardRevision: board.revision,
      boardHash: board.hash,
      // What went elsewhere, so a reader follows it rather than drawing a copy twice (Q2.269).
      tombstones: tasks.tombstones(),
    });
  });

  app.post("/tasks", write, async (c) => {
    if (tasks === null) return tasksOff(c);
    if (registry.isShuttingDown) return shuttingDown(c);
    const body = await requireJson(c);
    if (body instanceof Response) return body;
    const spec = launchSpecOf(c, body);
    if (spec instanceof Response) return spec;
    if (spec.cwd.length > MAX_PATH_CHARS) return jsonError(c, 400, "bad_request", `cwd may be at most ${MAX_PATH_CHARS} characters`);
    const brief = cleanBrief(body["brief"]);
    if (brief === null) {
      return jsonError(c, 400, "bad_request", `brief must be text of at most ${MAX_TASK_BRIEF_CHARS} characters`, { max: MAX_TASK_BRIEF_CHARS });
    }
    // A form that asks only for the text still gets a named task, by the rule that names a session.
    const title = body["title"] === undefined || body["title"] === null ? deriveSessionTitle(brief) : cleanTitle(body["title"]);
    if (title === null) {
      return jsonError(c, 400, "bad_request", `title must be one line of at most ${MAX_TASK_TITLE_CHARS} characters`, { max: MAX_TASK_TITLE_CHARS });
    }
    const key = body["key"];
    if (key !== undefined && key !== null && (typeof key !== "string" || !TASK_KEY.test(key))) {
      return jsonError(c, 400, "bad_request", `key must be 1 to ${MAX_TASK_KEY_CHARS} letters, digits, hyphens or underscores`);
    }
    const start = body["start"];
    if (start !== undefined && typeof start !== "boolean") return jsonError(c, 400, "bad_request", "start must be true or false");
    const assignee = body["assignee"];
    if (assignee !== undefined && !isTaskAssignee(assignee)) {
      return jsonError(c, 400, "bad_request", `assignee must be one of ${TASK_ASSIGNEES.join(", ")}`, { assignees: TASK_ASSIGNEES });
    }
    const status = body["status"];
    if (status !== undefined && !(CREATED_TASK_STATUSES as readonly unknown[]).includes(status)) {
      return jsonError(c, 400, "bad_request", `status must be one of ${CREATED_TASK_STATUSES.join(", ")}`, { statuses: CREATED_TASK_STATUSES });
    }
    if (status !== undefined && start === true) return jsonError(c, 400, "bad_request", "a task that starts is running: name a status or a start, not both");
    // The board's own word for where it goes, over an older client's status (Q2.264).
    const column = body["column"];
    if (column !== undefined && column !== null) {
      const target = typeof column === "string" ? columnById(tasks.engine.current.board, column) : null;
      if (target === null || target.kind === "view") return jsonError(c, 400, "bad_request", "column names a column of the board that holds tasks");
      if (start === true || status !== undefined) return jsonError(c, 400, "bad_request", "name a column, a status or a start, not two of them");
    }
    const labels = labelsOf(body["labels"]);
    if (labels === null) return jsonError(c, 400, "bad_request", `labels are up to ${MAX_TASK_LABELS} words of ${MAX_TASK_LABEL_CHARS} characters`);
    const attachments = attachmentIdsOf(c, body["attachments"]);
    if (attachments instanceof Response) return attachments;
    const unstaged = attachments.length === 0 || tasks.files === null ? null : tasks.files.missing(attachments);
    if (attachments.length > 0 && tasks.files === null) return jsonError(c, 503, "uploads_unavailable", "this daemon keeps no task files");
    // A key a task already holds answers that task, whose files the first copy of this request took.
    if (unstaged !== null && (typeof key !== "string" || tasks.byKey(key) === null)) {
      return jsonError(c, 400, "unknown_attachment", "no such upload waiting for a task", { uploadId: unstaged });
    }

    // Written before the launch, so a second copy of this request during a slow start finds the first by its key.
    const made = tasks.create({
      title,
      brief,
      agent: spec.agent,
      customAgent: spec.customAgent,
      // The agent named is the assignee unless the body names another; one that starts holds it (Q2.261, Q2.262).
      assignee: start === true ? "agent" : (assignee ?? "agent"),
      status: (status as StoredTaskStatus | undefined) ?? "ready",
      column: typeof column === "string" ? column : null,
      cwd: spec.cwd,
      key: key ?? null,
      labels,
    });
    if (made === "full") {
      return jsonError(c, 429, "too_many_tasks", `this machine holds ${MAX_TASKS} tasks and none of them is done`, { limit: MAX_TASKS });
    }
    if (made.existing) return c.json({ task: tasks.snapshot(made.task), existing: true });
    // Before any run is started or kicked: its first message carries them.
    const claimed = await tasks.claimFiles(made.task.id, attachments);
    if (!claimed.ok) {
      tasks.remove(made.task.id);
      return taskFilesRefused(c, claimed);
    }
    const holding = tasks.get(made.task.id) ?? made.task;
    if (start !== true) {
      // Put in a column that works, its run starts on its own (Q2.264).
      void tasks.engine.kick(made.task.id);
      return c.json({ task: tasks.snapshot(holding) }, 201);
    }

    const started = await tasks.startNow(holding, { nickname: spec.nickname, worktree: spec.worktree });
    if (started.started === null) {
      // A start that was refused leaves no task behind: sending the same request again is the retry.
      tasks.remove(made.task.id);
      return started.refused === null ? jsonError(c, 409, "task_not_started", "the board did not start this task") : launchRefused(c, started.refused);
    }
    const task = tasks.get(made.task.id) ?? started.task;
    return c.json({ task: tasks.snapshot(task), session: started.started.snapshot(), sent: true }, 201);
  });

  app.patch("/tasks/:id", write, async (c) => {
    if (tasks !== null) {
      const moving = movingRefused(c);
      if (moving !== null) return moving;
    }
    if (tasks === null) return tasksOff(c);
    if (tasks.get(c.req.param("id")) === null) return noTask(c);
    const body = await requireJson(c);
    if (body instanceof Response) return body;
    const change: TaskChange = {};
    if (body["title"] !== undefined) {
      const title = cleanTitle(body["title"]);
      if (title === null) {
        return jsonError(c, 400, "bad_request", `title must be one line of at most ${MAX_TASK_TITLE_CHARS} characters`, { max: MAX_TASK_TITLE_CHARS });
      }
      change.title = title;
    }
    if (body["brief"] !== undefined) {
      const brief = cleanBrief(body["brief"]);
      if (brief === null) {
        return jsonError(c, 400, "bad_request", `brief must be text of at most ${MAX_TASK_BRIEF_CHARS} characters`, { max: MAX_TASK_BRIEF_CHARS });
      }
      change.brief = brief;
    }
    if (body["summary"] !== undefined) {
      const summary = cleanSummary(body["summary"] ?? "");
      if (summary === null) {
        return jsonError(c, 400, "bad_request", `summary must be text of at most ${MAX_TASK_SUMMARY_CHARS} characters`, { max: MAX_TASK_SUMMARY_CHARS });
      }
      change.summary = summary;
    }
    if (body["status"] !== undefined) {
      const status = body["status"];
      if (status === "needs_you") {
        return jsonError(c, 400, "status_not_settable", "needs_you is what the daemon says while a request waits; it cannot be set");
      }
      if (!(STORED_TASK_STATUSES as readonly unknown[]).includes(status)) {
        return jsonError(c, 400, "bad_request", `status must be one of ${STORED_TASK_STATUSES.join(", ")}`, { statuses: STORED_TASK_STATUSES });
      }
      change.status = status as StoredTaskStatus;
      const held = tasks.get(c.req.param("id"));
      if (held !== null && tasks.statusRefused(held, change.status)) {
        return jsonError(c, 409, "task_working", "its agent is at work: only done takes it now, or stop the agent first");
      }
    }
    if (body["labels"] !== undefined) {
      const labels = labelsOf(body["labels"]);
      if (labels === null) return jsonError(c, 400, "bad_request", `labels are up to ${MAX_TASK_LABELS} words of ${MAX_TASK_LABEL_CHARS} characters`);
      change.labels = labels;
    }
    if (body["assignee"] !== undefined) {
      if (!isTaskAssignee(body["assignee"])) {
        return jsonError(c, 400, "bad_request", `assignee must be one of ${TASK_ASSIGNEES.join(", ")}`, { assignees: TASK_ASSIGNEES });
      }
      change.assignee = body["assignee"];
    }
    // Who takes the next start, weighed as a start weighs it; the sessions already on the task keep their own agent.
    if (body["agent"] !== undefined || body["customAgent"] !== undefined || body["cwd"] !== undefined) {
      const held = tasks.get(c.req.param("id"));
      if (held === null) return noTask(c);
      const names = body["agent"] !== undefined || body["customAgent"] !== undefined;
      const spec = launchSpecOf(c, {
        ...(names ? { agent: body["agent"], customAgent: body["customAgent"] } : { agent: held.agent, customAgent: held.customAgent }),
        cwd: body["cwd"] ?? held.cwd,
      });
      if (spec instanceof Response) return spec;
      if (spec.cwd.length > MAX_PATH_CHARS) return jsonError(c, 400, "bad_request", `cwd may be at most ${MAX_PATH_CHARS} characters`);
      change.agent = spec.agent;
      change.customAgent = spec.customAgent;
      change.cwd = spec.cwd;
      // Naming an agent assigns it, in the backlog too, where it moves nothing (Q2.261).
      if (names) change.assignee ??= "agent";
    }
    if (body["rank"] !== undefined) {
      const rank = body["rank"];
      if (rank !== null && !(typeof rank === "number" && Number.isFinite(rank))) {
        return jsonError(c, 400, "bad_request", "rank must be a finite number or null");
      }
      change.rank = rank;
    }
    const attachments = attachmentIdsOf(c, body["attachments"]);
    if (attachments instanceof Response) return attachments;
    if (Object.keys(change).length === 0 && attachments.length === 0) {
      return jsonError(c, 400, "bad_request", "name a title, brief, summary, status, agent, assignee, labels, cwd, rank or attachments to change");
    }
    if (attachments.length > 0) {
      if (tasks.files === null) return jsonError(c, 503, "uploads_unavailable", "this daemon keeps no task files");
      // The files first: one refused leaves the task as it was (Q2.277).
      const claimed = await tasks.claimFiles(c.req.param("id"), attachments);
      if (!claimed.ok) return taskFilesRefused(c, claimed);
    }
    const changed = Object.keys(change).length === 0 ? tasks.get(c.req.param("id")) : tasks.change(c.req.param("id"), change);
    return changed === null ? noTask(c) : c.json({ task: tasks.snapshot(changed) });
  });

  // The task and its attachments; its sessions are conversations of their own and stay.
  app.delete("/tasks/:id", write, (c) => {
    if (tasks !== null) {
      const moving = movingRefused(c);
      if (moving !== null) return moving;
    }
    if (tasks === null) return tasksOff(c);
    return tasks.remove(c.req.param("id")) ? c.json({ deleted: true }) : noTask(c);
  });

  // Another attempt as much as a first one: the body may name a different agent or folder than the task holds.
  app.post("/tasks/:id/start", write, async (c) => {
    if (tasks !== null) {
      const moving = movingRefused(c);
      if (moving !== null) return moving;
    }
    if (tasks === null) return tasksOff(c);
    if (registry.isShuttingDown) return shuttingDown(c);
    const held = tasks.get(c.req.param("id"));
    if (held === null) return noTask(c);
    const body = (await readJsonObject(c)) ?? {};
    const names = body["agent"] !== undefined || body["customAgent"] !== undefined;
    const spec = launchSpecOf(c, {
      ...body,
      ...(names ? {} : { agent: held.agent, customAgent: held.customAgent }),
      cwd: body["cwd"] ?? held.cwd,
    });
    if (spec instanceof Response) return spec;
    if (tasks.engine.runBusy(held)) return jsonError(c, 409, "task_working", "its agent is at work: stop it first, or move the task to done");
    // A start is an assignment: the task holds who and where for this run and the next (Q2.260, Q2.261).
    const assigned = tasks.change(held.id, { agent: spec.agent, customAgent: spec.customAgent, cwd: spec.cwd, assignee: "agent" }) ?? held;
    const started = await tasks.startNow(assigned, { nickname: spec.nickname, worktree: spec.worktree });
    if (started.started === null) {
      // Refused, the task is put back as it was: the same request again is the retry.
      if (tasks.get(held.id) !== null) tasks.restore(held, "a start was refused");
      return started.refused === null ? jsonError(c, 409, "task_not_started", "the board did not start this task") : launchRefused(c, started.refused);
    }
    // Deleted while its agent started: the session is an ordinary one now, and the task is still gone.
    const task = tasks.get(held.id);
    if (task === null) return noTask(c);
    return c.json({ task: tasks.snapshot(task), session: started.started.snapshot(), sent: true }, 201);
  });

  // A person's move: by column or by exit, from where they saw it. Into a column that works, its run starts (Q2.264).
  app.post("/tasks/:id/move", write, async (c) => {
    if (tasks !== null) {
      const moving = movingRefused(c);
      if (moving !== null) return moving;
    }
    if (tasks === null) return tasksOff(c);
    if (registry.isShuttingDown) return shuttingDown(c);
    const held = tasks.get(c.req.param("id"));
    if (held === null) return noTask(c);
    const body = await requireJson(c);
    if (body instanceof Response) return body;
    const to = body["to"];
    const exit = body["exit"];
    const from = body["from"];
    const stop = body["stop"];
    if ((to === undefined) === (exit === undefined)) return jsonError(c, 400, "bad_request", "name a column with to, or an exit with exit");
    if ((to !== undefined && typeof to !== "string") || (exit !== undefined && typeof exit !== "string")) {
      return jsonError(c, 400, "bad_request", "to and exit are names");
    }
    if (from !== undefined && from !== null && typeof from !== "string") return jsonError(c, 400, "bad_request", "from is the column the task was seen in");
    if (stop !== undefined && typeof stop !== "boolean") return jsonError(c, 400, "bad_request", "stop must be true or false");
    if (stop === true) await tasks.stopRun(held.id);
    const moved = tasks.move(held.id, { to: to ?? null, exit: exit ?? null, from: from ?? null });
    if (!moved.ok) {
      const status = moved.code === "task_moved" || moved.code === "task_working" ? 409 : 400;
      return jsonError(c, status, moved.code === "no_column" || moved.code === "no_exit" ? "bad_request" : moved.code, moved.message, {
        column: tasks.get(held.id)?.flow.column ?? null,
      });
    }
    return c.json({ task: tasks.snapshot(moved.task) });
  });

  // The feed: questions read off their sessions, stops, reports and comments; and the history beside it (Q2.265).
  app.get("/tasks/:id/comments", read, (c) => {
    if (tasks === null) return tasksOff(c);
    if (tasks.get(c.req.param("id")) === null) return noTask(c);
    return c.json({ comments: tasks.feed(c.req.param("id")), events: tasks.history(c.req.param("id")) });
  });

  app.post("/tasks/:id/comments", write, async (c) => {
    if (tasks !== null) {
      const moving = movingRefused(c);
      if (moving !== null) return moving;
    }
    if (tasks === null) return tasksOff(c);
    if (tasks.get(c.req.param("id")) === null) return noTask(c);
    const body = await requireJson(c);
    if (body instanceof Response) return body;
    const attachments = attachmentIdsOf(c, body["attachments"]);
    if (attachments instanceof Response) return attachments;
    const text = typeof body["text"] === "string" ? body["text"].trim() : "";
    // Files may go with no words, as a message's may.
    if ((text.length === 0 && attachments.length === 0) || text.length > MAX_COMMENT_CHARS || text.includes("\0")) {
      return jsonError(c, 400, "bad_request", `text is a comment of at most ${MAX_COMMENT_CHARS} characters`, { max: MAX_COMMENT_CHARS });
    }
    if (attachments.length > 0 && tasks.files === null) return jsonError(c, 503, "uploads_unavailable", "this daemon keeps no task files");
    const comment = await tasks.comment(c.req.param("id"), text, attachments);
    if (comment === null) return noTask(c);
    return "ok" in comment ? taskFilesRefused(c, comment) : c.json({ comment }, 201);
  });

  // A file for a task not made yet or a comment not sent yet: staged here until the create or comment names it (Q2.273).
  app.post("/tasks/uploads", write, async (c) => {
    const refuse = async <T>(answer: () => T): Promise<T> => {
      await cancelBody(c.req.raw.body as ReadableStream<Uint8Array> | null);
      return answer();
    };
    if (tasks === null) return refuse(() => tasksOff(c));
    if (registry.isShuttingDown) return refuse(() => shuttingDown(c));
    const files = tasks.files;
    if (files === null) return refuse(() => jsonError(c, 503, "uploads_unavailable", "this daemon keeps no task files"));
    const requested = c.req.query("name") ?? "";
    const named = sanitizeUploadName(requested);
    if (!named.ok) return refuse(() => jsonError(c, 400, "invalid_name", "that filename cannot be stored", { reason: named.reason }));
    const mime = parseMime(c.req.header("content-type"));
    if (mime === undefined) return refuse(() => jsonError(c, 400, "invalid_mime", "content-type must be type/subtype"));
    const declared = Number.parseInt(c.req.header("content-length") ?? "", 10);
    if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES) {
      return refuse(() => jsonError(c, 413, "upload_too_large", `a file may not exceed ${MAX_UPLOAD_BYTES} bytes`, { limit: MAX_UPLOAD_BYTES, declared }));
    }
    const body = c.req.raw.body;
    if (body === null) return jsonError(c, 400, "bad_request", "expected a request body");
    const result = await files.stage({ name: named.name, origName: requested, mime, body: body as ReadableStream<Uint8Array> });
    switch (result.kind) {
      case "ok":
        return c.json(
          { upload: { uploadId: result.row.uploadId, name: result.row.name, originalName: result.row.origName, mime: result.row.mime, bytes: result.row.bytes, createdAt: result.row.createdAt } },
          201,
        );
      case "too_large":
        return jsonError(c, 413, "upload_too_large", `a file may not exceed ${MAX_UPLOAD_BYTES} bytes`, { limit: MAX_UPLOAD_BYTES });
      case "quota":
        return jsonError(c, 413, "upload_quota_exceeded", "files not yet given to a task already fill this machine's space for them", { limit: MAX_SESSION_UPLOAD_BYTES, used: result.used });
      case "too_many":
        return jsonError(c, 409, "upload_limit", `${MAX_UPLOADS_PER_SESSION} files are already waiting to be given to a task`, { limit: MAX_UPLOADS_PER_SESSION });
      case "rate": {
        const seconds = Math.max(1, Math.ceil(result.retryAfterMs / 1000));
        c.header("Retry-After", String(seconds));
        return jsonError(c, 429, "upload_rate_limited", `too much has been uploaded for tasks lately — try again in ${seconds}s`, {
          limit: UPLOAD_RATE_BYTES,
          windowMs: UPLOAD_RATE_WINDOW_MS,
          retryAfterMs: result.retryAfterMs,
        });
      }
      case "write_failed":
        return jsonError(c, 503, "upload_write_failed", "that file could not be stored", { detail: result.detail });
    }
  });

  app.get("/tasks/:id/files/:fileId", read, async (c) => {
    if (tasks === null) return tasksOff(c);
    if (tasks.get(c.req.param("id")) === null) return noTask(c);
    const file = tasks.file(c.req.param("id"), c.req.param("fileId"));
    if (file === null) return jsonError(c, 404, "upload_not_found", "this task keeps no such file");
    return serveFile(c, file.path, file.name);
  });

  // The account's board, as YAML: read whole, written whole against the revision it was read at (Q2.266).
  app.get("/board", read, (c) => {
    if (tasks === null) return tasksOff(c);
    const state = tasks.engine.current;
    return c.json({ version: 1, revision: state.revision, hash: state.hash, text: state.text, board: state.board });
  });

  app.put("/board", write, async (c) => {
    if (tasks === null) return tasksOff(c);
    const type = c.req.header("content-type") ?? "";
    let text: string;
    if (/^application\/json\b/i.test(type)) {
      const body = await readJsonObject(c);
      if (body === null || typeof body["text"] !== "string") return jsonError(c, 400, "bad_request", "send the board's YAML as text");
      text = body["text"];
    } else {
      text = await c.req.text();
    }
    const match = c.req.header("if-match");
    const revision = match === undefined ? null : Number(match.replace(/^W\//, "").replace(/"/g, ""));
    if (revision !== null && !Number.isInteger(revision)) return jsonError(c, 400, "bad_request", "If-Match names the revision the board was read at");
    const put = tasks.engine.putBoard(text, revision);
    if (!put.ok && put.kind === "conflict") {
      return jsonError(c, 409, "board_revision", `the board is at revision ${put.state.revision} now`, {
        revision: put.state.revision,
        hash: put.state.hash,
        text: put.state.text,
      });
    }
    if (!put.ok && put.kind === "invalid") {
      return jsonError(c, 400, "board_invalid", formatBoardError(put.errors[0]!), { errors: put.errors.map((one) => ({ ...one, text: formatBoardError(one) })) });
    }
    if (!put.ok) return jsonError(c, 400, "bad_request", "the board was not taken");
    if (put.changed) tasks.spreadBoard();
    return c.json({ version: 1, revision: put.state.revision, hash: put.state.hash, text: put.state.text, changed: put.changed });
  });

  // The config agent: one session per account, started and found here, drawn by the app from Edit board alone (Q2.270).
  const boardAgentOf = (c: Context<AppEnv>, session: ManagedSession | null): Response => c.json({ session: session?.snapshot() ?? null });

  app.get("/board/agent", read, (c) => {
    if (tasks?.boardAgents == null) return tasksOff(c);
    return boardAgentOf(c, tasks.boardAgents.current());
  });

  app.post("/board/agent", write, async (c) => {
    if (tasks?.boardAgents == null) return tasksOff(c);
    if (registry.isShuttingDown) return jsonError(c, 503, "shutting_down", "the daemon is shutting down");
    const body = await requireJson(c);
    if (body instanceof Response) return body;
    const replace = body["replace"];
    if (replace !== undefined && typeof replace !== "boolean") return jsonError(c, 400, "bad_request", "replace must be a boolean");
    // The folder is this daemon's own; the agent is weighed as any launch's.
    const spec = launchSpecOf(c, { agent: body["agent"], customAgent: body["customAgent"], cwd: "." });
    if (spec instanceof Response) return spec;
    try {
      const started = await tasks.boardAgents.start({ agent: spec.agent, customAgent: spec.customAgent }, replace === true);
      return c.json({ session: started.session.snapshot() }, started.created ? 201 : 200);
    } catch (error) {
      return launchRefused(c, error);
    }
  });

  app.delete("/board/agent", write, async (c) => {
    if (tasks?.boardAgents == null) return tasksOff(c);
    return c.json({ retired: await tasks.boardAgents.retire() });
  });

  app.put("/tasks/:id/sessions/:sessionId", write, (c) => {
    if (tasks !== null) {
      const moving = movingRefused(c);
      if (moving !== null) return moving;
    }
    if (tasks === null) return tasksOff(c);
    const task = tasks.get(c.req.param("id"));
    if (task === null) return noTask(c);
    const managed = registry.get(c.req.param("sessionId"));
    if (managed === undefined) return notFound(c);
    const attached = tasks.attach(task, managed);
    void tasks.engine.kick(attached.id);
    return c.json({ task: tasks.snapshot(attached) });
  });

  app.delete("/tasks/:id/sessions/:sessionId", write, (c) => {
    if (tasks !== null) {
      const moving = movingRefused(c);
      if (moving !== null) return moving;
    }
    if (tasks === null) return tasksOff(c);
    const task = tasks.get(c.req.param("id"));
    if (task === null) return noTask(c);
    if (!tasks.detach(task.id, c.req.param("sessionId"))) {
      return jsonError(c, 404, "not_attached", "that session is not attached to this task");
    }
    return c.json({ task: tasks.snapshot(task) });
  });

  // Rides the poll every app already makes, so a device asking to be let in is noticed without a second request.
  // Absent for a caller without machine:admin, who could do nothing about it; the count absent at zero.
  const waitingDevices = (c: Context<AppEnv>): { devicesPending?: number; lockedByHand?: boolean } => {
    if (devices === null || !hasScope(c.get("principal"), "machine:admin")) return {};
    try {
      const waiting = devices.pendingCount();
      return { lockedByHand: devices.lockedByHand, ...(waiting === 0 ? {} : { devicesPending: waiting }) };
    } catch {
      // A device list that cannot be read is no reason to fail the session listing.
      return {};
    }
  };

  app.get("/sessions", read, (c) => {
    const all = registry.list().map((session) => session.snapshot({ listing: true }));
    const limitParam = c.req.query("limit");
    const limit = limitParam === undefined ? null : Math.max(0, boundedInt(limitParam, 0));

    if (limit === null) {
      return c.json({ sessions: all, total: all.length, truncated: false, now: Date.now(), instanceId, ...waitingDevices(c) });
    }

    // Ranked, so a cut only drops what nobody waits on; `total` and `truncated` are always present.
    const ranked = [...all].sort((a, b) => listRank(a) - listRank(b) || b.createdAt - a.createdAt);
    const sessions = ranked.slice(0, limit);
    return c.json({
      sessions,
      total: all.length,
      truncated: sessions.length < all.length,
      now: Date.now(),
      instanceId,
      ...waitingDevices(c),
    });
  });

  app.get("/sessions/:id", read, withSession((c, managed) => {
    return c.json({ session: managed.snapshot({ fullConfig: true }) });
  }));

  app.delete("/sessions/:id", write, withSession(async (c, managed) => {
    void runs.stopSession(managed.id);
    await managed.stop("stopped");
    return c.json({ session: managed.snapshot() });
  }));

  app.post("/sessions/:id/resume", write, withSession(async (c, managed) => {
    if (registry.isShuttingDown) {
      return jsonError(c, 503, "shutting_down", "the daemon is shutting down");
    }

    const gate = await workspaceReady(c, managed);
    if (gate) return gate;

    try {
      await managed.resume();
      return c.json({ resumed: true, session: managed.snapshot() });
    } catch (error) {
      const failure = describeResumeFailure(error);
      const detail: Record<string, unknown> =
        error instanceof StartTimeoutError
          ? { sessionId: error.sessionId, timeoutMs: error.timeoutMs }
          : failure.status === 409
            ? { status: managed.status }
            : { session: managed.snapshot() };
      return jsonError(c, failure.status, failure.code, failure.message, detail);
    }
  }));

  app.post("/sessions/:id/prompt", write, withSession(async (c, managed) => {
    if (registry.isShuttingDown) {
      return jsonError(c, 503, "shutting_down", "the daemon is shutting down");
    }

    const body = await readJsonObject(c);
    const key = body?.["key"];
    if (key === undefined || key === null) return await acceptPrompt(c, managed, body, () => {});
    if (typeof key !== "string" || !SEND_KEY.test(key)) {
      return jsonError(c, 400, "bad_request", "key must be 1 to 64 letters, digits, hyphens or underscores");
    }
    // Ahead of every other check: a repeat is answered as its first was, whatever has become of the session since (Q5.123).
    const once = await managed.sendOnce(key, () => acceptPrompt(c, managed, body, (answer) => managed.recordAnsweredSend(key, answer)));
    if ("sent" in once) return once.sent;
    return c.json({ ...once.answered, repeat: true, session: managed.snapshot() }, 202);
  }));

  /** The one way a message is taken from a person. `taken` is told each 202 before it is written, so a repeat can be given the same. */
  const acceptPrompt = async (
    c: Context,
    managed: ManagedSession,
    body: Record<string, unknown> | null,
    taken: (answer: Record<string, unknown>) => void,
  ): Promise<Response> => {
    const accepted = (answer: Record<string, unknown>): Response => {
      taken(answer);
      return c.json({ ...answer, session: managed.snapshot() }, 202);
    };
    const attachments = body?.["attachments"];
    const ids: string[] = [];
    if (attachments !== undefined) {
      if (!Array.isArray(attachments)) {
        return jsonError(c, 400, "bad_request", "attachments must be an array of upload ids");
      }
      if (attachments.length > MAX_PROMPT_ATTACHMENTS) {
        return jsonError(c, 400, "too_many_attachments", `at most ${MAX_PROMPT_ATTACHMENTS} files per message`, {
          limit: MAX_PROMPT_ATTACHMENTS,
        });
      }
      for (const id of attachments) {
        if (typeof id !== "string" || id.length === 0 || id.length > 64) {
          return jsonError(c, 400, "bad_request", "each attachment must be a non-empty upload id");
        }
        ids.push(id);
      }
    }

    let staged: UploadRow[] = [];
    if (ids.length > 0) {
      if (!uploads) return jsonError(c, 503, "uploads_unavailable", "this daemon has no upload store");
      // Keyed on session and id, so another session's upload is missing rather than forbidden.
      const found = uploads.resolve(managed.id, ids);
      if (!found.ok) {
        return jsonError(c, 400, "unknown_attachment", "no such upload on this session", {
          uploadId: found.missing,
        });
      }
      staged = found.rows;
    }

    // Text is required unless files came with it; the client must not invent text for a file-only message.
    const text = body?.["text"];
    if (typeof text !== "string") {
      return jsonError(c, 400, "bad_request", "text must be a string");
    }
    if (text.trim().length === 0 && staged.length === 0) {
      return jsonError(c, 400, "bad_request", "send some text, a file, or both");
    }
    if (text.length > MAX_PROMPT_CHARS) {
      return jsonError(c, 400, "bad_request", `text exceeds ${MAX_PROMPT_CHARS} characters`);
    }

    // Shared with messages from other agents. A restart is waited out rather than answered turn_in_flight; no signed-in probe (Q7.99).
    // The workspace is checked on every message: a folder deleted while open otherwise surfaces as an agent's internal error.
    const readiness = await registry.readyForMessage(managed, "person");
    if (readiness !== "ready") return workspaceRefused(c, managed, readiness);

    // /clear is carried out here, not forwarded: claude forks underneath ACP and never reports the new id. Exact match only.
    if (staged.length === 0 && clearsContext(managed.agent, text.trim(), managed.agentCommands.commands)) {
      const cleared = await managed.clearContext(text.trim());
      switch (cleared.kind) {
        case "cleared":
          return accepted({ accepted: true, cleared: true, seq: cleared.seq });
        case "busy":
          return jsonError(c, 409, "turn_in_flight", "a turn is already in flight", {
            status: cleared.status,
            pendingPermissions: managed.snapshot().pendingPermissions,
            pendingElicitations: managed.snapshot().pendingElicitations,
          });
        case "not_ready":
          return jsonError(c, 409, "session_not_ready", "the agent has not finished starting", {
            status: cleared.status,
          });
        case "terminal":
          return jsonError(c, 409, "session_terminal", "this session has ended", {
            status: cleared.status,
            exit: cleared.exit,
          });
      }
    }

    // To a task that waits on a comment, the message is that comment: the run it wakes sends it, here or where it runs (Q2.282).
    const comment = tasks === null ? null : await tasks.chatMessage(managed, text, staged);
    if (comment !== null) {
      if ("ok" in comment) return taskFilesRefused(c, comment);
      // A seq either way, so a client that reads only seq settles its echo; `here` says whether this conversation got it.
      return accepted({
        accepted: true,
        seq: comment.seq ?? managed.log.stats().lastSeq,
        taskComment: { taskId: comment.taskId, commentId: comment.comment.id, column: comment.column, columnTitle: comment.columnTitle, here: comment.seq !== null },
      });
    }

    // Resolved from what this daemon already holds, so a machine that is slow to list never delays a message (Q2.246).
    const note = peers?.hub.mentionNote(managed.id, text) ?? null;
    const result = managed.prompt(text, staged, null, note);
    switch (result.kind) {
      case "accepted":
        return accepted({ accepted: true, turn: result.turn, seq: result.seq });
      // A running turn is not a refusal: sendMidTurn steers or queues, both a 202 carrying the seq.
      case "turn_in_flight": {
        const mid = await managed.sendMidTurn(text, staged, null, note);
        switch (mid.kind) {
          case "steered":
            return accepted({ accepted: true, steered: true, turn: mid.turn, seq: mid.seq });
          case "queued":
            return accepted({ accepted: true, queued: true, id: mid.id, seq: mid.seq, position: mid.position });
          case "accepted":
            return accepted({ accepted: true, turn: mid.turn, seq: mid.seq });
          case "queue_full":
            return jsonError(c, 429, "prompt_queue_full", "too many messages are already waiting or in flight for this session", {
              limit: mid.limit,
            });
          case "busy":
            return jsonError(c, 409, "session_busy", "this session's context is being cleared", {
              status: mid.status,
            });
          case "not_ready":
            return jsonError(c, 409, "session_not_ready", "the agent has not finished starting", {
              status: mid.status,
            });
          case "terminal":
            return jsonError(c, 409, "session_terminal", "this session has ended", {
              status: mid.status,
              exit: mid.exit,
            });
        }
        break;
      }
      case "busy":
        // The code stays turn_in_flight: deployed clients read it and daemoncheck pins it.
        return jsonError(c, 409, "turn_in_flight", "a turn is already in flight", {
          status: result.status,
          pendingPermissions: managed.snapshot().pendingPermissions,
          pendingElicitations: managed.snapshot().pendingElicitations,
        });
      case "not_ready":
        return jsonError(c, 409, "session_not_ready", "the agent has not finished starting", {
          status: result.status,
        });
      case "terminal":
        return jsonError(c, 409, "session_terminal", "this session has ended", {
          status: result.status,
          exit: result.exit,
        });
    }
  };

  // No body is read. no_turn is a 200 with cancelled false, a lost race; terminal and not_ready stay 409.
  app.post("/sessions/:id/cancel", write, withSession(async (c, managed) => {
    const result = await managed.cancelTurn();
    switch (result.kind) {
      case "cancelled":
        return c.json({
          cancelled: true,
          turn: result.turn,
          settled: result.settled,
          session: managed.snapshot(),
        });
      case "no_turn":
        return c.json({ cancelled: false, turn: null, settled: true, session: managed.snapshot() });
      case "busy":
        return jsonError(c, 409, "session_busy", "this session's context is being cleared", {
          status: result.status,
        });
      case "not_ready":
        return jsonError(c, 409, "session_not_ready", "the agent has not finished starting", {
          status: result.status,
        });
      case "terminal":
        return jsonError(c, 409, "session_terminal", "this session has ended", {
          status: result.status,
          exit: result.exit,
        });
    }
  }));

  // The task id is looked up in the set this session announced. stopped false is a 200, a lost race; 404 only for an id never announced.
  app.post("/sessions/:id/async-tasks/:taskId/stop", write, withSession(async (c, managed) => {
    const result = await managed.stopBackgroundTask(c.req.param("taskId"));
    switch (result.kind) {
      case "answered":
        return c.json({ stopped: result.stopped, session: managed.snapshot() });
      case "no_task":
        return jsonError(c, 404, "task_not_found", "this session has no such background task");
      case "failed":
        return jsonError(c, 502, "agent_error", `the agent could not stop it: ${result.detail}`);
      case "not_ready":
        return jsonError(c, 409, "session_not_ready", "the agent has not finished starting", {
          status: result.status,
        });
      case "terminal":
        return jsonError(c, 409, "session_terminal", "this session has ended", {
          status: result.status,
          exit: result.exit,
        });
    }
  }));

  // The filename rides the name query parameter: CORS_ALLOW_HEADERS is shared with the relay and admits no new header. A terminal session still accepts uploads.
  app.post("/sessions/:id/uploads", write, async (c) => {
    const refuse = async <T>(answer: () => T): Promise<T> => {
      await cancelBody(c.req.raw.body as ReadableStream<Uint8Array> | null);
      return answer();
    };

    const managed = sessionOf(c);
    if (!managed) return refuse(() => notFound(c));
    if (registry.isShuttingDown) {
      return refuse(() => jsonError(c, 503, "shutting_down", "the daemon is shutting down"));
    }
    if (!uploads) {
      return refuse(() => jsonError(c, 503, "uploads_unavailable", "this daemon has no upload store"));
    }

    const requested = c.req.query("name") ?? "";
    const named = sanitizeUploadName(requested);
    if (!named.ok) {
      return refuse(() =>
        jsonError(c, 400, "invalid_name", "that filename cannot be stored", { reason: named.reason }),
      );
    }

    const mime = parseMime(c.req.header("content-type"));
    if (mime === undefined) {
      return refuse(() => jsonError(c, 400, "invalid_mime", "content-type must be type/subtype"));
    }

    // Honoured to refuse, never to accept: the Uploads.receive counter bounds the body, and the header keeps an honest 413 over the relay.
    const declared = Number.parseInt(c.req.header("content-length") ?? "", 10);
    if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES) {
      return refuse(() =>
        jsonError(c, 413, "upload_too_large", `a file may not exceed ${MAX_UPLOAD_BYTES} bytes`, {
          limit: MAX_UPLOAD_BYTES,
          declared,
        }),
      );
    }

    const body = c.req.raw.body;
    if (body === null) return jsonError(c, 400, "bad_request", "expected a request body");

    const result = await uploads.receive(managed.id, {
      name: named.name,
      origName: requested,
      mime,
      body: body as ReadableStream<Uint8Array>,
    });

    switch (result.kind) {
      case "ok":
        return c.json(
          {
            upload: {
              uploadId: result.row.uploadId,
              name: result.row.name,
              originalName: result.row.origName,
              mime: result.row.mime,
              bytes: result.row.bytes,
              createdAt: result.row.createdAt,
              sessionBytes: result.sessionBytes,
              sessionLimit: MAX_SESSION_UPLOAD_BYTES,
              sessionCount: result.sessionCount,
              countLimit: MAX_UPLOADS_PER_SESSION,
            },
          },
          201,
        );
      case "too_large":
        return jsonError(c, 413, "upload_too_large", `a file may not exceed ${MAX_UPLOAD_BYTES} bytes`, {
          limit: MAX_UPLOAD_BYTES,
        });
      // Both refusals are about files not yet sent: a sent one is dropped to make room (Q2.247).
      case "quota":
        return jsonError(c, 413, "upload_quota_exceeded", "files not yet sent already fill this session's space", {
          limit: MAX_SESSION_UPLOAD_BYTES,
          used: result.used,
        });
      case "too_many":
        return jsonError(c, 409, "upload_limit", `${MAX_UPLOADS_PER_SESSION} files are already waiting to be sent`, {
          limit: MAX_UPLOADS_PER_SESSION,
        });
      case "rate": {
        const seconds = Math.max(1, Math.ceil(result.retryAfterMs / 1000));
        c.header("Retry-After", String(seconds));
        return jsonError(
          c,
          429,
          "upload_rate_limited",
          `too much has been uploaded to this session lately — try again in ${seconds}s`,
          { limit: UPLOAD_RATE_BYTES, windowMs: UPLOAD_RATE_WINDOW_MS, retryAfterMs: result.retryAfterMs },
        );
      }
      case "write_failed":
        return jsonError(c, 503, "upload_write_failed", "that file could not be stored", {
          detail: result.detail,
        });
    }
  });

  app.post("/sessions/:id/config", write, withSession(async (c, managed) => {

    const body = await requireJson(c);
    if (body instanceof Response) return body;

    const modeId = body["modeId"];
    const configId = body["configId"];
    const hasMode = modeId !== undefined;
    const hasOption = configId !== undefined;
    if (hasMode === hasOption) {
      return jsonError(c, 400, "bad_request", 'body must carry exactly one of {"modeId"} or {"configId","value"}');
    }

    let result;
    try {
      if (hasMode) {
        if (typeof modeId !== "string" || modeId.length === 0) {
          return jsonError(c, 400, "bad_request", "modeId must be a non-empty string");
        }
        result = await managed.setMode(modeId);
      } else {
        const value = body["value"];
        if (typeof configId !== "string" || configId.length === 0) {
          return jsonError(c, 400, "bad_request", "configId must be a non-empty string");
        }
        if (typeof value !== "string" && typeof value !== "boolean") {
          return jsonError(c, 400, "bad_request", "value must be a string or a boolean");
        }
        result = await managed.setConfigOption(configId, value);
      }
    } catch (error) {
      const message = describeError(error);
      return jsonError(c, 502, "agent_config_failed", message, { session: managed.snapshot() });
    }

    switch (result.kind) {
      case "ok":
        return c.json({ config: result.config, session: managed.snapshot() });
      case "unknown_option":
        return jsonError(c, 400, "unknown_config_option", "this agent does not offer that option", {
          options: result.options,
        });
      case "invalid_value":
        return jsonError(c, 400, "invalid_config_value", "the agent does not offer that value for this option", {
          option: result.option,
        });
      case "unknown_mode":
        return jsonError(c, 400, "unknown_mode", "this agent does not offer that mode", {
          modes: result.modes,
        });
      case "busy":
        // session_busy, not turn_in_flight: a clear runs no turn, so nothing would ever end one.
        return jsonError(c, 409, "session_busy", "this session's context is being cleared", {
          status: result.status,
        });
      case "turn_in_flight":
        return jsonError(c, 409, "turn_in_flight", "this change restarts the agent; the turn must end first", {
          status: result.status,
        });
      case "not_ready":
        return jsonError(c, 409, "session_not_ready", "the agent has not finished starting", {
          status: result.status,
        });
      case "terminal":
        return jsonError(c, 409, "session_terminal", "this session has ended", { status: result.status });
    }
  }));

  app.post("/sessions/:id/meta", write, withSession(async (c, managed) => {

    const body = await requireJson(c);
    if (body instanceof Response) return body;

    const change: SessionMetaChange = {};

    if ("title" in body) {
      const title = body["title"];
      if (title !== null && typeof title !== "string") {
        return jsonError(c, 400, "bad_request", "title must be a string or null");
      }
      if (typeof title === "string" && title.length > MAX_TITLE_CHARS) {
        return jsonError(c, 400, "bad_request", `title must be at most ${MAX_TITLE_CHARS} characters`);
      }
      change.title = title;
    }

    if ("pinned" in body) {
      const pinned = body["pinned"];
      if (typeof pinned !== "boolean") return jsonError(c, 400, "bad_request", "pinned must be a boolean");
      change.pinned = pinned;
    }

    if ("peerMessages" in body) {
      const peerMessages = body["peerMessages"];
      if (typeof peerMessages !== "boolean") return jsonError(c, 400, "bad_request", "peerMessages must be a boolean");
      change.peerMessages = peerMessages;
    }

    // Finite only: Infinity or NaN would break the list's sort order.
    if ("rank" in body) {
      const rank = body["rank"];
      if (rank !== null && !(typeof rank === "number" && Number.isFinite(rank))) {
        return jsonError(c, 400, "bad_request", "rank must be a finite number or null");
      }
      change.rank = rank;
    }

    // Never null: a session always has one (Q2.245).
    if ("nickname" in body) {
      const nickname = body["nickname"];
      if (typeof nickname !== "string") return nicknameRefused(c, invalidNickname());
      change.nickname = nickname;
    }

    if (
      change.title === undefined &&
      change.pinned === undefined &&
      change.rank === undefined &&
      change.nickname === undefined &&
      change.peerMessages === undefined
    ) {
      return jsonError(
        c,
        400,
        "bad_request",
        'body must carry at least one of {"title"}, {"pinned"}, {"rank"}, {"nickname"} or {"peerMessages"}',
      );
    }

    try {
      return c.json({ session: registry.setMeta(managed, change) });
    } catch (error) {
      if (error instanceof NicknameError) return nicknameRefused(c, error);
      if (error instanceof BoardAgentIsolatedError) return jsonError(c, 409, error.code, error.message);
      throw error;
    }
  }));

  app.post("/sessions/:id/permissions/:permissionId", write, withSession(async (c, managed) => {

    const body = await requireJson(c);
    if (body instanceof Response) return body;
    const answer = parseAnswer(body);
    if (!answer) {
      return jsonError(
        c,
        400,
        "bad_request",
        'body must carry exactly one of {"optionId"}, {"decision"} or {"cancel":true}',
      );
    }

    const result = managed.answerPermission(c.req.param("permissionId"), answer);
    switch (result.kind) {
      case "ok":
        return c.json({
          recorded: true,
          permissionId: result.permissionId,
          outcome: result.outcome,
          optionId: result.optionId,
          by: "client",
          repeat: false,
          // Recorded, not proven delivered: a send to a gone agent is swallowed; only a later event proves effect.
          delivered: result.delivered,
          seq: result.seq,
          session: managed.snapshot(),
        });
      case "already_answered":
        return c.json(
          {
            recorded: true,
            permissionId: result.permissionId,
            outcome: result.outcome,
            optionId: result.optionId,
            by: result.by,
            repeat: true,
            at: result.at,
            session: managed.snapshot(),
          },
          409,
        );
      case "expired":
        return jsonError(c, 409, "permission_expired", "that permission was settled and forgotten");
      case "invalid_option":
        return jsonError(c, 400, "invalid_option", "the agent did not offer that option", {
          options: result.options,
        });
      case "no_matching_option":
        return jsonError(c, 400, "no_matching_option", "the agent offered no option matching that decision", {
          options: result.options,
        });
      case "not_found":
        return jsonError(c, 404, "permission_not_found", "no such permission on this session");
    }
  }));

  app.get("/sessions/:id/elicitations/:elicitationId", read, withSession((c, managed) => {
    const form = managed.elicitationForm(c.req.param("elicitationId"));
    if (!form) {
      return jsonError(c, 404, "elicitation_not_found", "no such question waiting on this session");
    }
    return c.json({ elicitationId: c.req.param("elicitationId"), fields: form.fields });
  }));

  app.post("/sessions/:id/elicitations/:elicitationId", write, withSession(async (c, managed) => {

    const body = await requireJson(c);
    if (body instanceof Response) return body;
    const answer = parseElicitationAnswer(body);
    if (!answer) {
      return jsonError(
        c,
        400,
        "bad_request",
        'body must carry exactly one of {"content"}, {"decline":true} or {"cancel":true}',
      );
    }

    const result = managed.answerElicitation(c.req.param("elicitationId"), answer);
    switch (result.kind) {
      case "ok":
        return c.json({
          recorded: true,
          elicitationId: result.elicitationId,
          action: result.action,
          by: "client",
          repeat: false,
          delivered: result.delivered,
          seq: result.seq,
          session: managed.snapshot(),
        });
      case "already_answered":
        // A 409 with a success-shaped body: the answer landed, and action is the one that won.
        return c.json(
          {
            recorded: true,
            elicitationId: result.elicitationId,
            action: result.action,
            by: result.by,
            repeat: true,
            at: result.at,
            session: managed.snapshot(),
          },
          409,
        );
      case "expired":
        return jsonError(c, 409, "elicitation_expired", "that question was settled and forgotten");
      case "invalid_content":
        return jsonError(c, 400, "invalid_content", "that is not an answer to this form", {
          problems: result.problems,
          fields: result.fields,
        });
      case "not_found":
        return jsonError(c, 404, "elicitation_not_found", "no such question on this session");
    }
  }));

  app.get("/sessions/:id/events", read, withSession((c, managed) => {

    const since = boundedInt(c.req.query("since"), 0);
    const limit = boundedInt(c.req.query("limit"), EVENTS_PAGE_LIMIT, EVENTS_PAGE_LIMIT);
    const stats = managed.log.stats();
    return c.json({
      events: managed.log.read(since, limit, EVENTS_PAGE_BYTES),
      // The derived floor, not raw firstSeq: they differ when the log is empty but the sequence is not.
      firstSeq: oldestAvailable(stats),
      lastSeq: stats.lastSeq,
      dropped: stats.dropped,
      gap: since < oldestAvailable(stats) - 1,
    });
  }));

  app.get("/sessions/:id/commands", read, withSession((c, managed) => {
    const { commands, dropped } = managed.agentCommands;
    return c.json({ revision: managed.commandsRevision, commands, dropped });
  }));

  // write, not read: it names the owner's other machines, which a write grantee could already have the agent list.
  app.get("/sessions/:id/mentions", write, withSession(async (c, managed) => {
    if (peers === null) return jsonError(c, 503, "peers_unavailable", "messages between agents are not served here");
    return c.json(await peers.hub.mentionListing(managed.id));
  }));

  app.get("/sessions/:id/changes", read, withSession(async (c, managed) => {
    const gate = await workspaceReady(c, managed);
    if (gate) return gate;

    try {
      const changes = await listChanges(managed.workspace, {
        runner: git,
        base: c.req.query("base") === "head" ? "head" : "session",
        includeIgnored: c.req.query("ignored") === "1",
        limit: boundedInt(c.req.query("limit"), maxChangedFiles, maxChangedFiles),
      });
      return c.json({ ...changes, now: Date.now() });
    } catch (error) {
      return gitError(c, error);
    }
  }));

  app.get("/sessions/:id/changes/diff", read, withSession(async (c, managed) => {
    const gate = await workspaceReady(c, managed);
    if (gate) return gate;

    const safe = await requestedPath(c, managed);
    if (safe instanceof Response) return safe;

    const base = c.req.query("base") === "head" ? "head" : "session";
    try {
      // Recomputed, not trusted: the servable paths are exactly what git just reported.
      const changes = await listChanges(managed.workspace, {
        runner: git,
        base,
        includeIgnored: true,
        limit: maxChangedFiles,
      });
      if (!changes.supported) {
        return jsonError(c, 409, "not_a_git_repository", "this session is not running in a git repository");
      }
      const change = changes.files.find((file) => file.path === safe.rel);
      if (!change) {
        return jsonError(c, 404, "path_not_changed", "this session did not change that file");
      }
      if (!change.addressable) {
        return jsonError(c, 400, "path_not_addressable", "that path is not valid UTF-8 and cannot be requested");
      }

      const diff = await diffFile(managed.workspace, change, {
        runner: git,
        base,
        contextLines: boundedInt(c.req.query("context"), 3, 32),
        maxBytes: maxDiffBytes,
      });
      return c.json(diff);
    } catch (error) {
      return gitError(c, error);
    }
  }));

  // Not limited to the change set on purpose: the agent can already read anything under this root.
  app.get("/sessions/:id/files", read, withSession(async (c, managed) => {
    // Mandatory: for a plain session the root is the caller's own cwd, which may be a stalled mount.
    const gate = await workspaceReady(c, managed);
    if (gate) return gate;

    const safe = await requestedPath(c, managed);
    if (safe instanceof Response) return safe;

    return serveFile(c, safe.full, safe.rel.slice(safe.rel.lastIndexOf("/") + 1));
  }));

  app.get("/sessions/:id/uploads/:uploadId", read, withSession(async (c, managed) => {
    if (!uploads) return jsonError(c, 503, "uploads_unavailable", "this daemon has no upload store");

    const row = uploads.find(managed.id, c.req.param("uploadId") ?? "");
    if (row === null) {
      return jsonError(c, 404, "upload_not_found", "no such upload on this session");
    }
    return serveFile(c, uploads.pathFor(row), row.name);
  }));

  app.get("/sessions/:id/workspace", read, withSession(async (c, managed) => {
    try {
      return c.json({ workspace: managed.workspace, status: await inspectWorkspace(managed.workspace, git) });
    } catch (error) {
      return gitError(c, error);
    }
  }));

  app.delete("/sessions/:id/workspace", admin, withSession(async (c, managed) => {
    // keepsItsConversation too: removing a parked or interrupted session's worktree would strand it for good.
    if (!managed.terminal || keepsItsConversation(managed.exit)) {
      return jsonError(c, 409, "session_live", "stop this session before removing its worktree", {
        status: managed.status,
      });
    }

    try {
      const result = await removeWorkspace({
        runner: git,
        workspace: managed.workspace,
        // The root POST /sessions created it under, so the containment check guarding the rm agrees with creation.
        worktreeRoot: registry.workspacePolicy.worktreeRoot,
        force: c.req.query("force") === "1",
        deleteBranch: c.req.query("deleteBranch") === "1",
      });

      switch (result.kind) {
        case "not_applicable":
          return jsonError(c, 409, "not_a_worktree", "this session runs in a plain directory we did not create");
        case "refused": {
          const answer = removalRefusalAnswer(result.refusals);
          return jsonError(c, 409, answer.code, answer.message, {
            refusals: result.refusals,
            status: result.status,
          });
        }
        case "removed": {
          // Only unconsumed uploads go: the session and its transcript survive and still name consumed ones. A failure is a warning.
          const warnings = [...result.warnings];
          if (uploads) {
            try {
              await uploads.forgetUnconsumed(managed.id);
            } catch (error) {
              warnings.push(
                `staged uploads were not removed: ${describeError(error)}`,
              );
            }
          }
          return c.json({
            removed: true,
            branchDeleted: result.branchDeleted,
            pruned: result.pruned,
            warnings,
          });
        }
      }
    } catch (error) {
      return gitError(c, error);
    }
  }));

  app.get("/worktrees", read, async (c) => {
    const known = registry.list();
    const worktreeRoot = registry.workspacePolicy.worktreeRoot;
    // The root is resolved once through the bounded probe; a root that did not answer is 503, never an empty list.
    const rootReal = await probeRealpath(worktreeRoot);
    if (rootReal === null) {
      return jsonError(c, 503, "worktree_root_unresponsive", "the filesystem holding the worktree root did not answer", {
        timeoutMs: DESCRIBE_TIMEOUT_MS,
      });
    }
    const realRoot = rootReal.kind === "path" ? rootReal.value : worktreeRoot;

    const owners = new Map<string, { sessionId: string; status: string }>();
    for (const session of known) {
      if (session.workspace.mode === "worktree") {
        owners.set(session.workspace.root, { sessionId: session.id, status: session.status });
      }
    }

    const repos = new Set<string>();
    for (const session of known) {
      const repoRoot = session.workspace.git?.repoRoot;
      if (repoRoot) repos.add(repoRoot);
    }

    const entries: unknown[] = [];
    for (const repoRoot of repos) {
      let listed: Awaited<ReturnType<typeof listWorktrees>>;
      try {
        listed = await listWorktrees(repoRoot, git);
      } catch {
        // One unreadable repo must not cost the whole listing.
        continue;
      }
      for (const entry of listed) {
        if (entry.path === repoRoot) continue;
        // Resolved, then compared segment-wise; a path that did not answer is dropped, and a missing one is compared as written.
        const seen = await probeRealpath(entry.path);
        if (seen === null) continue;
        if (!containedInResolved(seen.kind === "path" ? seen.value : entry.path, realRoot)) continue;
        entries.push({ ...entry, repoRoot, owner: owners.get(entry.path) ?? null });
      }
    }
    return c.json({ root: worktreeRoot, worktrees: entries });
  });

  // Plugins: these scopes decide what the caller may do, manifest.scopes what the plugin may do; neither implies the other.

  const withPlugins =
    <P extends string>(
      handler: (c: Context<AppEnv, P>, host: PluginHost) => Response | Promise<Response>,
    ): Handler<AppEnv, P> =>
    (c) => {
      if (!plugins) return jsonError(c, 503, "plugins_unavailable", "this daemon has no plugin host");
      return handler(c, plugins);
    };

  const pluginNotFound = (c: Context<AppEnv>): Response =>
    jsonError(c, 404, "plugin_not_found", "no such plugin on this machine");

  const withPlugin =
    <P extends string>(
      handler: (c: Context<AppEnv, P>, plugin: LivePlugin) => Response | Promise<Response>,
    ): Handler<AppEnv, P> =>
    withPlugins((c, host) => {
      const plugin = host.find(c.req.param("pluginId") ?? "");
      if (plugin === null) return pluginNotFound(c);
      return handler(c, plugin);
    });

  app.get(
    "/plugins",
    read,
    withPlugins((c, host) => c.json({ plugins: host.list(), api: PLUGIN_API_VERSION })),
  );

  app.post(
    "/plugins",
    admin,
    withPlugins(async (c, host) => {
      const refuse = async <T,>(answer: () => T): Promise<T> => {
        await cancelBody(c.req.raw.body as ReadableStream<Uint8Array> | null);
        return answer();
      };

      if (registry.isShuttingDown) {
        return refuse(() => jsonError(c, 503, "shutting_down", "the daemon is shutting down"));
      }

      const named = sanitizeUploadName(c.req.query("name") ?? "");
      if (!named.ok) {
        return refuse(() =>
          jsonError(c, 400, "invalid_name", "that filename cannot be stored", { reason: named.reason }),
        );
      }

      // Honoured to refuse, never to accept.
      const declared = Number.parseInt(c.req.header("content-length") ?? "", 10);
      if (Number.isFinite(declared) && declared > PLUGIN_LIMITS.maxBytes) {
        return refuse(() =>
          jsonError(c, 413, "plugin_too_large", `a plugin archive may not exceed ${PLUGIN_LIMITS.maxBytes} bytes`, {
            limit: PLUGIN_LIMITS.maxBytes,
            declared,
          }),
        );
      }

      const body = c.req.raw.body;
      if (body === null) return jsonError(c, 400, "bad_request", "expected a request body");

      const outcome = await host.install({ body, name: named.name });
      if (outcome.kind === "ok") {
        return c.json({ plugin: outcome.summary, replaced: outcome.replaced }, outcome.replaced === null ? 201 : 200);
      }
      if (outcome.kind === "busy") {
        return jsonError(c, 409, "plugin_busy", "this machine is already installing a plugin");
      }
      return jsonError(c, pluginInstallStatus(outcome.code), outcome.code, outcome.message);
    }),
  );

  // Not a streaming route: the body is small JSON. The address is built from repo and commit alone; no URL is accepted.
  app.post(
    "/plugins/source",
    admin,
    withPlugins(async (c, host) => {
      if (registry.isShuttingDown) return jsonError(c, 503, "shutting_down", "the daemon is shutting down");

      const body = await requireJson(c);
      if (body instanceof Response) return body;

      const source = readSource(body["source"] ?? body);
      if (isSourceRefusal(source)) return jsonError(c, 400, source.code, source.message);

      const consent = readConsent(body["consent"]);

      const outcome = await host.installFromSource(source, consent);
      if (outcome.kind === "ok") {
        return c.json({ plugin: outcome.summary, replaced: outcome.replaced }, outcome.replaced === null ? 201 : 200);
      }
      if (outcome.kind === "busy") {
        return jsonError(c, 409, "plugin_busy", "this machine is already installing a plugin");
      }
      return jsonError(c, pluginInstallStatus(outcome.code), outcome.code, outcome.message);
    }),
  );

  // remove rather than a lookup, so an unreadable install is removable too.
  // An unknown id is 200 removed false, never 404: the transport replays DELETE.
  app.delete(
    "/plugins/:pluginId",
    admin,
    withPlugins(async (c, host) => {
      const removed = await host.remove(c.req.param("pluginId") ?? "");
      if (removed === "busy") return jsonError(c, 409, "plugin_busy", "this machine is already installing a plugin");
      return c.json({ removed });
    }),
  );

  app.post(
    "/plugins/:pluginId/state",
    admin,
    withPlugins(async (c, host) => {
      const body = await requireJson(c);
      if (body instanceof Response) return body;
      const enabled = body["enabled"];
      if (typeof enabled !== "boolean") return jsonError(c, 400, "bad_request", "enabled must be true or false");
      const summary = await host.setEnabled(c.req.param("pluginId") ?? "", enabled);
      if (summary === "busy") return jsonError(c, 409, "plugin_busy", "this machine is already installing a plugin");
      if (summary === null) return pluginNotFound(c);
      return c.json({ plugin: summary });
    }),
  );

  app.get(
    "/plugins/:pluginId/views/:viewId",
    read,
    withPlugin((c, plugin) => {
      const viewId = c.req.param("viewId") ?? "";
      if (viewId !== "screen" && viewId !== "settings") {
        return jsonError(c, 404, "view_not_found", "a plugin draws a screen and a settings pane, and no other view");
      }
      // Must be a view this plugin declares, or the child throws and a working plugin is reported as a 502.
      const contributes = plugin.record.manifest.contributes;
      const declares = viewId === "settings" ? contributes.settings : contributes.screen !== null;
      if (!declares) return jsonError(c, 404, "view_not_found", "this plugin declares no such view");
      return pluginAnswer(c, () => plugin.invoke("view", viewId, { view: viewId }));
    }),
  );

  app.post(
    "/plugins/:pluginId/actions/:actionId",
    write,
    withPlugin(async (c, plugin) => {
      const actionId = c.req.param("actionId") ?? "";
      const body = await requireJson(c);
      if (body instanceof Response) return body;
      // Only actions the manifest declared; a plugin need not defend against ids it never declared.
      if (!plugin.record.manifest.contributes.actions.some((one) => one.id === actionId)) {
        return jsonError(c, 404, "action_not_found", "this plugin declares no such action");
      }
      return pluginAnswer(c, () =>
        plugin.invoke("action", actionId, {
          action: actionId,
          session: typeof body["session"] === "string" ? body["session"] : null,
          row: typeof body["row"] === "string" ? body["row"] : null,
          form: body["form"] ?? null,
        }),
      );
    }),
  );

  // A command a person runs from an agent's message (Q2.287): machine:admin, then the switch, on every route (Q1.664).
  const runsOn: MiddlewareHandler<AppEnv> = async (c, next) => {
    const state = registry.runCommandsState;
    if (state === "on") return next();
    return jsonError(
      c,
      403,
      "runs_off",
      state === "locked_off"
        ? "running commands is switched off on this machine (REEMOAT_RUN_COMMANDS)"
        : "running commands is switched off in this machine's settings",
    );
  };

  app.get("/runs/available", admin, async (c) => {
    const state = registry.runCommandsState;
    if (state !== "on") return c.json({ available: false, reason: state === "locked_off" ? "locked_off" : "off" });
    if (!(await runs.available())) return c.json({ available: false, reason: "no_pty" });
    return c.json({ available: true, reason: null });
  });

  app.post("/sessions/:id/runs", admin, runsOn, withSession(async (c, managed) => {
    if (registry.isShuttingDown) {
      return jsonError(c, 503, "shutting_down", "the daemon is shutting down");
    }
    const body = await requireJson(c);
    if (body instanceof Response) return body;
    const command = body["command"];
    const fromSeq = body["fromSeq"];
    const cols = body["cols"] ?? DEFAULT_RUN_COLS;
    const rows = body["rows"] ?? DEFAULT_RUN_ROWS;
    if (typeof command !== "string") return jsonError(c, 400, "bad_request", "command must be a string");
    if (typeof fromSeq !== "number" || !Number.isSafeInteger(fromSeq) || fromSeq < 1) {
      return jsonError(c, 400, "bad_request", "fromSeq must be the seq of the message's first text event");
    }
    if (typeof cols !== "number" || !Number.isFinite(cols) || typeof rows !== "number" || !Number.isFinite(rows)) {
      return jsonError(c, 400, "bad_request", "cols and rows must be numbers");
    }
    const refusal = commandRefusal(command);
    if (refusal !== null) {
      return jsonError(c, 400, "command_refused", `this command cannot run as drawn (${refusal})`, { reason: refusal });
    }
    // The message may still grow while the agent works, and an unanswered request holds the same turn.
    const turnInFlight = managed.status === "running" || managed.status === "blocked";
    const verdict = commandInMessage(managed.log, fromSeq, command, turnInFlight);
    if (verdict === "command_not_in_message") {
      return jsonError(c, 409, verdict, "this command is not text the agent wrote in that message");
    }
    if (verdict === "message_still_streaming") {
      return jsonError(c, 409, verdict, "the agent is still writing that message");
    }
    const gate = await workspaceReady(c, managed);
    if (gate) return gate;
    const principal = c.get("principal");
    const started = await runs.start(managed, {
      command,
      fromSeq,
      cols,
      rows,
      by: { subject: principal.subject, deviceId: principal.deviceId },
    });
    switch (started.kind) {
      case "started":
        return c.json({ run: started.run }, 201);
      case "run_limit":
        return jsonError(
          c,
          429,
          "run_limit",
          started.scope === "session"
            ? `at most ${started.limit} commands run at once in one session`
            : `at most ${started.limit} commands run at once on this machine`,
          { limit: started.limit, scope: started.scope },
        );
      case "no_pty":
        return jsonError(c, 503, "no_pty", "this daemon cannot open a terminal on this platform");
      case "spawn_failed":
        return jsonError(c, 502, "run_failed", started.message);
    }
  }));

  app.get("/sessions/:id/runs", admin, runsOn, withSession((c, managed) => c.json({ runs: runs.list(managed.id) })));

  // Answered as it is for a run already ended, since the transport replays a DELETE.
  app.delete("/runs/:runId", admin, runsOn, async (c) => {
    const run = await runs.stop(c.req.param("runId") ?? "");
    if (run === null) return jsonError(c, 404, "run_not_found", "no such run on this daemon");
    return c.json({ run });
  });

  // The one socket that takes input (Q5.122): keystrokes and a size, and nothing a refusal could be about.
  app.get(
    "/runs/:runId/attach",
    admin,
    runsOn,
    async (c, next) => {
      if (runs.get(c.req.param("runId") ?? "") === null) {
        return jsonError(c, 404, "run_not_found", "no such run on this daemon");
      }
      return next();
    },
    runSockets.upgradeWebSocket(
      (c) => {
        const run = runs.get(c.req.param("runId") ?? "");
        const since = boundedInt(c.req.query("since"), 0);
        const expiresAt = c.get("principal").expiresAt;
        let attachment: RunAttachment | null = null;
        return {
          onOpen(_event, ws) {
            const raw = (ws as WSContext<RawWebSocket>).raw;
            if (run === null || raw === undefined) {
              ws.close(4404, "run not found");
              return;
            }
            attachment = new RunAttachment(run, since, raw, expiresAt);
          },
          onMessage(event) {
            attachment?.receive(event.data);
          },
          onClose() {
            attachment?.dispose();
            attachment = null;
          },
          onError() {
            attachment?.dispose();
            attachment = null;
          },
        };
      },
      // Never the default console.error: nothing in src/ writes to stderr.
      { onError: () => {} },
    ),
  );

  // The stream is read-only: everything that mutates is an HTTP request.

  app.get(
    "/sessions/:id/stream",
    read,
    async (c, next) => {
      if (!sessionOf(c)) return notFound(c);
      return next();
    },
    upgradeWebSocket((c) => {
      const managed = sessionOf(c);
      const sinceParam = c.req.query("since");
      const since = sinceParam === undefined ? null : boundedInt(sinceParam, 0);
      // Read in the handshake: the socket outlives this request context.
      const expiresAt = c.get("principal").expiresAt;
      let connection: StreamConnection | null = null;

      return {
        onOpen(_event, ws) {
          if (!managed) {
            ws.close(4404, "session not found");
            return;
          }
          connection = new StreamConnection(managed, ws as WSContext<RawWebSocket>, instanceId, expiresAt);
          connection.attach(since);
        },
        onClose() {
          connection?.dispose();
          connection = null;
        },
        onError() {
          connection?.dispose();
          connection = null;
        },
      };
    }),
  );

  return { app, injectWebSocket: guardedInjectWebSocket(injectWebSocket, runSockets.injectWebSocket) };
}

type UpgradeListener = (request: IncomingMessage, socket: Duplex, head: Buffer) => void;

const RUN_ATTACH_PATH = /^\/runs\/[^/]+\/attach$/;

// Answers upgrade targets the URL parser rejects with a 400: a throw leaks the socket, since keepAliveTimeout arms only after a response.
// Wrapped rather than prepended: every upgrade listener runs. A run's attach goes to its own server, everything else to the stream's.
function guardedInjectWebSocket(
  inject: (server: Server) => void,
  injectRuns: (server: Server) => void,
): (server: Server) => void {
  const take = (server: Server, one: (server: Server) => void): UpgradeListener[] => {
    one(server);
    const injected = server.listeners("upgrade") as UpgradeListener[];
    server.removeAllListeners("upgrade");
    return injected;
  };
  return (server) => {
    const injected = take(server, inject);
    const runListeners = take(server, injectRuns);
    server.on("upgrade", (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      let path: string;
      try {
        path = new URL(request.url ?? "/", "http://localhost").pathname;
      } catch {
        // Node removes its socket error handler before emitting upgrade, so one is needed before writing.
        socket.on("error", () => socket.destroy());
        try {
          socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
        } catch {
          // Peer already gone; the destroy below is all that is left to do.
        }
        socket.destroy();
        return;
      }
      for (const listener of RUN_ATTACH_PATH.test(path) ? runListeners : injected) listener(request, socket, head);
    });
  };
}

type QueueItem =
  | { kind: "event"; stored: StoredEvent; bytes: number }
  | { kind: "control"; payload: string; bytes: number };

// Nothing here may slow the agent: the log listener is a synchronous push, and a lagging client is degraded at nobody else's cost.
class StreamConnection {
  private readonly queue: QueueItem[] = [];
  private queuedBytes = 0;
  private cursor = 0;
  private lastSentSeq = 0;
  private sending = false;
  private closed = false;
  private alive = true;
  private collapses: number[] = [];
  private unsubLog: (() => void) | null = null;
  private unsubWatch: (() => void) | null = null;
  private heartbeat: NodeJS.Timeout | null = null;

  constructor(
    private readonly managed: ManagedSession,
    private readonly ws: WSContext<RawWebSocket>,
    private readonly instanceId: string,
    // Checked on the heartbeat, so an expiry while the socket is open closes it; null never expires.
    private readonly expiresAt: number | null = null,
  ) {}

  private get raw(): RawWebSocket | undefined {
    return this.ws.raw;
  }

  // No await between reading the backlog and subscribing, so no event lands in neither; the seq filter in emit makes an overlap harmless.
  attach(sinceParam: number | null): void {
    const stats = this.managed.log.stats();
    const asked = sinceParam === null ? stats.lastSeq : Math.min(sinceParam, stats.lastSeq);

    // Replays at most ATTACH_REPLAY_MAX; the rest is reported as lagged backlog, which GET /sessions/:id/events serves.
    const floor = Math.max(asked, stats.lastSeq - ATTACH_REPLAY_MAX);
    const since = Math.max(asked, Math.min(floor, stats.lastSeq));
    this.cursor = since;
    this.lastSentSeq = since;

    const oldest = oldestAvailable(stats);
    const gap = asked < oldest - 1;
    this.control({
      type: "hello",
      instanceId: this.instanceId,
      session: this.managed.snapshot(),
      firstSeq: oldest,
      lastSeq: stats.lastSeq,
      since,
      gap,
    });
    if (gap) {
      this.control({
        type: "lagged",
        from: asked + 1,
        to: oldest - 1,
        dropped: oldest - 1 - asked,
        reason: "evicted",
      });
    }
    const skippedFrom = Math.max(asked, oldest - 1) + 1;
    if (since >= skippedFrom) {
      this.control({
        type: "lagged",
        from: skippedFrom,
        to: since,
        dropped: since - skippedFrom + 1,
        reason: "backlog",
      });
    }

    for (;;) {
      const slice = this.managed.log.read(this.cursor, BATCH_MAX_EVENTS, BATCH_MAX_BYTES);
      if (slice.length === 0) break;
      for (const stored of slice) this.emit(stored, true);
    }

    this.unsubLog = this.managed.log.subscribe((stored) => this.emit(stored));
    this.unsubWatch = this.managed.watch((snapshot) => this.control({ type: "snapshot", session: snapshot }));
    this.control({ type: "caught_up", seq: this.cursor });

    const raw = this.raw;
    if (raw) {
      raw.on("pong", () => {
        this.alive = true;
      });
      this.heartbeat = setInterval(() => {
        // Re-authorization: otherwise a short-lived token buys an unbounded connection that revocation never reaches.
        if (this.expiresAt !== null && Date.now() > this.expiresAt + AUTH_LEEWAY_MS) {
          this.close(4401, "token expired");
          return;
        }
        if (!this.alive) {
          raw.terminate();
          return;
        }
        this.alive = false;
        try {
          raw.ping();
        } catch {
          raw.terminate();
        }
      }, PING_INTERVAL_MS);
    }

    this.flush();
  }

  // bytes is retained heap for MAX_QUEUE_BYTES, deliberately not the wire bytes a batch is cut on.
  private emit(stored: StoredEvent, replaying = false): void {
    if (this.closed || stored.seq <= this.cursor) return;
    this.cursor = stored.seq;
    this.enqueue({ kind: "event", stored, bytes: estimateBytes(stored.event) + 64 }, replaying);
  }

  private control(frame: unknown): void {
    if (this.closed) return;
    this.enqueue(controlItem(frame));
  }

  private enqueue(item: QueueItem, replaying = false): void {
    this.push(item);
    if (this.queue.length > MAX_QUEUE_EVENTS || this.queuedBytes > MAX_QUEUE_BYTES) {
      this.collapse(replaying ? "backlog" : "slow_consumer");
      return;
    }
    this.flush();
  }

  private push(item: QueueItem): void {
    this.queue.push(item);
    this.queuedBytes += item.bytes;
  }

  // The reason matters: slow_consumer is a hole, while backlog is still on disk and refetched over HTTP.
  private collapse(reason: "slow_consumer" | "backlog"): void {
    const head = this.managed.log.stats().lastSeq;
    const from = this.lastSentSeq + 1;
    this.queue.length = 0;
    this.queuedBytes = 0;

    // Pushed, not enqueued: these frames are the response to the ceiling.
    if (head >= from) {
      this.push(controlItem({ type: "lagged", from, to: head, dropped: head - from + 1, reason }));
    }
    this.cursor = head;
    this.lastSentSeq = head;
    this.push(controlItem({ type: "snapshot", session: this.managed.snapshot() }));

    // Only a real slow consumer counts toward the disconnect.
    if (reason !== "slow_consumer") return;
    const now = Date.now();
    this.collapses = this.collapses.filter((at) => now - at < COLLAPSE_WINDOW_MS);
    this.collapses.push(now);
    if (this.collapses.length >= 2) this.close(4003, "slow consumer");
  }

  private flush(): void {
    if (this.closed || this.sending) return;
    const raw = this.raw;
    if (!raw || raw.readyState !== 1 /* OPEN */) return;
    if (raw.bufferedAmount > SOCKET_HIGH_WATER) return;

    const head = this.queue[0];
    if (!head) return;

    let payload: string;
    if (head.kind === "control") {
      this.queue.shift();
      this.queuedBytes -= head.bytes;
      payload = head.payload;
    } else {
      const encoded: string[] = [];
      let bytes = EVENTS_FRAME_OPEN.length + EVENTS_FRAME_CLOSE.length;
      let lastSeq: number | null = null;
      while (this.queue.length > 0 && encoded.length < BATCH_MAX_EVENTS) {
        const next = this.queue[0]!;
        if (next.kind !== "event") break;
        const one = encodeStored(next.stored);
        const size = Buffer.byteLength(one, "utf8") + (encoded.length > 0 ? 1 : 0);
        // The first event is taken whatever it weighs, or one oversized event would stall the batch forever.
        if (encoded.length > 0 && bytes + size > BATCH_MAX_BYTES) break;
        this.queue.shift();
        this.queuedBytes -= next.bytes;
        encoded.push(one);
        bytes += size;
        lastSeq = next.stored.seq;
      }
      if (lastSeq !== null) this.lastSentSeq = lastSeq;
      payload = `${EVENTS_FRAME_OPEN}${encoded.join(",")}${EVENTS_FRAME_CLOSE}`;
    }

    this.sending = true;
    raw.send(payload, (error) => {
      this.sending = false;
      if (error) {
        this.close(1011, "send failed");
        return;
      }
      if (this.queue.length > 0) this.flush();
    });
  }

  private close(code: number, reason: string): void {
    if (this.closed) return;
    this.dispose();
    try {
      this.ws.close(code, reason);
    } catch {
      // Already gone.
    }
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    this.queue.length = 0;
    this.queuedBytes = 0;
    this.unsubLog?.();
    this.unsubWatch?.();
    this.unsubLog = null;
    this.unsubWatch = null;
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
  }
}

// A present Authorization header is authoritative even when malformed; the token query parameter is read only on a WebSocket handshake.
function readCredential(c: Context): string | null {
  // Null check, not falsiness: a present but malformed header yields an empty string and must not fall through to the query.
  const fromHeader = bearerToken(c.req.header("authorization"));
  if (fromHeader !== null) return fromHeader;
  if (c.req.header("upgrade")?.toLowerCase() !== "websocket") return null;
  return c.req.query("token") ?? null;
}

const DECISION_WORDS = ["allow", "allow_always", "reject", "reject_always"] as const;

function parseAnswer(body: Record<string, unknown>): PermissionAnswer | null {
  const forms = [
    typeof body["optionId"] === "string",
    typeof body["decision"] === "string",
    body["cancel"] === true,
  ].filter(Boolean).length;
  // Exactly one, so an ambiguous body is never silently resolved one way.
  if (forms !== 1) return null;

  if (typeof body["optionId"] === "string") return { optionId: body["optionId"] };
  if (body["cancel"] === true) return { cancel: true };
  const decision = body["decision"];
  if (typeof decision === "string" && (DECISION_WORDS as readonly string[]).includes(decision)) {
    return { decision: decision as (typeof DECISION_WORDS)[number] };
  }
  return null;
}

// Exactly one form. decline runs the tool with empty answers and the turn carries on; cancel aborts the tool call.
function parseElicitationAnswer(body: Record<string, unknown>): ElicitationAnswerBody | null {
  const content = body["content"];
  const isObject = typeof content === "object" && content !== null && !Array.isArray(content);
  const forms = [isObject, body["decline"] === true, body["cancel"] === true].filter(Boolean).length;
  if (forms !== 1) return null;

  if (isObject) return { content: content as Record<string, ElicitationContentValue> };
  if (body["decline"] === true) return { decline: true };
  return { cancel: true };
}

// Encoded once here so bytes is the retained heap, then fitted under CONTROL_MAX_BYTES; an ordinary frame pays one byteLength.
function controlItem(frame: unknown): QueueItem {
  const built = safeStringify(frame);
  if (Buffer.byteLength(built, "utf8") <= CONTROL_MAX_BYTES) return heldFrame(built);
  return heldFrame(fitSnapshotFrame(frame, built));
}

function heldFrame(payload: string): QueueItem {
  return { kind: "control", payload, bytes: payload.length + 64 };
}

/**
 * Exported for daemoncheck only. Rung one clamps permission blobs and outputFilePath; rung two halves the parked lists, floor one each.
 * The last rung is sent whatever it weighs: agentSessionId and agentHandle are bounded nowhere.
 */
export function fitSnapshotFrame(frame: unknown, built: string): string {
  const session = snapshotOnFrame(frame);
  if (session === null) return built;
  // The contract: nothing comes back marked reduced without having been.
  if (Buffer.byteLength(built, "utf8") <= CONTROL_MAX_BYTES) return built;
  const rest = frame as Record<string, unknown>;

  const trimmed: SessionSnapshot = {
    ...session,
    reduced: {
      pendingPermissions: session.pendingPermissions.length,
      pendingElicitations: session.pendingElicitations.length,
      blobs: true,
    },
    backgroundTasks: session.backgroundTasks.map((task) => ({ ...task, outputFilePath: null })),
    pendingPermissions: session.pendingPermissions.map((pending) => ({
      ...pending,
      rawInput: clampBlob(pending.rawInput, 0),
      content: clampBlob(pending.content, 0),
    })),
  };
  let payload = safeStringify({ ...rest, session: trimmed });
  if (Buffer.byteLength(payload, "utf8") <= CONTROL_MAX_BYTES) return payload;

  let keep = Math.max(trimmed.pendingPermissions.length, trimmed.pendingElicitations.length);
  while (keep > 1) {
    keep = Math.floor(keep / 2);
    payload = safeStringify({
      ...rest,
      session: {
        ...trimmed,
        pendingPermissions: trimmed.pendingPermissions.slice(0, keep),
        pendingElicitations: trimmed.pendingElicitations.slice(0, keep),
      },
    });
    if (Buffer.byteLength(payload, "utf8") <= CONTROL_MAX_BYTES) return payload;
  }
  return payload;
}

function snapshotOnFrame(frame: unknown): SessionSnapshot | null {
  if (typeof frame !== "object" || frame === null) return null;
  const session = (frame as { session?: unknown }).session;
  if (typeof session !== "object" || session === null) return null;
  const snapshot = session as SessionSnapshot;
  return Array.isArray(snapshot.backgroundTasks) &&
    Array.isArray(snapshot.pendingPermissions) &&
    Array.isArray(snapshot.pendingElicitations)
    ? snapshot
    : null;
}

// Never a hole: a dropped seq makes the client reconnect onto the same batch forever, so the event becomes an error stand-in.
function encodeStored(stored: StoredEvent): string {
  try {
    return JSON.stringify(stored);
  } catch (error) {
    return JSON.stringify({
      seq: stored.seq,
      ts: stored.ts,
      event: { type: "error", message: `event could not be encoded: ${describeError(error)}`, data: null },
    });
  }
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? "{}";
  } catch {
    return JSON.stringify({ type: "error", code: "unserializable", message: "frame could not be encoded" });
  }
}

function notFound(c: Context): Response {
  return jsonError(c, 404, "session_not_found", "no such session on this daemon");
}

// counts_unknown means the daemon could not tell, so it gets its own code; definite refusals keep workspace_dirty, which scripts/client.ts keys its force hint on.
function removalRefusalAnswer(refusals: readonly RemoveRefusal[]): { code: string; message: string } {
  const definite = refusals.filter((refusal) => refusal.code !== "counts_unknown");
  if (definite.length === 0) {
    return {
      code: "workspace_uncertain",
      message: "could not tell whether removing this worktree would lose work; force removes it anyway",
    };
  }
  const work = definite.filter((refusal) => refusal.code !== "locked");
  const [first] = work;
  // Alone, it says which files: they are in no list git would show whoever is asked.
  if (first?.code === "ignored_files" && work.length === 1) return { code: "workspace_dirty", message: first.message };
  const holdsWork = work.length > 0;
  return {
    code: "workspace_dirty",
    message: holdsWork ? "this worktree still holds work" : "this worktree is locked",
  };
}

function pathErrorStatus(error: PathError, fallback: 400 | 404): 400 | 403 | 404 | 503 {
  if (error.code === "outside_roots") return 403;
  if (error.code === "unresponsive") return 503;
  return fallback;
}

function errnoError(c: Context, error: unknown, fallback: 400 | 404): Response | null {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  if (typeof code !== "string") return null;
  const message = describeError(error);
  if (code === "ENOENT") return jsonError(c, 404, "not_found", message);
  if (code === "ENOTDIR") return jsonError(c, 400, "not_a_directory", message);
  if (code === "EACCES" || code === "EPERM") return jsonError(c, 403, "invalid_path", message);
  if (code === "ELOOP" || code === "ENAMETOOLONG") return jsonError(c, 400, "invalid_path", message);
  return jsonError(c, fallback, "invalid_path", message);
}

// Truncation order: waiting on a human, pinned, live, terminal. rank is deliberately not read: a position buys no retention.
function listRank(session: SessionSnapshot): number {
  if (awaitingHuman(session)) return 0;
  if (session.pinned) return 1;
  return session.exit === null ? 2 : 3;
}

/** A create's or a comment's `attachments`: upload ids, as many as one message may carry. */
function attachmentIdsOf(c: Context, value: unknown): string[] | Response {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return jsonError(c, 400, "bad_request", "attachments must be an array of upload ids");
  if (value.length > MAX_PROMPT_ATTACHMENTS) {
    return jsonError(c, 400, "too_many_attachments", `at most ${MAX_PROMPT_ATTACHMENTS} files at once`, { limit: MAX_PROMPT_ATTACHMENTS });
  }
  const ids: string[] = [];
  for (const id of value) {
    if (typeof id !== "string" || id.length === 0 || id.length > 64) return jsonError(c, 400, "bad_request", "each attachment must be a non-empty upload id");
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

function taskFilesRefused(c: Context, refused: Extract<ClaimResult, { ok: false }>): Response {
  switch (refused.code) {
    case "unknown_attachment":
      return jsonError(c, 400, "unknown_attachment", "no such upload waiting for a task", { uploadId: refused.uploadId });
    case "task_files_full":
      return jsonError(c, 409, "task_files_full", `a task keeps at most ${MAX_TASK_FILES} files and ${MAX_TASK_FILE_BYTES} bytes`, {
        limit: MAX_TASK_FILES,
        bytes: MAX_TASK_FILE_BYTES,
      });
    case "upload_write_failed":
      return jsonError(c, 503, "upload_write_failed", "those files could not be given to the task", { detail: refused.detail });
  }
}

// Always octet-stream, attachment, nosniff and no-store: a rendered HTML or SVG response would run on the daemon's origin.
async function serveFile(c: Context, full: string, name: string): Promise<Response> {
  const probe = await probeFile(full);
  if (probe === null) {
    return jsonError(c, 503, "file_unresponsive", "the filesystem holding that file did not answer", {
      timeoutMs: DESCRIBE_TIMEOUT_MS,
    });
  }
  if (probe.kind !== "file") {
    return jsonError(c, 404, "not_a_regular_file", "that path is not a regular file");
  }
  if (probe.size > MAX_DOWNLOAD_BYTES) {
    return jsonError(c, 413, "file_too_large", "that file is too large to download", {
      bytes: probe.size,
      limit: MAX_DOWNLOAD_BYTES,
    });
  }

  // Opened once with O_NOFOLLOW and everything read off that handle: an agent could swap the leaf for a symlink after the probe.
  let handle: Awaited<ReturnType<typeof openFile>>;
  try {
    handle = await openFile(full, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  } catch {
    // Every errno gets the probe's 404: saying which would confirm what is there.
    return jsonError(c, 404, "not_a_regular_file", "that path is not a regular file");
  }

  let size: number;
  let modifiedMs: number;
  try {
    const info = await handle.stat();
    if (!info.isFile()) {
      await handle.close().catch(() => {
        // Nothing to do; the descriptor dies with the process at worst.
      });
      return jsonError(c, 404, "not_a_regular_file", "that path is not a regular file");
    }
    size = info.size;
    modifiedMs = info.mtimeMs;
  } catch (error) {
    await handle.close().catch(() => {
      // As above.
    });
    return jsonError(c, 503, "file_unresponsive", "the filesystem holding that file did not answer", {
      detail: describeError(error),
    });
  }

  if (size > MAX_DOWNLOAD_BYTES) {
    await handle.close().catch(() => {
      // As above.
    });
    return jsonError(c, 413, "file_too_large", "that file is too large to download", {
      bytes: size,
      limit: MAX_DOWNLOAD_BYTES,
    });
  }

  // The client asks a relayed download for one piece at a time, each inside one stream window (Q6.120).
  const range = byteRange(c.req.header("range"), size);
  if (range === "unsatisfiable") {
    await handle.close().catch(() => {
      // As above.
    });
    return jsonError(c, 416, "range_not_satisfiable", "that range starts past the end of the file", { bytes: size });
  }

  const stream = handle.createReadStream(range === null ? {} : { start: range.start, end: range.end });
  // The error listener first: an unhandled stream error is an uncaught exception.
  stream.on("error", () => stream.destroy());

  return new Response(Readable.toWeb(stream) as ReadableStream, {
    status: range === null ? 200 : 206,
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": contentDispositionFor(name),
      "content-length": String(range === null ? size : range.end - range.start + 1),
      ...(range === null ? {} : { "content-range": `bytes ${range.start}-${range.end}/${size}` }),
      "accept-ranges": "bytes",
      // Compared across the pieces of one download, so a file rewritten between two of them is refused rather than spliced.
      etag: `"${size.toString(16)}-${Math.trunc(modifiedMs).toString(16)}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "no-store",
    },
  });
}

/** One `bytes=a-b` or `bytes=a-`; any other form, or an empty file, is the whole file, which RFC 9110 allows a server to answer. */
export function byteRange(header: string | undefined, size: number): { start: number; end: number } | "unsatisfiable" | null {
  if (header === undefined || size === 0) return null;
  const match = /^bytes=(\d{1,15})-(\d{0,15})$/.exec(header.trim());
  if (match === null) return null;
  const start = Number(match[1]);
  if (start >= size) return "unsatisfiable";
  const end = match[2] === "" ? size - 1 : Math.min(Number(match[2]), size - 1);
  return end < start ? null : { start, end };
}

async function workspaceReady(c: Context, managed: ManagedSession): Promise<Response | null> {
  await reviveScratch(managed.workspace);
  // Never a synchronous check: for a plain session the root is the caller's cwd and may be a stalled mount.
  const present = await probeExists(managed.workspace.root);
  if (present === true) return null;
  return workspaceRefused(c, managed, present === null ? "workspace_unresponsive" : "workspace_missing");
}

// Gone is 409, not answering 503.
function workspaceRefused(
  c: Context,
  managed: ManagedSession,
  verdict: "workspace_missing" | "workspace_unresponsive",
): Response {
  if (verdict === "workspace_unresponsive") {
    return jsonError(
      c,
      503,
      "workspace_unresponsive",
      `${managed.workspace.root} did not answer; the filesystem it is on may have stalled`,
      { workspace: managed.workspace },
    );
  }
  return jsonError(c, 409, "workspace_missing", `${managed.workspace.root} no longer exists`, {
    workspace: managed.workspace,
  });
}

function gitError(c: Context, error: unknown): Response {
  if (error instanceof WorktreeError) return worktreeError(c, error);
  if (error instanceof GitError) {
    if (error.code === "git_missing" || error.code === "git_too_old") {
      return jsonError(c, 503, error.code, error.message);
    }
    if (error.code === "git_timeout") {
      return jsonError(c, 504, "git_timeout", error.message);
    }
    return jsonError(c, 502, error.code, error.message, { stderr: error.stderr.trim() });
  }
  throw error;
}

function worktreeError(c: Context, error: WorktreeError): Response {
  switch (error.code) {
    case "git_missing":
    case "git_too_old":
    case "worktree_root_unwritable":
      return jsonError(c, 503, error.code, error.message, error.detail);
    case "git_timeout":
      return jsonError(c, 504, error.code, error.message, error.detail);
    case "git_failed":
    case "git_output_too_large":
      return jsonError(c, 502, error.code, error.message, error.detail);
    default:
      return jsonError(c, 409, error.code, error.message, error.detail);
  }
}

export type { SessionSnapshot };

async function pluginAnswer(c: Context, run: () => Promise<PluginResult>): Promise<Response> {
  try {
    const result = await run();
    return c.json({ result });
  } catch (error) {
    if (error instanceof PluginApiError) {
      return jsonError(c, pluginErrorStatus(error.code), error.code, error.message);
    }
    throw error;
  }
}

// Read the code, never the status: off or broken is 503, remedy on this machine; anything else 502.
function pluginErrorStatus(code: string): 403 | 413 | 502 | 503 | 504 {
  if (code === "plugin_unavailable") return 503;
  if (code === "plugin_timeout") return 504;
  if (code === "plugin_overloaded") return 503;
  if (code === "plugin_scope_denied") return 403;
  // 413: the message never reached the child because it does not fit one IPC frame.
  if (code === "plugin_request_too_large") return 413;
  return 502;
}

function pluginInstallStatus(code: string): 400 | 409 | 413 | 502 | 503 {
  switch (code) {
    case "plugin_too_large":
    case "plugin_unpacked_too_large":
    case "plugin_too_many_entries":
      return 413;
    case "plugin_start_failed":
    case "plugin_consent_broken":
      return 409;
    case "plugin_write_failed":
      return 503;
    case "plugin_source_unavailable":
    case "plugin_source_not_found":
      return 502;
    default:
      return 400;
  }
}
