import { ApiError, meansRouteAbsent } from "./http";
import { RunAttach, type RunDialer, type RunSink } from "./runSocket";
import type { CredentialWritten } from "./wire";
import type { ContentValue } from "./elicitation";
import type { SessionId } from "./ids";
import type {
  DeviceView,
  DevicesAnswer,
  MachineSettingsView,
  AgentAuthListing,
  AgentCapabilities,
  AgentCommand,
  AgentConfig,
  AgentId,
  AgentAvailability,
  AgentStripEntry,
  CustomAgent,
  SystemInfo,
  DirListing,
  ElicitationField,
  EventsPage,
  InstallChunk,
  InstallRunView,
  LoginChunk,
  LoginRunView,
  MachineLinkGrant,
  MentionListing,
  PeerMessagingState,
  PermissionOptionSummary,
  RootListing,
  SessionList,
  SessionSnapshot,
  BoardDocument,
  BoardWritten,
  TaskAssignee,
  TaskCommentView,
  TaskFeed,
  TaskList,
  TaskSnapshot,
  TaskStatus,
  ImportAccepted,
  PluginInstalled,
  PluginListing,
  PluginResult,
  PluginSummary,
  RunsAvailable,
  RunView,
  UploadAccepted,
} from "./wire";

export interface TaskChangeBody {
  title?: string;
  brief?: string;
  summary?: string;
  status?: Exclude<TaskStatus, "needs_you">;
  agent?: string;
  customAgent?: string | null;
  assignee?: TaskAssignee;
  cwd?: string;
  attachments?: string[];
  rank?: number | null;
}

export interface MachineTransport extends RunDialer {
  request<T>(path: string, init?: RequestInit): Promise<T>;
  download(path: string): Promise<Blob>;
  upload<T>(path: string, file: Blob, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<T>;
}

export class DaemonClient {
  constructor(private readonly machine: MachineTransport) {}

  agents(): Promise<{ agents: AgentAvailability[] }> {
    return this.machine.request<{ agents: AgentAvailability[] }>("/agents");
  }

  systems(): Promise<{ systems: SystemInfo[] }> {
    return this.machine.request<{ systems: SystemInfo[] }>("/systems");
  }

  saveSystemKey(system: string, token: string): Promise<{ saved: true; system: string }> {
    return this.machine.request(`/systems/${encodeURIComponent(system)}`, {
      method: "PUT",
      body: JSON.stringify({ token }),
    });
  }

  removeSystemKey(system: string): Promise<{ removed: boolean; system: string }> {
    return this.machine.request(`/systems/${encodeURIComponent(system)}`, { method: "DELETE" });
  }

  agentCapabilities(): Promise<{ agents: Record<string, AgentCapabilities> }> {
    return this.machine.request<{ agents: Record<string, AgentCapabilities> }>(
      "/agents/capabilities",
    );
  }

  customAgents(): Promise<{ customAgents: CustomAgent[] }> {
    return this.machine.request<{ customAgents: CustomAgent[] }>("/custom-agents");
  }

  addCustomAgent(
    body: {
      name: string;
      harness: AgentId;
      system: string;
      model: string;
    },
    signal?: AbortSignal,
  ): Promise<{ customAgent: CustomAgent }> {
    return this.machine.request<{ customAgent: CustomAgent }>("/custom-agents", {
      method: "POST",
      body: JSON.stringify(body),
      ...(signal === undefined ? {} : { signal }),
    });
  }

  updateCustomAgent(
    id: string,
    body: {
      name: string;
      harness: AgentId;
      system: string;
      model: string;
    },
    signal?: AbortSignal,
  ): Promise<{ customAgent: CustomAgent }> {
    return this.machine.request<{ customAgent: CustomAgent }>(
      `/custom-agents/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
        ...(signal === undefined ? {} : { signal }),
      },
    );
  }

  removeCustomAgent(id: string): Promise<{ removed: boolean; id: string }> {
    return this.machine.request(`/custom-agents/${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  devices(): Promise<DevicesAnswer> {
    return this.machine.request("/devices");
  }

  setDeviceLock(
    on: boolean,
    device: { publicKey: string; name: string; platform: string } | null,
    localOnly?: boolean,
  ): Promise<DevicesAnswer> {
    return this.machine.request("/devices/lock", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ on, ...(on && device !== null ? { device } : {}), ...(localOnly === undefined ? {} : { localOnly }) }),
    });
  }

