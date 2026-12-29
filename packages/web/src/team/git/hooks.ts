import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useApp } from "../context";
import type { GitState } from "./box";
import type { GithubAgents, PullPair } from "./types";

/** Read again when the page is looked at again: what was done at GitHub says nothing here by itself. */
export function useBack(run: () => void): void {
  useEffect(() => {
    const look = (): void => {
      if (document.visibilityState === "visible") run();
    };
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
    };
  });
}

/** The installations with `agents.as` as the workspace now says it, ahead of the next read. */
export function useAgents(): GithubAgents | undefined {
  const { state } = useApp();
  const { installations } = useGit();
  if (installations === null || installations === "failed" || !installations.configured || installations.agents === undefined) return undefined;
  return { ...installations.agents, as: state.workspace?.github?.agentsAs ?? installations.agents.as };
}

export function useGit(): GitState {
  const { store } = useApp();
  return useSyncExternalStore(store.git.subscribe, store.git.get);
}

/** The workspace's pull requests by task: one summary for every card of a layout, never one request a card. */
export function useCardPulls(): ReadonlyMap<string, readonly PullPair[]> {
  const { store, state } = useApp();
  const shown = state.workspace?.github?.sidebar ?? true;
  const { summary, epoch } = useGit();
  useEffect(() => {
    void store.git.loadSummary();
  }, [store, epoch]);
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
