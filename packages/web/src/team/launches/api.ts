import { call } from "../api";
import { demoLaunches } from "./demo";

export type LaunchState = "starting" | "running" | "exited" | "stopped" | "unreachable";
export type LaunchAction = "start" | "stop" | "restart" | "logs";

export interface Launch {
  id: string;
  machineId: string;
  machineName: string;
  runId: string;
  source: "config" | "detected";
  repo: string;
  name: string;
  label: string;
  url: string;
  state: LaunchState;
  detail: string;
  excerpt: string;
  /** The machine takes commands for it now. */
  controllable: boolean;
  canControl: boolean;
  pending: LaunchAction | null;
}

export interface Declared {
  machineId: string;
  machineName: string;
  runId: string;
  online: boolean;
  canControl: boolean;
  items: { repo: string; name: string; label: string; start: string; stop?: string }[];
}

export interface LaunchCommand {
  id: string;
  action: LaunchAction;
  status: "pending" | "succeeded" | "failed" | "expired";
  error: string;
  /** "launch_changed": the file's commands are not those last shown. */
  code?: string;
  machineId: string;
  repo: string;
  name: string;
  /** A log that was asked for, kept ten minutes. */
  output?: string | null;
}

export interface TaskLaunches {
  launches: Launch[];
  declared: Declared[];
  pending: LaunchCommand[];
  failed: LaunchCommand[];
}

export interface LaunchApi {
  read(w: string, taskId: string): Promise<TaskLaunches>;
  start(w: string, taskId: string, which: { runId: string; repo: string; name: string }): Promise<LaunchCommand>;
  ask(w: string, taskId: string, launchId: string, action: "stop" | "restart" | "logs"): Promise<LaunchCommand>;
  command(w: string, id: string): Promise<LaunchCommand>;
}

export function realLaunches(): LaunchApi {
  if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("demo") === "1") return demoLaunches();
  const ws = (w: string): string => `/workspaces/${encodeURIComponent(w)}`;
  const at = (w: string, t: string): string => `${ws(w)}/tasks/${encodeURIComponent(t)}/launches`;
  return {
    read: (w, t) => call("GET", at(w, t)),
    start: (w, t, which) => call("POST", `${at(w, t)}/start`, which),
    ask: (w, t, id, action) => call("POST", `${at(w, t)}/${encodeURIComponent(id)}/${action}`, {}),
    command: (w, id) => call("GET", `${ws(w)}/launch-commands/${encodeURIComponent(id)}`),
  };
}
