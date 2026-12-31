import { useSyncExternalStore } from "react";
import { useApp } from "../context";
import type { DocsState } from "./box";

export function useDocs(): DocsState {
  const { store } = useApp();
  useSyncExternalStore(store.docs.subscribe, store.docs.tick);
  return store.docs.get();
}
