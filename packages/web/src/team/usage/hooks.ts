import { useEffect, useRef, useState } from "react";
import { ApiError, errorText } from "../../http";
import { useApp } from "../context";
import { keeper, keptRead } from "../kept";
import type { TeamStore } from "../store";
import type { AnalyticsQuery } from "./api";
import type { Analytics, LimitsRead } from "./model";
import type { PlanSnapshot } from "./plans";
import { rightsOf } from "../roles";
import { currentZone } from "../prefs";

const AGAIN_MS = 30_000;

export interface Read<T> {
  data: T | null;
  failed: string | null;
  retry(): void;
}

function useRead<T>(key: string | null, tick: number, gap: number, ask: () => Promise<T>, kept: string | null): Read<T> {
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
      const keep = keeper();
      ask().then(
        (data) => {
          if (kept !== null) keep(kept, data);
          if (live) setHeld({ key, data, failed: null });
        },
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
  return { data: own?.data ?? (kept === null ? null : (keptRead<T>(kept) ?? null)), failed: own?.failed ?? null, retry: () => setAttempt((now) => now + 1) };
}

export const readerZone = (): string => currentZone();

type Asked = Omit<AnalyticsQuery, "tz">;

const analyticsKey = (w: string, query: Asked): string => ["analytics", w, query.days, readerZone(), query.projectId ?? "", query.machineId ?? ""].join(" ");

export const keptAnalytics = (w: string, query: Asked): Analytics | undefined => keptRead<Analytics>(analyticsKey(w, query));

export async function askAnalytics(store: TeamStore, w: string, query: Asked = { days: 30 }): Promise<Analytics> {
  const keep = keeper();
  const key = analyticsKey(w, query);
  const data = await store.client.usage.analytics(w, { ...query, tz: readerZone() });
  keep(key, data);
  return data;
}

export function useAnalytics(query: Omit<AnalyticsQuery, "tz">): Read<Analytics> {
  const { store, state } = useApp();
  const w = state.workspace?.id;
  const key = w !== undefined ? analyticsKey(w, query) : null;
  return useRead(key, state.runTick, AGAIN_MS, () => store.client.usage.analytics(w!, { ...query, tz: readerZone() }), key);
}

export function usePlans(): PlanSnapshot[] | null {
  const { store, state } = useApp();
  const w = state.workspace?.id;
  const key = w !== undefined && rightsOf(state.workspace?.role).write ? w : null;
  return useRead(key, state.planTick, 2_000, () => store.client.usage.plans(w!), key === null ? null : `plans ${key}`).data?.plans ?? null;
}

export function useLimits(enabled: boolean): Read<LimitsRead> {
  const { store, state } = useApp();
  const w = state.workspace?.id;
  const key = enabled && w !== undefined ? `${w} ${state.limitsTick}` : null;
  const [beat, setBeat] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => setBeat((now) => now + 1), AGAIN_MS);
    return () => window.clearInterval(timer);
  }, [enabled]);
  return useRead(key, state.runTick + beat, 2_000, () => store.client.usage.limits(w!), key === null ? null : `limits ${w}`);
}
