import { useEffect, useState } from "react";
import { ApiError } from "../../../http";
import { useApp } from "../../context";
import type { AgentRun } from "../api";

/** The agent's newest runs, read again whenever the feed says the agent changed. */
export function useRuns(agentId: string, enabled: boolean): { runs: AgentRun[]; more: boolean } | "failed" | null {
  const { store, state } = useApp();
  const w = state.workspace?.id ?? "";
  const tick = state.agentTicks.get(agentId) ?? 0;
  const runTick = state.runTick;
  const [held, setHeld] = useState<{ runs: AgentRun[]; more: boolean } | "failed" | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    store.client.agent.runs(w, agentId, null, 50).then(
      (answer) => live && setHeld({ runs: answer.runs, more: answer.next !== null }),
      (cause) => {
        if (ApiError.isApiError(cause) && cause.status === 401) store.signedOut();
        else if (live) setHeld((was) => (was === null ? "failed" : was));
      },
    );
    return () => {
      live = false;
    };
  }, [store, w, agentId, tick, runTick, enabled]);
  return held;
}