  addDevice(device: {
    publicKey: string;
    name: string;
    platform: string;
    ref: string | null;
    kind: DeviceView["kind"];
  }): Promise<DevicesAnswer & { added: true; id: string }> {
    return this.machine.request("/devices", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(device),
    });
  }

  approveDevice(id: string): Promise<DevicesAnswer & { approved: true; id: string }> {
    return this.machine.request(`/devices/${encodeURIComponent(id)}/approve`, { method: "POST" });
  }

  removeDevice(id: string): Promise<DevicesAnswer & { removed: boolean; id: string }> {
    return this.machine.request(`/devices/${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  async runsAvailable(): Promise<RunsAvailable> {
    try {
      return await this.machine.request<RunsAvailable>("/runs/available");
    } catch (error) {
      if (meansRouteAbsent(error)) return { available: false, reason: null };
      throw error;
    }
  }

  startRun(sessionId: SessionId, body: { command: string; fromSeq: number; cols?: number; rows?: number }): Promise<{ run: RunView }> {
    return this.machine.request(`/sessions/${encodeURIComponent(sessionId)}/runs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  listRuns(sessionId: SessionId): Promise<{ runs: RunView[] }> {
    return this.machine.request(`/sessions/${encodeURIComponent(sessionId)}/runs`);
  }

  stopRun(runId: string): Promise<{ run: RunView }> {
    return this.machine.request(`/runs/${encodeURIComponent(runId)}`, { method: "DELETE" });
  }

  attachRun(runId: string, since: number, sink: RunSink): RunAttach {
    return new RunAttach(this.machine, runId, since, sink);
  }

  machineSettings(): Promise<{ settings: MachineSettingsView }> {
    return this.machine.request("/settings");
  }

  saveMachineSettings(patch: { idleReleaseMinutes?: number; runCommands?: boolean }): Promise<{
    saved: true;
    settings: MachineSettingsView;
  }> {
    return this.machine.request("/settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(patch),
    });
  }

  putPeerLinks(
    links: readonly MachineLinkGrant[],
    policy: { messaging: boolean; isolated?: boolean; policyAt?: number } | null = null,
    name: string | null = null,
  ): Promise<{
    links: { id: string; target: { id: string; name: string }; expiresAt: number }[];
    messaging?: PeerMessagingState;
  }> {
    const body = { links, ...(policy ?? {}), ...(name === null ? {} : { self: { name } }) };
    return this.machine.request("/peers/links", { method: "PUT", body: JSON.stringify(body) });
  }

  agentStrip(): Promise<{ entries: AgentStripEntry[] }> {
    return this.machine.request<{ entries: AgentStripEntry[] }>("/agent-strip");
  }

  saveAgentStrip(
    entries: readonly AgentStripEntry[],
  ): Promise<{ saved: true; entries: AgentStripEntry[] }> {
    return this.machine.request("/agent-strip", {
      method: "PUT",
      body: JSON.stringify({ entries }),
    });
  }

  agentAuth(): Promise<AgentAuthListing> {
    return this.machine.request<AgentAuthListing>("/agent-auth");
  }

  saveCredential(agent: string, envName: string, token: string): Promise<CredentialWritten> {
    return this.machine.request(`/agent-auth/${encodeURIComponent(agent)}`, {
      method: "PUT",
      body: JSON.stringify({ envName, token }),
    });
  }

  clearCredential(agent: string, envName: string): Promise<CredentialWritten> {
    const query = new URLSearchParams({ envName });
    return this.machine.request(`/agent-auth/${encodeURIComponent(agent)}?${query.toString()}`, {
      method: "DELETE",
    });
  }

  startLogin(agent: string): Promise<LoginRunView> {
    return this.machine.request<LoginRunView>(`/agent-auth/${encodeURIComponent(agent)}/login`, {
      method: "POST",
    });
  }

  readLogin(loginId: string, since: number): Promise<LoginChunk> {
    const query = new URLSearchParams({ since: String(since) });
    return this.machine.request<LoginChunk>(
      `/agent-auth/login/${encodeURIComponent(loginId)}?${query.toString()}`,
    );
  }

  writeLogin(loginId: string, text: string): Promise<LoginRunView> {
    return this.machine.request<LoginRunView>(
      `/agent-auth/login/${encodeURIComponent(loginId)}/input`,
      { method: "POST", body: JSON.stringify({ text }) },
    );
  }

  signOut(agent: string): Promise<{ signedOut: boolean; credentialsCleared: number }> {
    return this.machine.request(`/agent-auth/${encodeURIComponent(agent)}/logout`, {
      method: "POST",
    });
  }

  recheckAgent(agent: string): Promise<{ agent: string; rechecked: boolean; info?: AgentAvailability }> {
    return this.machine.request(`/agent-auth/${encodeURIComponent(agent)}/recheck`, {
      method: "POST",
    });
  }

  cancelLogin(loginId: string): Promise<{ cancelled: boolean }> {
    return this.machine.request(`/agent-auth/login/${encodeURIComponent(loginId)}`, {
      method: "DELETE",
    });
  }

  startInstall(agent: string): Promise<InstallRunView> {
    return this.machine.request<InstallRunView>(`/agent-install/${encodeURIComponent(agent)}`, {
      method: "POST",
    });
  }

  readInstall(installId: string, since: number): Promise<InstallChunk> {
    const query = new URLSearchParams({ since: String(since) });
    return this.machine.request<InstallChunk>(
      `/agent-install/runs/${encodeURIComponent(installId)}?${query.toString()}`,
    );
  }

  cancelInstall(installId: string): Promise<{ cancelled: boolean }> {
    return this.machine.request(`/agent-install/runs/${encodeURIComponent(installId)}`, {
      method: "DELETE",
    });
  }

  liveInstall(): Promise<{ supported: boolean; run: InstallRunView | null }> {
    return this.machine.request("/agent-install");
  }

  roots(): Promise<RootListing> {
    return this.machine.request<RootListing>("/fs/roots");
  }

  listDir(path: string | null, showHidden = false): Promise<DirListing> {
    const query = new URLSearchParams();
    if (path !== null) query.set("path", path);
    if (showHidden) query.set("hidden", "1");
    const suffix = query.size > 0 ? `?${query.toString()}` : "";
    return this.machine.request<DirListing>(`/fs/list${suffix}`);
  }

  makeDir(parent: string, name: string): Promise<{ path: string }> {
    return this.machine.request<{ path: string }>("/fs/mkdir", {
      method: "POST",
      body: JSON.stringify({ parent, name }),
    });
  }

  listSessions(limit?: number): Promise<SessionList> {
    const query = limit === undefined ? "" : `?limit=${limit}`;
    return this.machine.request<SessionList>(`/sessions${query}`);
  }

  createSession(body: {
    agent: string;
    customAgent?: string | null;
    cwd?: string;
    scratch?: true;
    worktree?: boolean | "auto" | "require" | "never";
    branch?: string;
    nickname?: string;
  }): Promise<{ session: SessionSnapshot }> {
    return this.machine.request<{ session: SessionSnapshot }>("/sessions", {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  listTasks(): Promise<TaskList> {
    return this.machine.request<TaskList>("/tasks");
  }

  createTask(body: {
    title?: string;
    brief: string;
    agent: string;
    customAgent?: string | null;
    assignee?: TaskAssignee;
    status?: "ready" | "review" | "done";
    column?: string;
    labels?: string[];
    cwd: string;
    key: string;
    start: boolean;
    attachments?: string[];
  }): Promise<{ task: TaskSnapshot; session?: SessionSnapshot; sent?: boolean; existing?: boolean }> {
    return this.machine.request("/tasks", { method: "POST", body: JSON.stringify(body) });
  }

  uploadTaskFile(
    file: File,
    name: string,
    onProgress: (fraction: number) => void,
    signal: AbortSignal,
  ): Promise<{ upload: { uploadId: string; name: string; mime: string | null; bytes: number } }> {
    return this.machine.upload(`/tasks/uploads?name=${encodeURIComponent(name)}`, file, onProgress, signal);
  }

  downloadTaskFile(id: string, fileId: string): Promise<Blob> {
    return this.machine.download(`/tasks/${encodeURIComponent(id)}/files/${encodeURIComponent(fileId)}`);
  }

  moveTask(
    id: string,
    body: ({ to: string } | { exit: string }) & { from?: string | null; stop?: boolean },
  ): Promise<{ task: TaskSnapshot }> {
    return this.machine.request(`/tasks/${encodeURIComponent(id)}/move`, { method: "POST", body: JSON.stringify(body) });
  }

  taskFeed(id: string): Promise<TaskFeed> {
    return this.machine.request(`/tasks/${encodeURIComponent(id)}/comments`);
  }

  addTaskComment(id: string, text: string, attachments: readonly string[] = []): Promise<{ comment: TaskCommentView }> {
    return this.machine.request(`/tasks/${encodeURIComponent(id)}/comments`, {
      method: "POST",
      body: JSON.stringify(attachments.length === 0 ? { text } : { text, attachments }),
    });
  }

  board(): Promise<BoardDocument> {
    return this.machine.request("/board");
  }

  putBoard(text: string, revision: number): Promise<BoardWritten> {
    return this.machine.request("/board", {
      method: "PUT",
      headers: { "if-match": String(revision) },
      body: new Blob([text], { type: "text/yaml" }),
    });
  }

  boardAgent(): Promise<{ session: SessionSnapshot | null }> {
    return this.machine.request("/board/agent");
  }

  startBoardAgent(body: { agent: string; customAgent?: string | null; replace?: boolean }): Promise<{ session: SessionSnapshot }> {
    return this.machine.request("/board/agent", { method: "POST", body: JSON.stringify(body) });
  }

  retireBoardAgent(): Promise<{ retired: boolean }> {
    return this.machine.request("/board/agent", { method: "DELETE" });
  }

  startTask(
    id: string,
    body: { agent?: string; customAgent?: string | null; cwd?: string } = {},
  ): Promise<{ task: TaskSnapshot; session: SessionSnapshot; sent: boolean }> {
    return this.machine.request(`/tasks/${encodeURIComponent(id)}/start`, { method: "POST", body: JSON.stringify(body) });
  }

  changeTask(id: string, change: TaskChangeBody): Promise<{ task: TaskSnapshot }> {
    return this.machine.request(`/tasks/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(change) });
  }

  deleteTask(id: string): Promise<{ deleted: boolean }> {
    return this.machine.request(`/tasks/${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  attachSession(taskId: string, sessionId: SessionId): Promise<{ task: TaskSnapshot }> {
    return this.machine.request(`/tasks/${encodeURIComponent(taskId)}/sessions/${encodeURIComponent(sessionId)}`, { method: "PUT" });
  }

  detachSession(taskId: string, sessionId: SessionId): Promise<{ task: TaskSnapshot }> {
    return this.machine.request(`/tasks/${encodeURIComponent(taskId)}/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" });
  }

  session(id: SessionId): Promise<{ session: SessionSnapshot }> {
    return this.machine.request<{ session: SessionSnapshot }>(`/sessions/${encodeURIComponent(id)}`);
  }

  stopSession(id: SessionId): Promise<{ session: SessionSnapshot }> {
    return this.machine.request<{ session: SessionSnapshot }>(`/sessions/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  }

  resumeSession(id: SessionId): Promise<{ resumed: boolean; session: SessionSnapshot }> {
    return this.machine.request<{ resumed: boolean; session: SessionSnapshot }>(
      `/sessions/${encodeURIComponent(id)}/resume`,
      { method: "POST" },
    );
  }

  cancelTurn(id: SessionId): Promise<{
    cancelled: boolean;
    turn: number | null;
    settled: boolean;
    session: SessionSnapshot;
  }> {
    return this.machine.request(`/sessions/${encodeURIComponent(id)}/cancel`, { method: "POST" });
  }

  stopBackgroundTask(id: SessionId, taskId: string): Promise<{ stopped: boolean; session: SessionSnapshot }> {
    return this.machine.request(
      `/sessions/${encodeURIComponent(id)}/async-tasks/${encodeURIComponent(taskId)}/stop`,
      { method: "POST" },
    );
  }

  prompt(
    id: SessionId,
    text: string,
    attachments: readonly string[] = [],
    key?: string,
  ): Promise<{
    accepted: boolean;
    turn?: number | null;
    seq: number;
    steered?: boolean;
    queued?: boolean;
    id?: string;
    position?: number;
    taskComment?: { taskId: string; commentId: string; column: string; columnTitle: string; here: boolean };
    session: SessionSnapshot;
  }> {
    return this.machine.request(`/sessions/${encodeURIComponent(id)}/prompt`, {
      method: "POST",
      body: JSON.stringify({ text, ...(attachments.length === 0 ? {} : { attachments }), ...(key === undefined ? {} : { key }) }),
    });
  }

  uploadFile(
    id: SessionId,
    file: File,
    name: string,
    onProgress: (fraction: number) => void,
    signal: AbortSignal,
  ): Promise<UploadAccepted> {
    const path = `/sessions/${encodeURIComponent(id)}/uploads?name=${encodeURIComponent(name)}`;
    return this.machine.upload<UploadAccepted>(path, file, onProgress, signal);
  }

  async importSupported(): Promise<boolean> {
    try {
      await this.machine.request("/fs/import", { method: "POST" });
      return true;
    } catch (error) {
      if (error instanceof ApiError) return !(error.status === 404 && error.code === `http_${error.status}`);
      throw error;
    }
  }

  importArchive(
    path: string,
    file: File,
    name: string,
    onProgress: (fraction: number) => void,
    signal: AbortSignal,
  ): Promise<ImportAccepted> {
    const query = `path=${encodeURIComponent(path)}&name=${encodeURIComponent(name)}`;
    return this.machine.upload<ImportAccepted>(`/fs/import?${query}`, file, onProgress, signal);
  }

  plugins(): Promise<PluginListing> {
    return this.machine.request<PluginListing>("/plugins");
  }

  installPlugin(
    file: File,
    onProgress: (fraction: number) => void,
    signal: AbortSignal,
  ): Promise<PluginInstalled> {
    return this.machine.upload<PluginInstalled>(`/plugins?name=${encodeURIComponent(file.name)}`, file, onProgress, signal);
  }

  installPluginFromSource(
    source: { kind: "github"; repo: string; commit: string },
    consent: { scopes: readonly string[]; net: readonly string[]; hooks: readonly string[]; adds: readonly string[] },
    signal?: AbortSignal,
  ): Promise<PluginInstalled> {
    return this.machine.request<PluginInstalled>("/plugins/source", {
      method: "POST",
      body: JSON.stringify({ source, consent }),
      ...(signal === undefined ? {} : { signal }),
    });
  }

  removePlugin(pluginId: string): Promise<{ removed: boolean }> {
    return this.machine.request<{ removed: boolean }>(`/plugins/${encodeURIComponent(pluginId)}`, { method: "DELETE" });
  }

  setPluginEnabled(pluginId: string, enabled: boolean): Promise<{ plugin: PluginSummary }> {
    return this.machine.request<{ plugin: PluginSummary }>(`/plugins/${encodeURIComponent(pluginId)}/state`, {
      method: "POST",
      body: JSON.stringify({ enabled }),
    });
  }

  pluginView(pluginId: string, view: "screen" | "settings"): Promise<{ result: PluginResult }> {
    return this.machine.request<{ result: PluginResult }>(
      `/plugins/${encodeURIComponent(pluginId)}/views/${view}`,
    );
  }

  pluginAction(
    pluginId: string,
    actionId: string,
    context: { session?: SessionId; row?: string; form?: Record<string, string> },
  ): Promise<{ result: PluginResult }> {
    return this.machine.request<{ result: PluginResult }>(
      `/plugins/${encodeURIComponent(pluginId)}/actions/${encodeURIComponent(actionId)}`,
      { method: "POST", body: JSON.stringify(context) },
    );
  }

  downloadFile(id: SessionId, rel: string): Promise<Blob> {
    return this.machine.download(`/sessions/${encodeURIComponent(id)}/files?path=${encodeURIComponent(rel)}`);
  }

  downloadUpload(id: SessionId, uploadId: string): Promise<Blob> {
    return this.machine.download(
      `/sessions/${encodeURIComponent(id)}/uploads/${encodeURIComponent(uploadId)}`,
    );
  }

  answerPermission(
    id: SessionId,
    permissionId: string,
    option: PermissionOptionSummary,
  ): Promise<PermissionAnswerResult> {
    return this.machine.request<PermissionAnswerResult>(
      `/sessions/${encodeURIComponent(id)}/permissions/${encodeURIComponent(permissionId)}`,
      { method: "POST", body: JSON.stringify({ optionId: option.optionId }) },
    );
  }

  cancelPermission(id: SessionId, permissionId: string): Promise<PermissionAnswerResult> {
    return this.machine.request<PermissionAnswerResult>(
      `/sessions/${encodeURIComponent(id)}/permissions/${encodeURIComponent(permissionId)}`,
      { method: "POST", body: JSON.stringify({ cancel: true }) },
    );
  }

  elicitationForm(id: SessionId, elicitationId: string): Promise<{ fields: ElicitationField[] }> {
    return this.machine.request<{ fields: ElicitationField[] }>(
      `/sessions/${encodeURIComponent(id)}/elicitations/${encodeURIComponent(elicitationId)}`,
    );
  }

  answerElicitation(
    id: SessionId,
    elicitationId: string,
    answer: { content: Record<string, ContentValue> } | { decline: true } | { cancel: true },
  ): Promise<ElicitationAnswerResult> {
    return this.machine.request<ElicitationAnswerResult>(
      `/sessions/${encodeURIComponent(id)}/elicitations/${encodeURIComponent(elicitationId)}`,
      { method: "POST", body: JSON.stringify(answer) },
    );
  }

  setConfig(
    id: SessionId,
    body: { modeId: string } | { configId: string; value: string | boolean },
  ): Promise<{ config: AgentConfig; session: SessionSnapshot }> {
    return this.machine.request(`/sessions/${encodeURIComponent(id)}/config`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  commands(id: SessionId): Promise<{ revision: number; commands: AgentCommand[]; dropped: number }> {
    return this.machine.request(`/sessions/${encodeURIComponent(id)}/commands`);
  }

  mentions(id: SessionId): Promise<MentionListing> {
    return this.machine.request<MentionListing>(`/sessions/${encodeURIComponent(id)}/mentions`);
  }

  setSessionMeta(
    id: SessionId,
    patch: { title?: string | null; pinned?: boolean; rank?: number | null; nickname?: string; peerMessages?: boolean },
  ): Promise<{ session: SessionSnapshot }> {
    return this.machine.request(`/sessions/${encodeURIComponent(id)}/meta`, {
      method: "POST",
      body: JSON.stringify(patch),
    });
  }

  events(id: SessionId, since: number, limit = 200): Promise<EventsPage> {
    const query = new URLSearchParams({ since: String(since), limit: String(limit) });
    return this.machine.request<EventsPage>(`/sessions/${encodeURIComponent(id)}/events?${query.toString()}`);
  }
}

export interface PermissionAnswerResult {
  recorded: boolean;
  permissionId: string;
  outcome: "selected" | "cancelled";
  optionId: string | null;
  by: string;
  repeat: boolean;
  delivered?: "sent" | "agent_gone";
  seq?: number | null;
  session: SessionSnapshot;
}

export interface ElicitationAnswerResult {
  recorded: boolean;
  elicitationId: string;
  action: "accept" | "decline" | "cancel";
  by: string;
  repeat: boolean;
  delivered?: "sent" | "agent_gone";
  seq?: number | null;
  session: SessionSnapshot;
}
