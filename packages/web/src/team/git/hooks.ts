import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useApp } from "../context";
import type { GitState } from "./box";
import type { PullPair } from "./types";

export function useGit(): GitState {
  const { store } = useApp();
  return useSyncExternalStore(store.git.subscribe, store.git.get);
}

/** The workspace's pull requests by task, read once for every card of a layout; empty while they are not shown. */
export function useCardPulls(shown: boolean): ReadonlyMap<string, readonly PullPair[]> {
  const { store } = useApp();
  const { summary, epoch } = useGit();
  useEffect(() => {
    if (shown) void store.git.loadSummary();
  }, [store, shown, epoch]);
  return useMemo(() => {
    const byTask = new Map<string, PullPair[]>();
    for (const pair of shown ? (summary ?? []) : []) {
      const held = byTask.get(pair.taskId);
      if (held === undefined) byTask.set(pair.taskId, [pair]);
      else held.push(pair);
    }
    return byTask;
  }, [summary, shown]);
}
