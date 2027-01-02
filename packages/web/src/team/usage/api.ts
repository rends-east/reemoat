import { call } from "../api";
import type { PlanSnapshot } from "./plans";
import type { Analytics, Limits, LimitsRead, TaskUsage } from "./model";

export interface AnalyticsQuery {
  days: number;
  tz: string;
  projectId?: string;
  machineId?: string;
}

export interface UsageApi {
  analytics(w: string, query: AnalyticsQuery): Promise<Analytics>;
  task(w: string, taskId: string): Promise<TaskUsage>;
  limits(w: string): Promise<LimitsRead>;
  plans(w: string): Promise<{ plans: PlanSnapshot[] }>;
  setLimits(w: string, limits: Limits): Promise<LimitsRead>;
}

export function realUsage(): UsageApi {
  const ws = (w: string): string => `/workspaces/${encodeURIComponent(w)}`;
  return {
    analytics: (w, { days, tz, projectId, machineId }) => {
      const query = new URLSearchParams({ days: String(days), tz, ...(projectId !== undefined && { projectId }), ...(machineId !== undefined && { machineId }) });
      return call("GET", `${ws(w)}/analytics?${query}`);
    },
    task: (w, taskId) => call("GET", `${ws(w)}/tasks/${encodeURIComponent(taskId)}/usage`),
    plans: (w) => call("GET", `${ws(w)}/plans`),
    limits: (w) => call("GET", `${ws(w)}/limits`),
    setLimits: (w, limits) => call("PUT", `${ws(w)}/limits`, limits),
  };
}
