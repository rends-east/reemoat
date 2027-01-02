import { useEffect, useState } from "react";
import { ApiError } from "../../http";
import { useApp } from "../context";
import { useKept } from "../kept";
import type { AppsApi } from "./api";
import type { Account, App } from "./types";
import { appRefusal } from "./words";

export interface Held {
  apps: App[];
  accounts: Account[];
}

export const isStaff = (role: string | undefined): boolean => role === "owner" || role === "admin";

export const appsKey = (w: string): string => `apps ${w}`;

export async function askApps(api: AppsApi, w: string): Promise<Held> {
  const [apps, accounts] = await Promise.all([api.list(w), api.accounts(w)]);
  return { apps, accounts };
}

export function useAppsHeld(): { held: Held | null; failed: string | null; load: () => Promise<void> } {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const [held, setHeld] = useKept<Held>(appsKey(w));
  const [failed, setFailed] = useState<string | null>(null);
  const load = async (): Promise<void> => {
    try {
      setHeld(await askApps(store.client.apps, w));
      setFailed(null);
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setFailed(appRefusal(cause, isStaff(state.workspace?.role)));
    }
  };
  useEffect(() => void load(), [store, w, state.serverTick, state.appTick]);
  return { held, failed, load };
}

export function useAct(): { busy: boolean; error: string | null; act: (work: () => Promise<unknown>) => Promise<boolean> } {
  const { store, state } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const act = async (work: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await work();
      return true;
    } catch (cause) {
      if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
      else setError(appRefusal(cause, isStaff(state.workspace?.role)));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, act };
}
