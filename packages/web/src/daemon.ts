import type { CredentialWritten } from "./wire";
import type { SessionId } from "./ids";
import type {
  MachineSettingsView,
  AgentAuthListing,
  AgentCapabilities,
  AgentAvailability,
  SystemInfo,
  InstallChunk,
  InstallRunView,
  LoginChunk,
  LoginRunView,
  MachineLinkGrant,
  PeerMessagingState,
  PluginInstalled,
  PluginListing,
  PluginResult,
  PluginSummary,
} from "./wire";

export interface MachineTransport {
  request<T>(path: string, init?: RequestInit): Promise<T>;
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

  machineSettings(): Promise<{ settings: MachineSettingsView }> {
    return this.machine.request("/settings");
  }

  saveMachineSettings(patch: { idleReleaseMinutes?: number; runCommands?: boolean; runsAtOnce?: number }): Promise<{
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
}
