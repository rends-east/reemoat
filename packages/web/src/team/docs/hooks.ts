import { useSyncExternalStore } from "react";
import { useApp } from "../context";
import type { DocsState } from "./box";

/** The documents' box, drawn again whenever it or a document being written changes. */
export function useDocs(): DocsState {
  const { store } = useApp();
  useSyncExternalStore(store.docs.subscribe, store.docs.tick);
  return store.docs.get();
}
