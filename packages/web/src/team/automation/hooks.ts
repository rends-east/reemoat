import { useSyncExternalStore } from "react";
import { useApp } from "../context";
import type { AutoState } from "./box";

export function useAuto(): AutoState {
  const { store } = useApp();
  return useSyncExternalStore(store.automation.subscribe, store.automation.get);
}

export const onceKey = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
