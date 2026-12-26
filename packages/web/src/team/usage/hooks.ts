import { useEffect, useRef, useState } from "react";
import { ApiError, errorText } from "../../http";
import { useApp } from "../context";
import type { AnalyticsQuery } from "./api";
import type { Analytics, LimitsRead, TaskUsage } from "./model";
import type { PlanSnapshot } from "./plans";
import { rightsOf } from "../roles";

const AGAIN_MS = 30_000;

export interface Read<T> {
  data: T | null;
  failed: string | null;
  retry(): void;
}

/** Read at once when `key` changes, and on a moved `tick` no sooner than `gap` after the last read. */
function useRead<T>(key: string | null, tick: number, gap: number, ask: () => Promise<T>): Read<T> {
  const { store } = useApp();
  const [held, setHeld] = useState<{ key: string; data: T | null; failed: string | null } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const last = useRef({ key: "", at: 0 });
  useEffect(() => {
    if (key === null) return;
    let live = true;
    const asked = `${key} ${attempt}`;
    const wait = last.current.key === asked ? Math.max(0, last.current.at + gap - Date.now()) : 0;
    const timer = window.setTimeout(() => {
      last.current = { key: asked, at: Date.now() };
      ask().then(
        (data) => live && setHeld({ key, data, failed: null }),
        (cause) => {
          if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
          else if (live) setHeld((now) => ({ key, data: now?.key === key ? now.data : null, failed: errorText(cause) }));
        },
      );
    }, wait);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [store, key, tick, attempt]);
  const own = held !== null && held.key === key ? held : null;
  return { data: own?.data ?? null, failed: own?.failed ?? null, retry: () => setAttempt((now) => now + 1) };
}

export const readerZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export function useAnalytics(query: Omit<AnalyticsQuery, "tz">, enabled = true): Read<Analytics> {
  const { store, state } = useApp();
  const w = state.workspace?.id;
  const tz = readerZone();
  const key = enabled && w !== undefined ? [w, query.days, tz, query.projectId ?? "", query.machineId ?? ""].join(" ") : null;
  return useRead(key, state.runTick, AGAIN_MS, () => store.client.usage.analytics(w!, { ...query, tz }));
}

export function useTaskUsage(taskId: string, finished: string, enabled: boolean): Read<TaskUsage> {
  const { store, state } = useApp();
  const w = state.workspace?.id;
  const key = enabled && w !== undefined ? `${w} ${taskId} ${finished}` : null;
  return useRead(key, 0, 0, () => store.client.usage.task(w!, taskId));
}

/** Null until read, and for a guest, who is told nothing of plans. */
export function usePlans(): PlanSnapshot[] | null {
  const { store, state } = useApp();
  const w = state.workspace?.id;
  const key = w !== undefined && rightsOf(state.workspace?.role).write ? w : null;
  return useRead(key, state.planTick, 2_000, () => store.client.usage.plans(w!)).data?.plans ?? null;
}

export function useLimits(enabled: boolean): Read<LimitsRead> {
  const { store, state } = useApp();
  const w = state.workspace?.id;
  const key = enabled && w !== undefined ? `${w} ${state.limitsTick}` : null;
  // While something waits it is asked again, since places are freed by runs this reader may not hear of.
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => setBeat((now) => now + 1), AGAIN_MS);
    return () => window.clearInterval(timer);
  }, [enabled]);
  return useRead(key, state.runTick + beat, 2_000, () => store.client.usage.limits(w!));
}
