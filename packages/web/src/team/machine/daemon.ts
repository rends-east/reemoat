import { DaemonClient, type MachineTransport } from "../../daemon";
import { ApiError } from "../../http";
import type { SessionDeps } from "../session/connection";

export interface Health {
  version?: string;
  startedAt?: number;
  localOnly?: boolean;
}

export interface MachineDaemon {
  client: DaemonClient;
  health(): Promise<Health>;
  request<T>(path: string, init?: RequestInit): Promise<T>;
}

const TOKEN_MARGIN_MS = 60_000;

export function machineDaemon(machineId: string, deps: SessionDeps): MachineDaemon {
  const base = `/team/v1/machines/${encodeURIComponent(machineId)}/live`;
  let token: { value: string; until: number } | null = null;

  const answer = async <T>(method: string, url: string, headers: Record<string, string>, body?: string): Promise<T> => {
    const sent = { ...deps.auth(), ...headers, ...(body === undefined ? {} : { "content-type": "application/json" }) };
    const response = await deps.fetch(url, { method, headers: sent, ...(body === undefined ? {} : { body }) });
    const parsed = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string; detail?: unknown } } | null;
    if (!response.ok) throw new ApiError(response.status, parsed?.error?.code ?? `http_${response.status}`, parsed?.error?.message ?? `HTTP ${response.status}`, parsed?.error?.detail, parsed);
    if (parsed === null) throw new ApiError(response.status, "bad_response", "The answer could not be read");
    return parsed as T;
  };

  const bearer = async (): Promise<string> => {
    if (token !== null && deps.now() < token.until) return token.value;
    const issued = await answer<{ token: string; expiresAt: number; serverTime?: number }>("POST", "/v1/tokens", {}, JSON.stringify({ machine: machineId }));
    const life = issued.expiresAt - (issued.serverTime ?? deps.now());
    token = { value: issued.token, until: deps.now() + Math.max(life - TOKEN_MARGIN_MS, life / 2) };
    return issued.token;
  };

  const request = async <T>(path: string, init: RequestInit = {}, again = true): Promise<T> => {
    const method = init.method ?? "GET";
    const value = await bearer();
    try {
      return await answer<T>(method, `${base}${path}`, { "x-reemoat-machine-token": value }, typeof init.body === "string" ? init.body : undefined);
    } catch (error) {
      if (!ApiError.isApiError(error) || error.status !== 401) throw error;
      token = null;
      if (!again || method !== "GET") throw error;
      return request<T>(path, init, false);
    }
  };

  const download = async (path: string): Promise<Blob> => {
    const value = await bearer();
    const response = await deps.fetch(`${base}${path}`, { method: "GET", headers: { ...deps.auth(), "x-reemoat-machine-token": value } });
    if (!response.ok || response.blob === undefined) throw new ApiError(response.status, `http_${response.status}`, `HTTP ${response.status}`);
    return response.blob();
  };

  const upload = async <T>(path: string, file: Blob, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<T> => {
    const value = await bearer();
    signal.throwIfAborted();
    onProgress(0);
    const response = await deps.fetch(`${base}${path}`, { method: "POST", headers: { ...deps.auth(), "x-reemoat-machine-token": value, "content-type": "application/octet-stream" }, body: file as unknown as string, signal } as never);
    const parsed = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
    if (!response.ok) throw new ApiError(response.status, parsed?.error?.code ?? `http_${response.status}`, parsed?.error?.message ?? `HTTP ${response.status}`);
    onProgress(1);
    return parsed as T;
  };

  return { client: new DaemonClient({ request, download, upload } as unknown as MachineTransport), health: () => request<Health>("/health"), request };
}
